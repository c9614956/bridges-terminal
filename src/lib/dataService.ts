import type { Session, User } from '@supabase/supabase-js';
import type {
  AttachmentInput,
  CreateOrderInput,
  CreateRecurringRuleInput,
  CreateSeriesInput,
  CreateSeriesStepInput,
  DataMode,
  LikesLedgerEntry,
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  RecurringRule,
  SeriesCompletionBonusResult,
  TerminalSnapshot,
  Unit,
  UpdateOrderInput,
  UpdateRecurringRuleInput,
} from '../types/domain';
import { CLOSED_STATUSES } from './constants';
import {
  acceptOrder as acceptOrderRule,
  cancelOrder as cancelOrderRule,
  completeOrder as completeOrderRule,
  computeSeriesCompletionBonus,
  createAppendedSeriesOrder,
  createOrderRecord,
  createSeriesRecords,
  failOrderManually,
  generateId,
  getNextOrderCodeNumber,
  isSoftDeleteExpired,
  markOrderRead as markOrderReadRule,
  pauseOrder as pauseOrderRule,
  reconcileOverdueOrders,
  releaseOrderNow as releaseOrderNowRule,
  reopenCompletedOrder,
  restoreFailedOrCancelledOrder,
  resumePausedOrder as resumePausedOrderRule,
  returnOrderToAvailable,
  updateOrderRecord,
} from './orderEngine';
import {
  generateDueRecurringOrders,
  instantiateRecurringOrder,
  previewNextOccurrences,
  scheduleAfterCompletionNextRun,
} from './recurringEngine';
import { compressAttachmentImage, compressAvatarImage } from './imageUtils';
import { createSeedSnapshot } from './seedData';
import { supabase } from './supabaseClient';
import { buildTaiwanStartOfDayIso, getTaiwanDateString } from './taiwanTime';

const LOCAL_STORAGE_KEY = 'bridges_terminal_v1';

export interface TerminalDataService {
  readonly mode: DataMode;
  loadSnapshot(): Promise<TerminalSnapshot>;
  createUnit(name: string, logoUrl?: string | null): Promise<Unit>;
  renameUnit(id: string, name: string, logoUrl?: string | null): Promise<Unit>;
  deleteUnit(id: string): Promise<void>;
  createPersona(input: {
    unitId: string;
    name: string;
    title?: string;
    description: string;
    avatarUrl?: string | null;
  }): Promise<Persona>;
  updatePersona(
    id: string,
    input: {
      unitId: string;
      name: string;
      title?: string;
      description: string;
      avatarUrl?: string | null;
    },
  ): Promise<Persona>;
  deletePersona(id: string): Promise<void>;
  uploadPersonaAvatar(file: File): Promise<string>;
  deletePersonaAvatar(avatarUrl: string): Promise<void>;
  uploadOrderAttachmentFile(file: File): Promise<{
    filePath: string;
    publicUrl: string;
    fileName: string;
  }>;
  deleteOrderAttachmentFile(filePath: string): Promise<void>;
  createOrderType(input: { name: string; color: string }): Promise<OrderType>;
  updateOrderType(id: string, input: { name: string; color: string }): Promise<OrderType>;
  deleteOrderType(id: string): Promise<void>;
  createOrder(input: CreateOrderInput): Promise<{
    order: Order;
    attachments: OrderAttachment[];
  }>;
  updateOrder(
    orderId: string,
    input: UpdateOrderInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }>;
  releaseOrderNow(orderId: string): Promise<Order>;
  acceptOrder(orderId: string): Promise<Order>;
  markOrderRead(orderId: string): Promise<Order>;
  returnOrder(orderId: string): Promise<Order>;
  failOrder(orderId: string): Promise<{ order: Order; unlockedOrders: Order[] }>;
  completeOrder(orderId: string): Promise<{
    order: Order;
    ledgerEntry: LikesLedgerEntry;
    bonusSummary: string;
    seriesBonusResult: SeriesCompletionBonusResult | null;
    unlockedOrders: Order[];
    updatedRecurringRule: RecurringRule | null;
  }>;
  reopenOrder(orderId: string): Promise<{
    order: Order;
    clawedBackOrder: Order | null;
    updatedLedgerEntry: LikesLedgerEntry | null;
  }>;
  pauseOrder(orderId: string): Promise<Order>;
  resumeOrder(orderId: string): Promise<Order>;
  cancelOrder(orderId: string): Promise<{ order: Order; unlockedOrders: Order[] }>;
  restoreOrder(orderId: string): Promise<Order>;
  softDeleteOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }>;
  restoreDeletedOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
  }>;
  deleteOrder(orderId: string): Promise<{
    deletedOrderId: string;
    deletedSeriesId: string | null;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }>;
  createSeries(input: CreateSeriesInput): Promise<{
    series: OrderSeries;
    orders: Order[];
    attachments: OrderAttachment[];
  }>;
  updateSeries(
    seriesId: string,
    input: {
      title: string;
      description: string;
      personaId?: string;
      completionBonusBase?: number;
      completionBonusScaled?: number;
    },
  ): Promise<{ series: OrderSeries; updatedOrders: Order[] }>;
  appendSeriesStep(
    seriesId: string,
    step: CreateSeriesStepInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }>;
  reorderSeriesSteps(seriesId: string, orderedOrderIds: string[]): Promise<Order[]>;
  deleteSeriesStep(orderId: string): Promise<{
    deletedOrderId: string;
    updatedSeriesOrders: Order[];
    unlockedOrders: Order[];
  }>;
  createRecurringRule(input: CreateRecurringRuleInput): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }>;
  updateRecurringRule(
    ruleId: string,
    input: UpdateRecurringRuleInput,
  ): Promise<RecurringRule>;
  toggleRecurringRuleActive(
    ruleId: string,
    isActive: boolean,
  ): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }>;
  deleteRecurringRule(ruleId: string): Promise<void>;
  triggerRecurringRuleNow(ruleId: string): Promise<{
    rule: RecurringRule;
    order: Order;
    attachments: OrderAttachment[];
  }>;
  syncRecurringAndOverdue(): Promise<{
    orders: Order[];
    attachments: OrderAttachment[];
    recurringRules: RecurringRule[];
    createdOrderIds: string[];
    changedOrderIds: string[];
  }>;
  reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }>;
  resetDemoData?(): Promise<TerminalSnapshot>;
}

// ---------- Recurring Rule Builders ----------

function normalizeRuleBonus(input: CreateRecurringRuleInput) {
  let bonusMode = input.bonusMode ?? 'none';
  if (!input.isTimed && bonusMode === 'early_per_day') {
    bonusMode = 'none';
  }
  if (bonusMode === 'early_per_day') {
    const bonusPerDay = Math.max(0, Math.floor(input.bonusPerDay ?? 0));
    if (bonusPerDay <= 0) {
      return {
        bonusMode: 'none' as const,
        bonusPerDay: 0,
        bonusInitial: 0,
        bonusDecayPerDay: 0,
      };
    }
    return {
      bonusMode: 'early_per_day' as const,
      bonusPerDay,
      bonusInitial: 0,
      bonusDecayPerDay: 0,
    };
  }
  if (bonusMode === 'decay_from_release') {
    const bonusInitial = Math.max(0, Math.floor(input.bonusInitial ?? 0));
    const bonusDecayPerDay = Math.max(0, Math.floor(input.bonusDecayPerDay ?? 0));
    if (bonusInitial <= 0) {
      return {
        bonusMode: 'none' as const,
        bonusPerDay: 0,
        bonusInitial: 0,
        bonusDecayPerDay: 0,
      };
    }
    return {
      bonusMode: 'decay_from_release' as const,
      bonusPerDay: 0,
      bonusInitial,
      bonusDecayPerDay,
    };
  }
  return {
    bonusMode: 'none' as const,
    bonusPerDay: 0,
    bonusInitial: 0,
    bonusDecayPerDay: 0,
  };
}

function buildNewRecurringRuleRecord(
  input: CreateRecurringRuleInput,
  now: Date,
): RecurringRule {
  const title = input.title.trim();
  if (!title) throw new Error('週期訂單標題不可為空');
  if (!input.personaId) throw new Error('必須選擇委託分身');
  if (!input.orderTypeId) throw new Error('必須選擇訂單類型');

  const anchorDate = input.anchorDate.trim() || getTaiwanDateString(now);
  const bonus = normalizeRuleBonus(input);

  const baseRule: RecurringRule = {
    id: generateId(),
    personaId: input.personaId,
    orderTypeId: input.orderTypeId,
    title,
    description: input.description.trim(),
    difficulty: input.difficulty,
    isTimed: input.isTimed,
    autoAccept: input.isTimed ? Boolean(input.autoAccept) : false,
    bonusMode: bonus.bonusMode,
    bonusPerDay: bonus.bonusPerDay,
    bonusInitial: bonus.bonusInitial,
    bonusDecayPerDay: bonus.bonusDecayPerDay,
    recurrenceType: input.recurrenceType,
    recurrenceConfig: input.recurrenceConfig ?? {},
    overlapPolicy: input.overlapPolicy ?? 'stack',
    endMode: input.endMode ?? 'never',
    endDate:
      input.endMode === 'until_date' && input.endDate?.trim()
        ? input.endDate.trim()
        : null,
    maxOccurrences:
      input.endMode === 'max_occurrences' &&
      input.maxOccurrences &&
      input.maxOccurrences >= 1
        ? Math.floor(input.maxOccurrences)
        : null,
    generatedCount: 0,
    anchorDate,
    lastGeneratedDate: null,
    nextRunDate: anchorDate,
    templateAttachments: input.templateAttachments ?? [],
    isActive: input.isActive ?? true,
    createdAt: now.toISOString(),
  };

  if (baseRule.recurrenceType === 'after_completion_days') {
    return baseRule;
  }

  const anchorNow = new Date(buildTaiwanStartOfDayIso(anchorDate));
  const firstPreview = previewNextOccurrences(baseRule, 1, anchorNow);
  return {
    ...baseRule,
    nextRunDate: firstPreview[0]?.releaseDate ?? null,
  };
}

function applyRecurringRuleUpdate(
  existing: RecurringRule,
  input: UpdateRecurringRuleInput,
  now: Date,
): RecurringRule {
  const title = input.title.trim();
  if (!title) throw new Error('週期訂單標題不可為空');
  if (!input.personaId) throw new Error('必須選擇委託分身');
  if (!input.orderTypeId) throw new Error('必須選擇訂單類型');

  const anchorDate = input.anchorDate.trim() || existing.anchorDate;
  const bonus = normalizeRuleBonus(input);

  const updated: RecurringRule = {
    ...existing,
    personaId: input.personaId,
    orderTypeId: input.orderTypeId,
    title,
    description: input.description.trim(),
    difficulty: input.difficulty,
    isTimed: input.isTimed,
    autoAccept: input.isTimed ? Boolean(input.autoAccept) : false,
    bonusMode: bonus.bonusMode,
    bonusPerDay: bonus.bonusPerDay,
    bonusInitial: bonus.bonusInitial,
    bonusDecayPerDay: bonus.bonusDecayPerDay,
    recurrenceType: input.recurrenceType,
    recurrenceConfig: input.recurrenceConfig ?? {},
    overlapPolicy: input.overlapPolicy ?? 'stack',
    endMode: input.endMode ?? 'never',
    endDate:
      input.endMode === 'until_date' && input.endDate?.trim()
        ? input.endDate.trim()
        : null,
    maxOccurrences:
      input.endMode === 'max_occurrences' &&
      input.maxOccurrences &&
      input.maxOccurrences >= 1
        ? Math.floor(input.maxOccurrences)
        : null,
    anchorDate,
    templateAttachments: input.templateAttachments ?? existing.templateAttachments,
    isActive: input.isActive ?? existing.isActive,
  };

  if (updated.recurrenceType === 'after_completion_days') {
    if (!updated.lastGeneratedDate) {
      return { ...updated, nextRunDate: anchorDate };
    }
    return updated;
  }

  const nextPreview = previewNextOccurrences(updated, 1, now);
  return {
    ...updated,
    nextRunDate: nextPreview[0]?.releaseDate ?? null,
  };
}

// ---------- Local Storage Repository ----------

function buildLocalAttachmentsForOrder(
  orderId: string,
  inputs: AttachmentInput[] | undefined,
  nowIso: string,
): OrderAttachment[] {
  if (!inputs || inputs.length === 0) return [];
  return inputs.map((item) => ({
    id: item.id ?? generateId(),
    orderId,
    filePath: item.filePath,
    publicUrl: item.publicUrl,
    fileName: item.fileName,
    createdAt: nowIso,
  }));
}

function readLocalSnapshot(): TerminalSnapshot {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TerminalSnapshot>;
      if (
        Array.isArray(parsed.units) &&
        Array.isArray(parsed.personas) &&
        Array.isArray(parsed.orderTypes) &&
        Array.isArray(parsed.orders) &&
        Array.isArray(parsed.ledger)
      ) {
        return {
          units: parsed.units,
          personas: parsed.personas.map((p) => ({
            ...p,
            title: typeof p.title === 'string' ? p.title : '',
          })),
          orderTypes: parsed.orderTypes,
          series: Array.isArray(parsed.series)
            ? parsed.series.map((s) => ({
                ...s,
                completionBonusBase: s.completionBonusBase ?? 0,
                completionBonusScaled: s.completionBonusScaled ?? 0,
              }))
            : [],
          recurringRules: Array.isArray(parsed.recurringRules)
            ? parsed.recurringRules
            : [],
          orders: parsed.orders.map((o) => ({
            ...o,
            seriesBonusLikes: o.seriesBonusLikes ?? 0,
            recurringOccurrenceDate: o.recurringOccurrenceDate ?? null,
            availableUnread: Boolean(o.availableUnread),
            acceptedUnread: Boolean(o.acceptedUnread),
            deletedAt: o.deletedAt ?? null,
          })),
          attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
          ledger: parsed.ledger.map((l) => ({
            ...l,
            seriesBonusLikes: l.seriesBonusLikes ?? 0,
          })),
        };
      }
    }
  } catch {
    // Fall back to fresh seed data if storage is corrupted
  }
  const seeded = createSeedSnapshot();
  writeLocalSnapshot(seeded);
  return seeded;
}

function writeLocalSnapshot(snapshot: TerminalSnapshot): void {
  window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
}

export class LocalDataService implements TerminalDataService {
  readonly mode: DataMode = 'local';

  async loadSnapshot(): Promise<TerminalSnapshot> {
    const snapshot = readLocalSnapshot();
    const sync = this.applyLocalSync(snapshot, new Date());
    if (sync.changed) {
      writeLocalSnapshot(sync.snapshot);
      return sync.snapshot;
    }
    return snapshot;
  }

  async createUnit(name: string, logoUrl?: string | null): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.units.some((u) => u.name === clean)) {
      throw new Error('此單位名稱已存在');
    }
    const unit: Unit = {
      id: generateId(),
      name: clean,
      logoUrl: logoUrl ?? null,
      createdAt: new Date().toISOString(),
    };
    writeLocalSnapshot({ ...snapshot, units: [...snapshot.units, unit] });
    return unit;
  }

  async renameUnit(
    id: string,
    name: string,
    logoUrl?: string | null,
  ): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.units.some((u) => u.id !== id && u.name === clean)) {
      throw new Error('此單位名稱已存在');
    }
    let updated: Unit | null = null;
    const units = snapshot.units.map((u) => {
      if (u.id === id) {
        updated = {
          ...u,
          name: clean,
          logoUrl: logoUrl !== undefined ? logoUrl : (u.logoUrl ?? null),
        };
        return updated;
      }
      return u;
    });
    if (!updated) throw new Error('找不到指定單位');
    writeLocalSnapshot({ ...snapshot, units });
    return updated;
  }

  async deleteUnit(id: string): Promise<void> {
    const snapshot = readLocalSnapshot();
    if (snapshot.personas.some((p) => p.unitId === id)) {
      throw new Error('仍有分身屬於此單位，請先修改或移除相關分身');
    }
    writeLocalSnapshot({
      ...snapshot,
      units: snapshot.units.filter((u) => u.id !== id),
    });
  }

  async createPersona(input: {
    unitId: string;
    name: string;
    title?: string;
    description: string;
    avatarUrl?: string | null;
  }): Promise<Persona> {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('分身名稱不可為空');
    if (!input.unitId) throw new Error('必須選擇所屬單位');
    const snapshot = readLocalSnapshot();
    const persona: Persona = {
      id: generateId(),
      unitId: input.unitId,
      name: cleanName,
      title: (input.title ?? '').trim(),
      description: input.description.trim(),
      avatarUrl: input.avatarUrl ?? null,
      createdAt: new Date().toISOString(),
    };
    writeLocalSnapshot({ ...snapshot, personas: [...snapshot.personas, persona] });
    return persona;
  }

  async updatePersona(
    id: string,
    input: {
      unitId: string;
      name: string;
      title?: string;
      description: string;
      avatarUrl?: string | null;
    },
  ): Promise<Persona> {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('分身名稱不可為空');
    if (!input.unitId) throw new Error('必須選擇所屬單位');
    const snapshot = readLocalSnapshot();
    let updated: Persona | null = null;
    const personas = snapshot.personas.map((p) => {
      if (p.id === id) {
        updated = {
          ...p,
          unitId: input.unitId,
          name: cleanName,
          title: input.title !== undefined ? input.title.trim() : p.title,
          description: input.description.trim(),
          avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : p.avatarUrl,
        };
        return updated;
      }
      return p;
    });
    if (!updated) throw new Error('找不到指定分身');
    writeLocalSnapshot({ ...snapshot, personas });
    return updated;
  }

  async deletePersona(id: string): Promise<void> {
    const snapshot = readLocalSnapshot();
    if (snapshot.orders.some((o) => o.personaId === id)) {
      throw new Error('此分身已開立過訂單，為保留歷史帳本與紀錄無法直接刪除');
    }
    if (snapshot.recurringRules.some((r) => r.personaId === id)) {
      throw new Error('此分身仍關聯週期排程規則，請先移除或改派排程分身');
    }
    writeLocalSnapshot({
      ...snapshot,
      personas: snapshot.personas.filter((p) => p.id !== id),
    });
  }

  async uploadPersonaAvatar(file: File): Promise<string> {
    const compressed = await compressAvatarImage(file, 256);
    return compressed.dataUrl;
  }

  async deletePersonaAvatar(_avatarUrl: string): Promise<void> {
    // Local mode stores inline compressed data URLs directly on persona records.
  }

  async uploadOrderAttachmentFile(file: File): Promise<{
    filePath: string;
    publicUrl: string;
    fileName: string;
  }> {
    const compressed = await compressAttachmentImage(file, 1200);
    return {
      filePath: `local/att-${Date.now()}-${generateId().slice(0, 8)}.${compressed.ext}`,
      publicUrl: compressed.dataUrl,
      fileName: file.name || `attachment.${compressed.ext}`,
    };
  }

  async deleteOrderAttachmentFile(_filePath: string): Promise<void> {
    // Local mode stores inline data URLs inside snapshots.
  }

  async createOrderType(input: { name: string; color: string }): Promise<OrderType> {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('訂單類型名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.orderTypes.some((t) => t.name === cleanName)) {
      throw new Error('此訂單類型名稱已存在');
    }
    const orderType: OrderType = {
      id: generateId(),
      name: cleanName,
      color: input.color,
      createdAt: new Date().toISOString(),
    };
    writeLocalSnapshot({
      ...snapshot,
      orderTypes: [...snapshot.orderTypes, orderType],
    });
    return orderType;
  }

  async updateOrderType(
    id: string,
    input: { name: string; color: string },
  ): Promise<OrderType> {
    const cleanName = input.name.trim();
    if (!cleanName) throw new Error('訂單類型名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.orderTypes.some((t) => t.id !== id && t.name === cleanName)) {
      throw new Error('此訂單類型名稱已存在');
    }
    let updated: OrderType | null = null;
    const orderTypes = snapshot.orderTypes.map((t) => {
      if (t.id === id) {
        updated = { ...t, name: cleanName, color: input.color };
        return updated;
      }
      return t;
    });
    if (!updated) throw new Error('找不到指定訂單類型');
    writeLocalSnapshot({ ...snapshot, orderTypes });
    return updated;
  }

  async deleteOrderType(id: string): Promise<void> {
    const snapshot = readLocalSnapshot();
    if (snapshot.orders.some((o) => o.orderTypeId === id)) {
      throw new Error('仍有訂單使用此類型，無法直接刪除');
    }
    if (snapshot.recurringRules.some((r) => r.orderTypeId === id)) {
      throw new Error('仍有週期排程使用此類型，無法直接刪除');
    }
    writeLocalSnapshot({
      ...snapshot,
      orderTypes: snapshot.orderTypes.filter((t) => t.id !== id),
    });
  }

  async createOrder(
    input: CreateOrderInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const snapshot = readLocalSnapshot();
    const now = new Date();
    const nextNum = getNextOrderCodeNumber(snapshot.orders);
    const created = createOrderRecord(input, nextNum, now);
    const newAttachments = buildLocalAttachmentsForOrder(
      created.id,
      input.attachments,
      now.toISOString(),
    );
    writeLocalSnapshot({
      ...snapshot,
      orders: [created, ...snapshot.orders],
      attachments: [...snapshot.attachments, ...newAttachments],
    });
    return { order: created, attachments: newAttachments };
  }

  async updateOrder(
    orderId: string,
    input: UpdateOrderInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const updated = updateOrderRecord(target, input, now);
    let nextAttachments = snapshot.attachments;
    let orderAttachments = snapshot.attachments.filter((a) => a.orderId === orderId);

    if (input.attachments !== undefined) {
      const existingById = new Map(orderAttachments.map((a) => [a.id, a]));
      orderAttachments = input.attachments.map((item) => {
        if (item.id && existingById.has(item.id)) {
          return existingById.get(item.id)!;
        }
        return {
          id: generateId(),
          orderId,
          filePath: item.filePath,
          publicUrl: item.publicUrl,
          fileName: item.fileName,
          createdAt: now.toISOString(),
        };
      });
      nextAttachments = [
        ...snapshot.attachments.filter((a) => a.orderId !== orderId),
        ...orderAttachments,
      ];
    }

    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
      attachments: nextAttachments,
    });
    return { order: updated, attachments: orderAttachments };
  }

  async releaseOrderNow(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = releaseOrderNowRule(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async acceptOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = acceptOrderRule(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async markOrderRead(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = markOrderReadRule(target);
    if (updated !== target) {
      writeLocalSnapshot({
        ...snapshot,
        orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
      });
    }
    return updated;
  }

  async returnOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = returnOrderToAvailable(target);
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async failOrder(
    orderId: string,
  ): Promise<{ order: Order; unlockedOrders: Order[] }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const failed = failOrderManually(target, now);
    const nextOrders = snapshot.orders.map((o) => (o.id === orderId ? failed : o));
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    const finalOrder = reconciled.orders.find((o) => o.id === orderId) ?? failed;

    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
    });
    return { order: finalOrder, unlockedOrders };
  }

  async completeOrder(orderId: string): Promise<{
    order: Order;
    ledgerEntry: LikesLedgerEntry;
    bonusSummary: string;
    seriesBonusResult: SeriesCompletionBonusResult | null;
    unlockedOrders: Order[];
    updatedRecurringRule: RecurringRule | null;
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const {
      order: completedBase,
      ledgerEntry: baseLedger,
      bonusSummary,
    } = completeOrderRule(target, now);

    let finalCompletedOrder = completedBase;
    let totalBonusLikes = baseLedger.bonusLikes;
    let seriesBonusLikes = 0;
    let seriesBonusResult: SeriesCompletionBonusResult | null = null;

    if (target.seriesId) {
      const series = snapshot.series.find((s) => s.id === target.seriesId);
      if (series) {
        const allSeriesOrders = snapshot.orders
          .filter((o) => o.seriesId === target.seriesId)
          .map((o) => (o.id === orderId ? completedBase : o));
        const allCompleted =
          allSeriesOrders.length > 0 &&
          allSeriesOrders.every((o) => o.status === 'completed');
        const alreadyAwarded = allSeriesOrders.some((o) => o.seriesBonusLikes > 0);
        if (
          allCompleted &&
          !alreadyAwarded &&
          (series.completionBonusBase > 0 || series.completionBonusScaled > 0)
        ) {
          const res = computeSeriesCompletionBonus(series, allSeriesOrders);
          if (res.totalSeriesBonus > 0) {
            seriesBonusResult = res;
            seriesBonusLikes = res.totalSeriesBonus;
            totalBonusLikes = baseLedger.bonusLikes + res.totalSeriesBonus;
            finalCompletedOrder = {
              ...completedBase,
              seriesBonusLikes: res.totalSeriesBonus,
            };
          }
        }
      }
    }

    const fullEntry: LikesLedgerEntry = {
      id: generateId(),
      orderId: baseLedger.orderId,
      personaId: baseLedger.personaId,
      baseLikes: baseLedger.baseLikes,
      bonusLikes: totalBonusLikes,
      seriesBonusLikes,
      totalLikes: baseLedger.baseLikes + totalBonusLikes,
      awardedAt: baseLedger.awardedAt,
    };

    let updatedRecurringRule: RecurringRule | null = null;
    let nextRules = snapshot.recurringRules;
    if (target.recurringRuleId && finalCompletedOrder.endedAt) {
      const rule = snapshot.recurringRules.find(
        (r) => r.id === target.recurringRuleId,
      );
      if (
        rule &&
        rule.recurrenceType === 'after_completion_days' &&
        rule.isActive
      ) {
        updatedRecurringRule = scheduleAfterCompletionNextRun(
          rule,
          finalCompletedOrder.endedAt,
        );
        nextRules = snapshot.recurringRules.map((r) =>
          r.id === updatedRecurringRule!.id ? updatedRecurringRule! : r,
        );
      }
    }

    const nextOrders = snapshot.orders.map((o) =>
      o.id === orderId ? finalCompletedOrder : o,
    );
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ?? finalCompletedOrder;

    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
      recurringRules: nextRules,
      ledger: [fullEntry, ...snapshot.ledger],
    });
    return {
      order: finalOrder,
      ledgerEntry: fullEntry,
      bonusSummary,
      seriesBonusResult,
      unlockedOrders,
      updatedRecurringRule,
    };
  }

  async reopenOrder(orderId: string): Promise<{
    order: Order;
    clawedBackOrder: Order | null;
    updatedLedgerEntry: LikesLedgerEntry | null;
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = reopenCompletedOrder(target, new Date());

    let clawedBackOrder: Order | null = null;
    let updatedLedgerEntry: LikesLedgerEntry | null = null;
    let nextOrders = snapshot.orders.map((o) => (o.id === orderId ? updated : o));
    let nextLedger = snapshot.ledger.filter((entry) => entry.orderId !== orderId);

    if (target.seriesId) {
      const holder = nextOrders.find(
        (o) =>
          o.seriesId === target.seriesId &&
          o.id !== orderId &&
          o.seriesBonusLikes > 0,
      );
      if (holder) {
        clawedBackOrder = { ...holder, seriesBonusLikes: 0 };
        nextOrders = nextOrders.map((o) =>
          o.id === holder.id ? clawedBackOrder! : o,
        );
        nextLedger = nextLedger.map((entry) => {
          if (entry.orderId === holder.id) {
            updatedLedgerEntry = {
              ...entry,
              bonusLikes: holder.awardedBonusLikes,
              seriesBonusLikes: 0,
              totalLikes: entry.baseLikes + holder.awardedBonusLikes,
            };
            return updatedLedgerEntry;
          }
          return entry;
        });
      }
    }

    writeLocalSnapshot({
      ...snapshot,
      orders: nextOrders,
      ledger: nextLedger,
    });
    return { order: updated, clawedBackOrder, updatedLedgerEntry };
  }

  async pauseOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = pauseOrderRule(target);
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async resumeOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = resumePausedOrderRule(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async cancelOrder(
    orderId: string,
  ): Promise<{ order: Order; unlockedOrders: Order[] }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const cancelled = cancelOrderRule(target, now);
    const nextOrders = snapshot.orders.map((o) => (o.id === orderId ? cancelled : o));
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ?? cancelled;

    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
    });
    return { order: finalOrder, unlockedOrders };
  }

  async restoreOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = restoreFailedOrCancelledOrder(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async softDeleteOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const softDeleted: Order = {
      ...target,
      deletedAt: now.toISOString(),
      availableUnread: false,
      acceptedUnread: false,
    };
    const nextOrders = snapshot.orders.map((o) => (o.id === orderId ? softDeleted : o));
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
    });
    return {
      order: reconciled.orders.find((o) => o.id === orderId) ?? softDeleted,
      updatedOrders: reconciled.orders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  async restoreDeletedOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const restored: Order = {
      ...target,
      deletedAt: null,
    };
    const nextOrders = snapshot.orders.map((o) => (o.id === orderId ? restored : o));
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
    });
    return {
      order: reconciled.orders.find((o) => o.id === orderId) ?? restored,
      updatedOrders: reconciled.orders,
    };
  }

  async deleteOrder(orderId: string): Promise<{
    deletedOrderId: string;
    deletedSeriesId: string | null;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');

    let nextOrders = snapshot.orders.filter((o) => o.id !== orderId);
    let nextSeries = snapshot.series;
    let deletedSeriesId: string | null = null;

    if (target.seriesId) {
      const remaining = nextOrders
        .filter((o) => o.seriesId === target.seriesId)
        .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));

      if (remaining.length === 0) {
        nextSeries = snapshot.series.filter((s) => s.id !== target.seriesId);
        deletedSeriesId = target.seriesId;
      } else {
        const posMap = new Map(remaining.map((o, idx) => [o.id, idx + 1]));
        nextOrders = nextOrders.map((o) => {
          if (o.seriesId !== target.seriesId) return o;
          return { ...o, seriesPosition: posMap.get(o.id) ?? o.seriesPosition };
        });
      }
    }

    const reconciled = reconcileOverdueOrders(nextOrders, new Date());
    writeLocalSnapshot({
      ...snapshot,
      series: nextSeries,
      orders: reconciled.orders,
      attachments: snapshot.attachments.filter((a) => a.orderId !== orderId),
      ledger: snapshot.ledger.filter((l) => l.orderId !== orderId),
    });

    return {
      deletedOrderId: orderId,
      deletedSeriesId,
      updatedOrders: reconciled.orders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  async createSeries(input: CreateSeriesInput): Promise<{
    series: OrderSeries;
    orders: Order[];
    attachments: OrderAttachment[];
  }> {
    const snapshot = readLocalSnapshot();
    const now = new Date();
    const nextNum = getNextOrderCodeNumber(snapshot.orders);
    const { series, orders } = createSeriesRecords(input, nextNum, now);

    const createdAttachments: OrderAttachment[] = [];
    input.steps.forEach((step, idx) => {
      const order = orders[idx];
      if (order && step.attachments && step.attachments.length > 0) {
        createdAttachments.push(
          ...buildLocalAttachmentsForOrder(order.id, step.attachments, now.toISOString()),
        );
      }
    });

    writeLocalSnapshot({
      ...snapshot,
      series: [series, ...snapshot.series],
      orders: [...orders, ...snapshot.orders],
      attachments: [...snapshot.attachments, ...createdAttachments],
    });
    return { series, orders, attachments: createdAttachments };
  }

  async updateSeries(
    seriesId: string,
    input: {
      title: string;
      description: string;
      personaId?: string;
      completionBonusBase?: number;
      completionBonusScaled?: number;
    },
  ): Promise<{ series: OrderSeries; updatedOrders: Order[] }> {
    const clean = input.title.trim();
    if (!clean) throw new Error('系列名稱不可為空');
    const snapshot = readLocalSnapshot();
    let updated: OrderSeries | null = null;
    let personaChanged = false;
    const nextSeries = snapshot.series.map((s) => {
      if (s.id === seriesId) {
        const nextPersonaId = input.personaId?.trim() || s.personaId;
        personaChanged = nextPersonaId !== s.personaId;
        updated = {
          ...s,
          personaId: nextPersonaId,
          title: clean,
          description: input.description.trim(),
          completionBonusBase:
            input.completionBonusBase !== undefined
              ? Math.max(0, Math.floor(input.completionBonusBase))
              : s.completionBonusBase,
          completionBonusScaled:
            input.completionBonusScaled !== undefined
              ? Math.max(0, Math.floor(input.completionBonusScaled))
              : s.completionBonusScaled,
        };
        return updated;
      }
      return s;
    });
    if (!updated) throw new Error('找不到指定系列訂單');
    const finalSeries: OrderSeries = updated;
    const updatedOrders: Order[] = [];
    const nextOrders = personaChanged
      ? snapshot.orders.map((o) => {
          if (o.seriesId === seriesId) {
            const nextOrder = { ...o, personaId: finalSeries.personaId };
            updatedOrders.push(nextOrder);
            return nextOrder;
          }
          return o;
        })
      : snapshot.orders;
    writeLocalSnapshot({ ...snapshot, series: nextSeries, orders: nextOrders });
    return { series: finalSeries, updatedOrders };
  }

  async appendSeriesStep(
    seriesId: string,
    step: CreateSeriesStepInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const snapshot = readLocalSnapshot();
    const series = snapshot.series.find((s) => s.id === seriesId);
    if (!series) throw new Error('找不到指定系列訂單');
    const existingOrders = snapshot.orders.filter((o) => o.seriesId === seriesId);
    const now = new Date();
    const nextNum = getNextOrderCodeNumber(snapshot.orders);
    const appended = createAppendedSeriesOrder(
      series,
      existingOrders,
      step,
      nextNum,
      now,
    );
    const newAttachments = buildLocalAttachmentsForOrder(
      appended.id,
      step.attachments,
      now.toISOString(),
    );
    writeLocalSnapshot({
      ...snapshot,
      orders: [appended, ...snapshot.orders],
      attachments: [...snapshot.attachments, ...newAttachments],
    });
    return { order: appended, attachments: newAttachments };
  }

  async reorderSeriesSteps(
    seriesId: string,
    orderedOrderIds: string[],
  ): Promise<Order[]> {
    const snapshot = readLocalSnapshot();
    const nowMs = Date.now();
    const positionMap = new Map(orderedOrderIds.map((id, idx) => [id, idx + 1]));
    const orderById = new Map(snapshot.orders.map((o) => [o.id, o]));

    const demoteToScheduledIds = new Set<string>();
    for (let idx = 0; idx < orderedOrderIds.length; idx++) {
      const order = orderById.get(orderedOrderIds[idx]);
      if (!order || order.seriesId !== seriesId || order.status !== 'available') {
        continue;
      }
      if (idx > 0) {
        const prev = orderById.get(orderedOrderIds[idx - 1]);
        const prevSatisfied =
          prev &&
          (prev.status === 'completed' ||
            (CLOSED_STATUSES.includes(prev.status) &&
              prev.releaseNextOnFailOrExpire));
        if (!prevSatisfied) {
          demoteToScheduledIds.add(order.id);
        }
      }
    }

    const updatedOrders = snapshot.orders.map((o) => {
      if (o.seriesId !== seriesId) return o;
      const nextPos = positionMap.get(o.id);
      if (nextPos === undefined) return o;
      if (demoteToScheduledIds.has(o.id)) {
        const keepFutureRelease =
          o.releaseAt && new Date(o.releaseAt).getTime() > nowMs
            ? o.releaseAt
            : null;
        return {
          ...o,
          seriesPosition: nextPos,
          status: 'scheduled' as const,
          releaseAt: keepFutureRelease,
          availableUnread: false,
          acceptedUnread: false,
        };
      }
      return { ...o, seriesPosition: nextPos };
    });
    const reconciled = reconcileOverdueOrders(updatedOrders, new Date());
    writeLocalSnapshot({ ...snapshot, orders: reconciled.orders });
    return reconciled.orders
      .filter((o) => o.seriesId === seriesId)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
  }

  async deleteSeriesStep(orderId: string): Promise<{
    deletedOrderId: string;
    updatedSeriesOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target || !target.seriesId) throw new Error('找不到指定系列步驟');
    if (target.status !== 'scheduled') {
      throw new Error('僅可移除尚未解鎖釋出的系列步驟');
    }
    const seriesId = target.seriesId;
    const sameSeries = snapshot.orders
      .filter((o) => o.seriesId === seriesId)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
    if (sameSeries.length <= 1) {
      throw new Error('系列至少需保留 1 張訂單');
    }
    const remaining = sameSeries.filter((o) => o.id !== orderId);
    const nextPosMap = new Map(remaining.map((o, idx) => [o.id, idx + 1]));

    const filteredOrders = snapshot.orders
      .filter((o) => o.id !== orderId)
      .map((o) => {
        if (o.seriesId !== seriesId) return o;
        return {
          ...o,
          seriesPosition: nextPosMap.get(o.id) ?? o.seriesPosition,
        };
      });

    const reconciled = reconcileOverdueOrders(filteredOrders, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
      attachments: snapshot.attachments.filter((a) => a.orderId !== orderId),
    });

    const updatedSeriesOrders = reconciled.orders
      .filter((o) => o.seriesId === seriesId)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));

    return {
      deletedOrderId: orderId,
      updatedSeriesOrders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  private applyLocalSync(snapshot: TerminalSnapshot, now: Date) {
    // 1. Auto-purge soft-deleted orders older than 7 days
    const expiredTrashIds = new Set(
      snapshot.orders
        .filter((o) => isSoftDeleteExpired(o, now))
        .map((o) => o.id),
    );
    const activeBaseOrders =
      expiredTrashIds.size > 0
        ? snapshot.orders.filter((o) => !expiredTrashIds.has(o.id))
        : snapshot.orders;
    const activeBaseAttachments =
      expiredTrashIds.size > 0
        ? snapshot.attachments.filter((a) => !expiredTrashIds.has(a.orderId))
        : snapshot.attachments;
    const activeBaseLedger =
      expiredTrashIds.size > 0
        ? snapshot.ledger.filter((l) => !expiredTrashIds.has(l.orderId))
        : snapshot.ledger;

    const generated = generateDueRecurringOrders(
      snapshot.recurringRules,
      activeBaseOrders,
      getNextOrderCodeNumber(activeBaseOrders),
      now,
    );
    const updatedRuleMap = new Map(generated.updatedRules.map((r) => [r.id, r]));
    const nextRules = snapshot.recurringRules.map(
      (r) => updatedRuleMap.get(r.id) ?? r,
    );
    const combinedOrders = [...generated.createdOrders, ...activeBaseOrders];
    const reconciled = reconcileOverdueOrders(combinedOrders, now);
    const nextAttachments =
      generated.createdAttachments.length > 0
        ? [...activeBaseAttachments, ...generated.createdAttachments]
        : activeBaseAttachments;

    const changed =
      expiredTrashIds.size > 0 ||
      generated.createdOrders.length > 0 ||
      generated.updatedRules.length > 0 ||
      reconciled.changedIds.length > 0;

    const nextSnapshot: TerminalSnapshot = changed
      ? {
          ...snapshot,
          recurringRules: nextRules,
          orders: reconciled.orders,
          attachments: nextAttachments,
          ledger: activeBaseLedger,
        }
      : snapshot;

    return {
      snapshot: nextSnapshot,
      createdOrders: generated.createdOrders,
      createdAttachments: generated.createdAttachments,
      changedOrderIds: [
        ...reconciled.changedIds,
        ...Array.from(expiredTrashIds),
      ],
      changed,
    };
  }

  async createRecurringRule(input: CreateRecurringRuleInput): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }> {
    const snapshot = readLocalSnapshot();
    const now = new Date();
    const draft = buildNewRecurringRuleRecord(input, now);
    const withRule: TerminalSnapshot = {
      ...snapshot,
      recurringRules: [draft, ...snapshot.recurringRules],
    };
    const sync = this.applyLocalSync(withRule, now);
    writeLocalSnapshot(sync.snapshot);

    const savedRule =
      sync.snapshot.recurringRules.find((r) => r.id === draft.id) ?? draft;
    const spawnedForRule = sync.snapshot.orders.filter(
      (o) =>
        o.recurringRuleId === savedRule.id &&
        sync.createdOrders.some((c) => c.id === o.id),
    );
    return {
      rule: savedRule,
      spawnedOrders: spawnedForRule,
      spawnedAttachments: sync.createdAttachments,
    };
  }

  async updateRecurringRule(
    ruleId: string,
    input: UpdateRecurringRuleInput,
  ): Promise<RecurringRule> {
    const snapshot = readLocalSnapshot();
    const existing = snapshot.recurringRules.find((r) => r.id === ruleId);
    if (!existing) throw new Error('找不到指定週期規則');
    const updated = applyRecurringRuleUpdate(existing, input, new Date());
    writeLocalSnapshot({
      ...snapshot,
      recurringRules: snapshot.recurringRules.map((r) =>
        r.id === ruleId ? updated : r,
      ),
    });
    return updated;
  }

  async toggleRecurringRuleActive(
    ruleId: string,
    isActive: boolean,
  ): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }> {
    const snapshot = readLocalSnapshot();
    const existing = snapshot.recurringRules.find((r) => r.id === ruleId);
    if (!existing) throw new Error('找不到指定週期規則');
    const toggled: RecurringRule = { ...existing, isActive };
    const withToggled: TerminalSnapshot = {
      ...snapshot,
      recurringRules: snapshot.recurringRules.map((r) =>
        r.id === ruleId ? toggled : r,
      ),
    };
    if (!isActive) {
      writeLocalSnapshot(withToggled);
      return { rule: toggled, spawnedOrders: [], spawnedAttachments: [] };
    }

    const sync = this.applyLocalSync(withToggled, new Date());
    writeLocalSnapshot(sync.snapshot);
    const savedRule =
      sync.snapshot.recurringRules.find((r) => r.id === ruleId) ?? toggled;
    const spawnedForRule = sync.snapshot.orders.filter(
      (o) =>
        o.recurringRuleId === savedRule.id &&
        sync.createdOrders.some((c) => c.id === o.id),
    );
    return {
      rule: savedRule,
      spawnedOrders: spawnedForRule,
      spawnedAttachments: sync.createdAttachments,
    };
  }

  async deleteRecurringRule(ruleId: string): Promise<void> {
    const snapshot = readLocalSnapshot();
    writeLocalSnapshot({
      ...snapshot,
      recurringRules: snapshot.recurringRules.filter((r) => r.id !== ruleId),
      orders: snapshot.orders.map((o) =>
        o.recurringRuleId === ruleId ? { ...o, recurringRuleId: null } : o,
      ),
    });
  }

  async triggerRecurringRuleNow(ruleId: string): Promise<{
    rule: RecurringRule;
    order: Order;
    attachments: OrderAttachment[];
  }> {
    const snapshot = readLocalSnapshot();
    const rule = snapshot.recurringRules.find((r) => r.id === ruleId);
    if (!rule) throw new Error('找不到指定週期規則');
    const now = new Date();
    const nextNum = getNextOrderCodeNumber(snapshot.orders);
    const { order, attachments } = instantiateRecurringOrder(
      rule,
      null,
      nextNum,
      now,
    );
    const nextCount = rule.generatedCount + 1;
    const hitMax =
      rule.endMode === 'max_occurrences' &&
      rule.maxOccurrences !== null &&
      nextCount >= rule.maxOccurrences;
    const updatedRule: RecurringRule = {
      ...rule,
      generatedCount: nextCount,
      isActive: hitMax ? false : rule.isActive,
      nextRunDate: hitMax ? null : rule.nextRunDate,
    };
    writeLocalSnapshot({
      ...snapshot,
      recurringRules: snapshot.recurringRules.map((r) =>
        r.id === ruleId ? updatedRule : r,
      ),
      orders: [order, ...snapshot.orders],
      attachments: [...snapshot.attachments, ...attachments],
    });
    return { rule: updatedRule, order, attachments };
  }

  async syncRecurringAndOverdue(): Promise<{
    orders: Order[];
    attachments: OrderAttachment[];
    recurringRules: RecurringRule[];
    createdOrderIds: string[];
    changedOrderIds: string[];
  }> {
    const snapshot = readLocalSnapshot();
    const sync = this.applyLocalSync(snapshot, new Date());
    if (sync.changed) {
      writeLocalSnapshot(sync.snapshot);
    }
    return {
      orders: sync.snapshot.orders,
      attachments: sync.snapshot.attachments,
      recurringRules: sync.snapshot.recurringRules,
      createdOrderIds: sync.createdOrders.map((o) => o.id),
      changedOrderIds: sync.changedOrderIds,
    };
  }

  async reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }> {
    const snapshot = readLocalSnapshot();
    const reconciled = reconcileOverdueOrders(snapshot.orders, new Date());
    if (reconciled.changedIds.length > 0) {
      writeLocalSnapshot({ ...snapshot, orders: reconciled.orders });
    }
    return { orders: reconciled.orders, changedIds: reconciled.changedIds };
  }

  async resetDemoData(): Promise<TerminalSnapshot> {
    const seeded = createSeedSnapshot(new Date());
    writeLocalSnapshot(seeded);
    return seeded;
  }
}

// ---------- Supabase Cloud Repository ----------

interface DbUnitRow {
  id: string;
  owner_id: string;
  name: string;
  logo_url?: string | null;
  created_at: string;
}

interface DbPersonaRow {
  id: string;
  owner_id: string;
  unit_id: string;
  name: string;
  title?: string;
  description: string;
  avatar_url: string | null;
  created_at: string;
}

interface DbOrderTypeRow {
  id: string;
  owner_id: string;
  name: string;
  color: string;
  created_at: string;
}

interface DbOrderSeriesRow {
  id: string;
  owner_id: string;
  persona_id: string;
  title: string;
  description: string;
  completion_bonus_base?: number;
  completion_bonus_scaled?: number;
  created_at: string;
}

interface DbOrderAttachmentRow {
  id: string;
  owner_id: string;
  order_id: string;
  file_path: string;
  public_url: string;
  file_name: string;
  created_at: string;
}

interface DbOrderRow {
  id: string;
  owner_id: string;
  order_code: string;
  persona_id: string;
  order_type_id: string;
  title: string;
  description: string;
  difficulty: number;
  base_likes: number;
  status: Order['status'];
  is_timed: boolean;
  auto_accept: boolean;
  created_at: string;
  release_at: string | null;
  deadline_at: string | null;
  accepted_at: string | null;
  ended_at: string | null;
  bonus_mode: Order['bonusMode'];
  bonus_per_day: number;
  bonus_initial: number;
  bonus_decay_per_day: number;
  awarded_base_likes: number;
  awarded_bonus_likes: number;
  series_bonus_likes?: number;
  series_id: string | null;
  series_position: number | null;
  release_next_on_fail_or_expire: boolean;
  recurring_rule_id: string | null;
  recurring_occurrence_date?: string | null;
  cloned_from_order_id: string | null;
  current_version: number;
  available_unread?: boolean;
  accepted_unread?: boolean;
  deleted_at?: string | null;
}

interface DbLedgerRow {
  id: string;
  owner_id: string;
  order_id: string;
  persona_id: string;
  base_likes: number;
  bonus_likes: number;
  series_bonus_likes?: number;
  total_likes: number;
  awarded_at: string;
}

interface DbRecurringRuleRow {
  id: string;
  owner_id: string;
  persona_id: string;
  order_type_id: string;
  title: string;
  description: string;
  difficulty: number;
  is_timed: boolean;
  auto_accept: boolean;
  bonus_mode: Order['bonusMode'];
  bonus_per_day: number;
  bonus_initial: number;
  bonus_decay_per_day: number;
  recurrence_type: RecurringRule['recurrenceType'];
  recurrence_config: RecurringRule['recurrenceConfig'];
  overlap_policy?: RecurringRule['overlapPolicy'];
  end_mode?: RecurringRule['endMode'];
  end_date?: string | null;
  max_occurrences?: number | null;
  generated_count?: number;
  anchor_date?: string;
  last_generated_date?: string | null;
  next_run_date: string | null;
  template_attachments?: AttachmentInput[];
  is_active: boolean;
  created_at: string;
}

function mapUnit(row: DbUnitRow): Unit {
  return {
    id: row.id,
    name: row.name,
    logoUrl: row.logo_url ?? null,
    createdAt: row.created_at,
  };
}

function mapPersona(row: DbPersonaRow): Persona {
  return {
    id: row.id,
    unitId: row.unit_id,
    name: row.name,
    title: row.title ?? '',
    description: row.description,
    avatarUrl: row.avatar_url,
    createdAt: row.created_at,
  };
}

function mapOrderType(row: DbOrderTypeRow): OrderType {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: row.created_at,
  };
}

function mapSeries(row: DbOrderSeriesRow): OrderSeries {
  return {
    id: row.id,
    personaId: row.persona_id,
    title: row.title,
    description: row.description,
    completionBonusBase: row.completion_bonus_base ?? 0,
    completionBonusScaled: row.completion_bonus_scaled ?? 0,
    createdAt: row.created_at,
  };
}

function mapAttachment(row: DbOrderAttachmentRow): OrderAttachment {
  return {
    id: row.id,
    orderId: row.order_id,
    filePath: row.file_path,
    publicUrl: row.public_url,
    fileName: row.file_name,
    createdAt: row.created_at,
  };
}

function mapOrder(row: DbOrderRow): Order {
  return {
    id: row.id,
    orderCode: row.order_code,
    personaId: row.persona_id,
    orderTypeId: row.order_type_id,
    title: row.title,
    description: row.description,
    difficulty: row.difficulty,
    baseLikes: row.base_likes,
    status: row.status,
    isTimed: row.is_timed,
    autoAccept: row.auto_accept,
    createdAt: row.created_at,
    releaseAt: row.release_at,
    deadlineAt: row.deadline_at,
    acceptedAt: row.accepted_at,
    endedAt: row.ended_at,
    bonusMode: row.bonus_mode,
    bonusPerDay: row.bonus_per_day,
    bonusInitial: row.bonus_initial,
    bonusDecayPerDay: row.bonus_decay_per_day,
    awardedBaseLikes: row.awarded_base_likes,
    awardedBonusLikes: row.awarded_bonus_likes,
    seriesBonusLikes: row.series_bonus_likes ?? 0,
    seriesId: row.series_id,
    seriesPosition: row.series_position,
    releaseNextOnFailOrExpire: row.release_next_on_fail_or_expire,
    recurringRuleId: row.recurring_rule_id,
    recurringOccurrenceDate: row.recurring_occurrence_date ?? null,
    clonedFromOrderId: row.cloned_from_order_id,
    currentVersion: row.current_version,
    availableUnread: Boolean(row.available_unread),
    acceptedUnread: Boolean(row.accepted_unread),
    deletedAt: row.deleted_at ?? null,
  };
}

function mapLedger(row: DbLedgerRow): LikesLedgerEntry {
  return {
    id: row.id,
    orderId: row.order_id,
    personaId: row.persona_id,
    baseLikes: row.base_likes,
    bonusLikes: row.bonus_likes,
    seriesBonusLikes: row.series_bonus_likes ?? 0,
    totalLikes: row.total_likes,
    awardedAt: row.awarded_at,
  };
}

function mapRecurringRule(row: DbRecurringRuleRow): RecurringRule {
  return {
    id: row.id,
    personaId: row.persona_id,
    orderTypeId: row.order_type_id,
    title: row.title,
    description: row.description,
    difficulty: row.difficulty,
    isTimed: row.is_timed,
    autoAccept: row.auto_accept,
    bonusMode: row.bonus_mode,
    bonusPerDay: row.bonus_per_day,
    bonusInitial: row.bonus_initial,
    bonusDecayPerDay: row.bonus_decay_per_day,
    recurrenceType: row.recurrence_type,
    recurrenceConfig: row.recurrence_config ?? {},
    overlapPolicy: row.overlap_policy ?? 'stack',
    endMode: row.end_mode ?? 'never',
    endDate: row.end_date ?? null,
    maxOccurrences: row.max_occurrences ?? null,
    generatedCount: row.generated_count ?? 0,
    anchorDate: row.anchor_date ?? row.created_at.slice(0, 10),
    lastGeneratedDate: row.last_generated_date ?? null,
    nextRunDate: row.next_run_date,
    templateAttachments: Array.isArray(row.template_attachments)
      ? row.template_attachments
      : [],
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

function translatePgError(err: { code?: string; message: string }, fallback: string): Error {
  if (err.code === '23505') {
    return new Error('名稱重複，請使用其他名稱');
  }
  if (err.code === '23503') {
    return new Error('此項目仍有關聯資料（如分身、訂單或週期排程），無法直接刪除');
  }
  return new Error(err.message || fallback);
}

export class SupabaseDataService implements TerminalDataService {
  readonly mode: DataMode = 'supabase';
  private readonly ownerId: string;

  constructor(ownerId: string) {
    this.ownerId = ownerId;
  }

  private getClient() {
    if (!supabase) {
      throw new Error('Supabase 尚未設定完成');
    }
    return supabase;
  }

  async loadSnapshot(): Promise<TerminalSnapshot> {
    const client = this.getClient();
    const [
      unitsRes,
      personasRes,
      typesRes,
      seriesRes,
      rulesRes,
      ordersRes,
      attachmentsRes,
      ledgerRes,
    ] = await Promise.all([
      client.from('units').select('*').order('created_at', { ascending: true }),
      client.from('personas').select('*').order('created_at', { ascending: true }),
      client.from('order_types').select('*').order('created_at', { ascending: true }),
      client.from('order_series').select('*').order('created_at', { ascending: false }),
      client.from('recurring_rules').select('*').order('created_at', { ascending: false }),
      client.from('orders').select('*').order('created_at', { ascending: false }),
      client
        .from('order_attachments')
        .select('*')
        .order('created_at', { ascending: true }),
      client.from('likes_ledger').select('*').order('awarded_at', { ascending: false }),
    ]);

    if (unitsRes.error) throw translatePgError(unitsRes.error, '載入單位失敗');
    if (personasRes.error) throw translatePgError(personasRes.error, '載入分身失敗');
    if (typesRes.error) throw translatePgError(typesRes.error, '載入訂單類型失敗');
    if (seriesRes.error) throw translatePgError(seriesRes.error, '載入系列訂單失敗');
    if (rulesRes.error) throw translatePgError(rulesRes.error, '載入週期排程規則失敗');
    if (ordersRes.error) throw translatePgError(ordersRes.error, '載入訂單失敗');
    if (attachmentsRes.error) {
      throw translatePgError(attachmentsRes.error, '載入訂單附件失敗');
    }
    if (ledgerRes.error) throw translatePgError(ledgerRes.error, '載入讚數帳本失敗');

    const rules = (rulesRes.data as DbRecurringRuleRow[]).map(mapRecurringRule);
    const orders = (ordersRes.data as DbOrderRow[]).map(mapOrder);
    const baseAttachments = (attachmentsRes.data as DbOrderAttachmentRow[]).map(
      mapAttachment,
    );

    const sync = await this.runRecurringGenerationAndReconcile(
      new Date(),
      rules,
      orders,
    );

    return {
      units: (unitsRes.data as DbUnitRow[]).map(mapUnit),
      personas: (personasRes.data as DbPersonaRow[]).map(mapPersona),
      orderTypes: (typesRes.data as DbOrderTypeRow[]).map(mapOrderType),
      series: (seriesRes.data as DbOrderSeriesRow[]).map(mapSeries),
      recurringRules: sync.recurringRules,
      orders: sync.orders,
      attachments: [...baseAttachments, ...sync.createdAttachments],
      ledger: (ledgerRes.data as DbLedgerRow[]).map(mapLedger),
    };
  }

  async createUnit(name: string, logoUrl?: string | null): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('units')
      .insert({
        owner_id: this.ownerId,
        name: clean,
        logo_url: logoUrl ?? null,
      })
      .select()
      .single();
    if (error) throw translatePgError(error, '建立單位失敗');
    return mapUnit(data as DbUnitRow);
  }

  async renameUnit(
    id: string,
    name: string,
    logoUrl?: string | null,
  ): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const client = this.getClient();
    const patch: { name: string; logo_url?: string | null } = { name: clean };
    if (logoUrl !== undefined) {
      patch.logo_url = logoUrl;
    }
    const { data, error } = await client
      .from('units')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新單位失敗');
    return mapUnit(data as DbUnitRow);
  }

  async deleteUnit(id: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client.from('units').delete().eq('id', id);
    if (error) throw translatePgError(error, '刪除單位失敗');
  }

  async createPersona(input: {
    unitId: string;
    name: string;
    title?: string;
    description: string;
    avatarUrl?: string | null;
  }): Promise<Persona> {
    const clean = input.name.trim();
    if (!clean) throw new Error('分身名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('personas')
      .insert({
        owner_id: this.ownerId,
        unit_id: input.unitId,
        name: clean,
        title: (input.title ?? '').trim(),
        description: input.description.trim(),
        avatar_url: input.avatarUrl ?? null,
      })
      .select()
      .single();
    if (error) throw translatePgError(error, '建立分身失敗');
    return mapPersona(data as DbPersonaRow);
  }

  async updatePersona(
    id: string,
    input: {
      unitId: string;
      name: string;
      title?: string;
      description: string;
      avatarUrl?: string | null;
    },
  ): Promise<Persona> {
    const clean = input.name.trim();
    if (!clean) throw new Error('分身名稱不可為空');
    const client = this.getClient();
    const patch: {
      unit_id: string;
      name: string;
      title?: string;
      description: string;
      avatar_url?: string | null;
    } = {
      unit_id: input.unitId,
      name: clean,
      description: input.description.trim(),
    };
    if (input.title !== undefined) {
      patch.title = input.title.trim();
    }
    if (input.avatarUrl !== undefined) {
      patch.avatar_url = input.avatarUrl;
    }
    const { data, error } = await client
      .from('personas')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新分身失敗');
    return mapPersona(data as DbPersonaRow);
  }

  async deletePersona(id: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client.from('personas').delete().eq('id', id);
    if (error) throw translatePgError(error, '刪除分身失敗');
  }

  async uploadPersonaAvatar(file: File): Promise<string> {
    const client = this.getClient();
    const { blob, mimeType, ext } = await compressAvatarImage(file, 512);
    const filePath = `${this.ownerId}/avatar-${Date.now()}-${generateId().slice(0, 8)}.${ext}`;
    const { error: uploadError } = await client.storage
      .from('avatars')
      .upload(filePath, blob, {
        contentType: mimeType,
        upsert: false,
      });
    if (uploadError) {
      throw new Error(`分身照片上傳失敗：${uploadError.message}`);
    }
    const { data } = client.storage.from('avatars').getPublicUrl(filePath);
    return data.publicUrl;
  }

  async deletePersonaAvatar(avatarUrl: string): Promise<void> {
    const marker = '/storage/v1/object/public/avatars/';
    const idx = avatarUrl.indexOf(marker);
    if (idx === -1) return;
    const rawPath = avatarUrl.slice(idx + marker.length).split('?')[0];
    if (!rawPath || !rawPath.startsWith(`${this.ownerId}/`)) {
      return;
    }
    const client = this.getClient();
    await client.storage.from('avatars').remove([rawPath]).catch(() => {
      // Best-effort cleanup; ignore missing objects
    });
  }

  async uploadOrderAttachmentFile(file: File): Promise<{
    filePath: string;
    publicUrl: string;
    fileName: string;
  }> {
    const client = this.getClient();
    const { blob, mimeType, ext } = await compressAttachmentImage(file, 1400);
    const filePath = `${this.ownerId}/att-${Date.now()}-${generateId().slice(0, 8)}.${ext}`;
    const { error: uploadError } = await client.storage
      .from('order-attachments')
      .upload(filePath, blob, {
        contentType: mimeType,
        upsert: false,
      });
    if (uploadError) {
      throw new Error(`訂單附件上傳失敗：${uploadError.message}`);
    }
    const { data } = client.storage.from('order-attachments').getPublicUrl(filePath);
    return {
      filePath,
      publicUrl: data.publicUrl,
      fileName: file.name || `attachment.${ext}`,
    };
  }

  async deleteOrderAttachmentFile(filePath: string): Promise<void> {
    if (!filePath || !filePath.startsWith(`${this.ownerId}/`)) {
      return;
    }
    const client = this.getClient();
    await client.storage.from('order-attachments').remove([filePath]).catch(() => {
      // Best-effort cleanup; ignore missing objects
    });
  }

  async createOrderType(input: { name: string; color: string }): Promise<OrderType> {
    const clean = input.name.trim();
    if (!clean) throw new Error('訂單類型名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('order_types')
      .insert({ owner_id: this.ownerId, name: clean, color: input.color })
      .select()
      .single();
    if (error) throw translatePgError(error, '建立訂單類型失敗');
    return mapOrderType(data as DbOrderTypeRow);
  }

  async updateOrderType(
    id: string,
    input: { name: string; color: string },
  ): Promise<OrderType> {
    const clean = input.name.trim();
    if (!clean) throw new Error('訂單類型名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('order_types')
      .update({ name: clean, color: input.color })
      .eq('id', id)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新訂單類型失敗');
    return mapOrderType(data as DbOrderTypeRow);
  }

  async deleteOrderType(id: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client.from('order_types').delete().eq('id', id);
    if (error) throw translatePgError(error, '刪除訂單類型失敗');
  }

  private async insertAttachmentsForOrder(
    orderId: string,
    inputs: AttachmentInput[] | undefined,
  ): Promise<OrderAttachment[]> {
    if (!inputs || inputs.length === 0) return [];
    const client = this.getClient();
    const rows = inputs.map((item) => ({
      owner_id: this.ownerId,
      order_id: orderId,
      file_path: item.filePath,
      public_url: item.publicUrl,
      file_name: item.fileName,
    }));
    const { data, error } = await client
      .from('order_attachments')
      .insert(rows)
      .select();
    if (error) throw translatePgError(error, '儲存訂單附件失敗');
    return (data as DbOrderAttachmentRow[]).map(mapAttachment);
  }

  private async cleanupUnusedStoragePaths(paths: string[]): Promise<void> {
    if (paths.length === 0) return;
    const client = this.getClient();
    const uniquePaths = Array.from(new Set(paths)).filter((p) =>
      p.startsWith(`${this.ownerId}/`),
    );
    if (uniquePaths.length === 0) return;
    const { data: stillUsed } = await client
      .from('order_attachments')
      .select('file_path')
      .in('file_path', uniquePaths);
    const usedSet = new Set(
      ((stillUsed as Array<{ file_path: string }> | null) ?? []).map(
        (r) => r.file_path,
      ),
    );
    for (const filePath of uniquePaths) {
      if (!usedSet.has(filePath)) {
        await this.deleteOrderAttachmentFile(filePath);
      }
    }
  }

  private toDbRecurringInsert(rule: RecurringRule) {
    return {
      id: rule.id,
      owner_id: this.ownerId,
      persona_id: rule.personaId,
      order_type_id: rule.orderTypeId,
      title: rule.title,
      description: rule.description,
      difficulty: rule.difficulty,
      is_timed: rule.isTimed,
      auto_accept: rule.autoAccept,
      bonus_mode: rule.bonusMode,
      bonus_per_day: rule.bonusPerDay,
      bonus_initial: rule.bonusInitial,
      bonus_decay_per_day: rule.bonusDecayPerDay,
      recurrence_type: rule.recurrenceType,
      recurrence_config: rule.recurrenceConfig,
      overlap_policy: rule.overlapPolicy,
      end_mode: rule.endMode,
      end_date: rule.endDate,
      max_occurrences: rule.maxOccurrences,
      generated_count: rule.generatedCount,
      anchor_date: rule.anchorDate,
      last_generated_date: rule.lastGeneratedDate,
      next_run_date: rule.nextRunDate,
      template_attachments: rule.templateAttachments,
      is_active: rule.isActive,
      created_at: rule.createdAt,
    };
  }

  private toDbOrderInsert(draft: Order) {
    return {
      id: draft.id,
      owner_id: this.ownerId,
      order_code: draft.orderCode,
      persona_id: draft.personaId,
      order_type_id: draft.orderTypeId,
      title: draft.title,
      description: draft.description,
      difficulty: draft.difficulty,
      base_likes: draft.baseLikes,
      status: draft.status,
      is_timed: draft.isTimed,
      auto_accept: draft.autoAccept,
      created_at: draft.createdAt,
      release_at: draft.releaseAt,
      deadline_at: draft.deadlineAt,
      accepted_at: draft.acceptedAt,
      ended_at: draft.endedAt,
      bonus_mode: draft.bonusMode,
      bonus_per_day: draft.bonusPerDay,
      bonus_initial: draft.bonusInitial,
      bonus_decay_per_day: draft.bonusDecayPerDay,
      awarded_base_likes: draft.awardedBaseLikes,
      awarded_bonus_likes: draft.awardedBonusLikes,
      series_bonus_likes: draft.seriesBonusLikes,
      series_id: draft.seriesId,
      series_position: draft.seriesPosition,
      release_next_on_fail_or_expire: draft.releaseNextOnFailOrExpire,
      recurring_rule_id: draft.recurringRuleId,
      recurring_occurrence_date: draft.recurringOccurrenceDate,
      cloned_from_order_id: draft.clonedFromOrderId,
      available_unread: draft.availableUnread,
      accepted_unread: draft.acceptedUnread,
    };
  }

  private async reconcileAndPersistAll(
    now: Date,
  ): Promise<{ orders: Order[]; changedOrders: Order[]; changedIds: string[] }> {
    const client = this.getClient();
    const { data, error } = await client
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw translatePgError(error, '讀取訂單失敗');

    const orders = (data as DbOrderRow[]).map(mapOrder);
    const reconciled = reconcileOverdueOrders(orders, now);
    if (reconciled.changedOrders.length > 0) {
      await Promise.all(
        reconciled.changedOrders.map((o) =>
          client
            .from('orders')
            .update({
              status: o.status,
              release_at: o.releaseAt,
              accepted_at: o.acceptedAt,
              ended_at: o.endedAt,
              available_unread: o.availableUnread,
              accepted_unread: o.acceptedUnread,
            })
            .eq('id', o.id),
        ),
      );
    }
    return reconciled;
  }

  async createOrder(
    input: CreateOrderInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const client = this.getClient();
    const { data: existingCodes, error: codeErr } = await client
      .from('orders')
      .select('order_code');
    if (codeErr) throw translatePgError(codeErr, '讀取訂單編號失敗');

    const pseudoOrders = (existingCodes as Array<{ order_code: string }>).map(
      (row) => ({ orderCode: row.order_code }) as Order,
    );
    const nextNum = getNextOrderCodeNumber(pseudoOrders);
    const draft = createOrderRecord(input, nextNum, new Date());

    const { data, error } = await client
      .from('orders')
      .insert(this.toDbOrderInsert(draft))
      .select()
      .single();
    if (error) throw translatePgError(error, '開立訂單失敗');

    const order = mapOrder(data as DbOrderRow);
    const attachments = await this.insertAttachmentsForOrder(
      order.id,
      input.attachments,
    );
    return { order, attachments };
  }

  async updateOrder(
    orderId: string,
    input: UpdateOrderInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = updateOrderRecord(current, input, new Date());

    const { data, error } = await client
      .from('orders')
      .update({
        persona_id: next.personaId,
        order_type_id: next.orderTypeId,
        title: next.title,
        description: next.description,
        difficulty: next.difficulty,
        base_likes: next.baseLikes,
        status: next.status,
        is_timed: next.isTimed,
        auto_accept: next.autoAccept,
        release_at: next.releaseAt,
        deadline_at: next.deadlineAt,
        accepted_at: next.acceptedAt,
        bonus_mode: next.bonusMode,
        bonus_per_day: next.bonusPerDay,
        bonus_initial: next.bonusInitial,
        bonus_decay_per_day: next.bonusDecayPerDay,
        release_next_on_fail_or_expire: next.releaseNextOnFailOrExpire,
        available_unread: next.availableUnread,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新訂單失敗');

    const { data: existingAttRows, error: attErr } = await client
      .from('order_attachments')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });
    if (attErr) throw translatePgError(attErr, '讀取訂單附件失敗');

    const existingAttachments = (
      existingAttRows as DbOrderAttachmentRow[]
    ).map(mapAttachment);

    if (input.attachments !== undefined) {
      const keepIds = new Set(
        input.attachments.map((a) => a.id).filter((id): id is string => Boolean(id)),
      );
      const removed = existingAttachments.filter((a) => !keepIds.has(a.id));
      if (removed.length > 0) {
        const { error: delErr } = await client
          .from('order_attachments')
          .delete()
          .in(
            'id',
            removed.map((r) => r.id),
          );
        if (delErr) throw translatePgError(delErr, '移除訂單附件失敗');
        await this.cleanupUnusedStoragePaths(removed.map((r) => r.filePath));
      }

      const existingIdsSet = new Set(existingAttachments.map((a) => a.id));
      const toInsert = input.attachments.filter(
        (a) => !a.id || !existingIdsSet.has(a.id),
      );
      await this.insertAttachmentsForOrder(orderId, toInsert);

      const { data: reloadedRows, error: reloadErr } = await client
        .from('order_attachments')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true });
      if (reloadErr) throw translatePgError(reloadErr, '重載訂單附件失敗');

      return {
        order: mapOrder(data as DbOrderRow),
        attachments: (reloadedRows as DbOrderAttachmentRow[]).map(mapAttachment),
      };
    }

    return {
      order: mapOrder(data as DbOrderRow),
      attachments: existingAttachments,
    };
  }

  async releaseOrderNow(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = releaseOrderNowRule(current, new Date());

    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        release_at: next.releaseAt,
        accepted_at: next.acceptedAt,
        available_unread: next.availableUnread,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '立即釋出訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  private async fetchOrderById(orderId: string): Promise<Order> {
    const client = this.getClient();
    const { data, error } = await client
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();
    if (error) throw translatePgError(error, '找不到指定訂單');
    return mapOrder(data as DbOrderRow);
  }

  async acceptOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = acceptOrderRule(current, new Date());
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        accepted_at: next.acceptedAt,
        ended_at: next.endedAt,
        available_unread: next.availableUnread,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '承接訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async markOrderRead(orderId: string): Promise<Order> {
    const client = this.getClient();
    const { data, error } = await client
      .from('orders')
      .update({ available_unread: false, accepted_unread: false })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新已讀狀態失敗');
    return mapOrder(data as DbOrderRow);
  }

  async returnOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = returnOrderToAvailable(current);
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        accepted_at: next.acceptedAt,
        available_unread: next.availableUnread,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '退回訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async failOrder(
    orderId: string,
  ): Promise<{ order: Order; unlockedOrders: Order[] }> {
    const client = this.getClient();
    const now = new Date();
    const current = await this.fetchOrderById(orderId);
    const next = failOrderManually(current, now);
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
        available_unread: false,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '宣告失敗操作失敗');

    const reconciled = await this.reconcileAndPersistAll(now);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ?? mapOrder(data as DbOrderRow);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    return { order: finalOrder, unlockedOrders };
  }

  async completeOrder(orderId: string): Promise<{
    order: Order;
    ledgerEntry: LikesLedgerEntry;
    bonusSummary: string;
    seriesBonusResult: SeriesCompletionBonusResult | null;
    unlockedOrders: Order[];
    updatedRecurringRule: RecurringRule | null;
  }> {
    const client = this.getClient();
    const now = new Date();
    const current = await this.fetchOrderById(orderId);
    const {
      order: completedBase,
      ledgerEntry: baseLedger,
      bonusSummary,
    } = completeOrderRule(current, now);

    let finalCompletedOrder = completedBase;
    let totalBonusLikes = baseLedger.bonusLikes;
    let seriesBonusLikes = 0;
    let seriesBonusResult: SeriesCompletionBonusResult | null = null;

    if (current.seriesId) {
      const [seriesRes, seriesOrdersRes] = await Promise.all([
        client.from('order_series').select('*').eq('id', current.seriesId).single(),
        client.from('orders').select('*').eq('series_id', current.seriesId),
      ]);
      if (seriesRes.error) {
        throw translatePgError(seriesRes.error, '讀取系列訂單資訊失敗');
      }
      if (seriesOrdersRes.error) {
        throw translatePgError(seriesOrdersRes.error, '讀取系列步驟訂單失敗');
      }
      const series = mapSeries(seriesRes.data as DbOrderSeriesRow);
      const allSeriesOrders = (seriesOrdersRes.data as DbOrderRow[])
        .map(mapOrder)
        .map((o) => (o.id === orderId ? completedBase : o));
      const allCompleted =
        allSeriesOrders.length > 0 &&
        allSeriesOrders.every((o) => o.status === 'completed');
      const alreadyAwarded = allSeriesOrders.some((o) => o.seriesBonusLikes > 0);
      if (
        allCompleted &&
        !alreadyAwarded &&
        (series.completionBonusBase > 0 || series.completionBonusScaled > 0)
      ) {
        const res = computeSeriesCompletionBonus(series, allSeriesOrders);
        if (res.totalSeriesBonus > 0) {
          seriesBonusResult = res;
          seriesBonusLikes = res.totalSeriesBonus;
          totalBonusLikes = baseLedger.bonusLikes + res.totalSeriesBonus;
          finalCompletedOrder = {
            ...completedBase,
            seriesBonusLikes: res.totalSeriesBonus,
          };
        }
      }
    }

    const { data: orderData, error: orderErr } = await client
      .from('orders')
      .update({
        status: finalCompletedOrder.status,
        ended_at: finalCompletedOrder.endedAt,
        awarded_base_likes: finalCompletedOrder.awardedBaseLikes,
        awarded_bonus_likes: finalCompletedOrder.awardedBonusLikes,
        series_bonus_likes: finalCompletedOrder.seriesBonusLikes,
        available_unread: false,
        accepted_unread: false,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (orderErr) throw translatePgError(orderErr, '結案訂單失敗');

    const { data: ledgerData, error: ledgerErr } = await client
      .from('likes_ledger')
      .insert({
        owner_id: this.ownerId,
        order_id: baseLedger.orderId,
        persona_id: baseLedger.personaId,
        base_likes: baseLedger.baseLikes,
        bonus_likes: totalBonusLikes,
        series_bonus_likes: seriesBonusLikes,
        awarded_at: baseLedger.awardedAt,
      })
      .select()
      .single();
    if (ledgerErr) throw translatePgError(ledgerErr, '寫入讚數帳本失敗');

    let updatedRecurringRule: RecurringRule | null = null;
    if (current.recurringRuleId) {
      const { data: ruleRow } = await client
        .from('recurring_rules')
        .select('*')
        .eq('id', current.recurringRuleId)
        .maybeSingle();
      if (ruleRow) {
        const mappedRule = mapRecurringRule(ruleRow as DbRecurringRuleRow);
        if (
          mappedRule.recurrenceType === 'after_completion_days' &&
          mappedRule.isActive &&
          finalCompletedOrder.endedAt
        ) {
          const nextRule = scheduleAfterCompletionNextRun(
            mappedRule,
            finalCompletedOrder.endedAt,
          );
          const { data: savedRuleRow, error: ruleErr } = await client
            .from('recurring_rules')
            .update({
              next_run_date: nextRule.nextRunDate,
              is_active: nextRule.isActive,
            })
            .eq('id', mappedRule.id)
            .select()
            .single();
          if (ruleErr) throw translatePgError(ruleErr, '重排週期下次時間失敗');
          updatedRecurringRule = mapRecurringRule(savedRuleRow as DbRecurringRuleRow);
        }
      }
    }

    const reconciled = await this.reconcileAndPersistAll(now);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ??
      mapOrder(orderData as DbOrderRow);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);

    return {
      order: finalOrder,
      ledgerEntry: mapLedger(ledgerData as DbLedgerRow),
      bonusSummary,
      seriesBonusResult,
      unlockedOrders,
      updatedRecurringRule,
    };
  }

  async reopenOrder(orderId: string): Promise<{
    order: Order;
    clawedBackOrder: Order | null;
    updatedLedgerEntry: LikesLedgerEntry | null;
  }> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = reopenCompletedOrder(current, new Date());

    const { error: delLedgerErr } = await client
      .from('likes_ledger')
      .delete()
      .eq('order_id', orderId);
    if (delLedgerErr) throw translatePgError(delLedgerErr, '撤銷讚數帳本紀錄失敗');

    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        accepted_at: next.acceptedAt,
        ended_at: next.endedAt,
        awarded_base_likes: 0,
        awarded_bonus_likes: 0,
        series_bonus_likes: 0,
        available_unread: false,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '退回已結案訂單失敗');

    let clawedBackOrder: Order | null = null;
    let updatedLedgerEntry: LikesLedgerEntry | null = null;

    if (current.seriesId) {
      const { data: bonusHolders } = await client
        .from('orders')
        .select('*')
        .eq('series_id', current.seriesId)
        .gt('series_bonus_likes', 0);

      const holders = ((bonusHolders as DbOrderRow[] | null) ?? []).map(mapOrder);
      for (const holder of holders) {
        if (holder.id === orderId) continue;
        const { data: updatedHolder } = await client
          .from('orders')
          .update({ series_bonus_likes: 0 })
          .eq('id', holder.id)
          .select()
          .single();
        if (updatedHolder) {
          clawedBackOrder = mapOrder(updatedHolder as DbOrderRow);
        }
        const { data: updatedLedger } = await client
          .from('likes_ledger')
          .update({
            bonus_likes: holder.awardedBonusLikes,
            series_bonus_likes: 0,
          })
          .eq('order_id', holder.id)
          .select()
          .maybeSingle();
        if (updatedLedger) {
          updatedLedgerEntry = mapLedger(updatedLedger as DbLedgerRow);
        }
      }
    }

    return {
      order: mapOrder(data as DbOrderRow),
      clawedBackOrder,
      updatedLedgerEntry,
    };
  }

  async pauseOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = pauseOrderRule(current);
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        accepted_at: next.acceptedAt,
        available_unread: false,
        accepted_unread: false,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '暫停訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async resumeOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = resumePausedOrderRule(current, new Date());
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        accepted_at: next.acceptedAt,
        available_unread: next.availableUnread,
        accepted_unread: false,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '恢復訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async cancelOrder(
    orderId: string,
  ): Promise<{ order: Order; unlockedOrders: Order[] }> {
    const client = this.getClient();
    const now = new Date();
    const current = await this.fetchOrderById(orderId);
    const next = cancelOrderRule(current, now);
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
        available_unread: false,
        accepted_unread: false,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '取消訂單失敗');

    const reconciled = await this.reconcileAndPersistAll(now);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ?? mapOrder(data as DbOrderRow);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    return { order: finalOrder, unlockedOrders };
  }

  async restoreOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = restoreFailedOrCancelledOrder(current, new Date());
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
        accepted_at: next.acceptedAt,
        available_unread: next.availableUnread,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '恢復訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async softDeleteOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const client = this.getClient();
    const now = new Date();
    const { data, error } = await client
      .from('orders')
      .update({
        deleted_at: now.toISOString(),
        available_unread: false,
        accepted_unread: false,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '移至已刪除清單失敗');
    const softDeleted = mapOrder(data as DbOrderRow);
    const reconciled = await this.reconcileAndPersistAll(now);
    return {
      order: reconciled.orders.find((o) => o.id === orderId) ?? softDeleted,
      updatedOrders: reconciled.orders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  async restoreDeletedOrder(orderId: string): Promise<{
    order: Order;
    updatedOrders: Order[];
  }> {
    const client = this.getClient();
    const now = new Date();
    const { data, error } = await client
      .from('orders')
      .update({ deleted_at: null })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '恢復已刪除訂單失敗');
    const restored = mapOrder(data as DbOrderRow);
    const reconciled = await this.reconcileAndPersistAll(now);
    return {
      order: reconciled.orders.find((o) => o.id === orderId) ?? restored,
      updatedOrders: reconciled.orders,
    };
  }

  async deleteOrder(orderId: string): Promise<{
    deletedOrderId: string;
    deletedSeriesId: string | null;
    updatedOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const client = this.getClient();
    const target = await this.fetchOrderById(orderId);

    const { data: attRows } = await client
      .from('order_attachments')
      .select('file_path')
      .eq('order_id', orderId);
    const attPaths = ((attRows as Array<{ file_path: string }> | null) ?? []).map(
      (r) => r.file_path,
    );

    const { error: delErr } = await client.from('orders').delete().eq('id', orderId);
    if (delErr) throw translatePgError(delErr, '刪除訂單失敗');

    await this.cleanupUnusedStoragePaths(attPaths);

    let deletedSeriesId: string | null = null;
    if (target.seriesId) {
      const { data: remRows, error: remErr } = await client
        .from('orders')
        .select('*')
        .eq('series_id', target.seriesId);
      if (remErr) throw translatePgError(remErr, '讀取系列剩餘訂單失敗');

      const remaining = (remRows as DbOrderRow[])
        .map(mapOrder)
        .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));

      if (remaining.length === 0) {
        await client.from('order_series').delete().eq('id', target.seriesId);
        deletedSeriesId = target.seriesId;
      } else {
        await Promise.all(
          remaining.map((o, idx) =>
            client
              .from('orders')
              .update({ series_position: idx + 1 })
              .eq('id', o.id),
          ),
        );
      }
    }

    const reconciled = await this.reconcileAndPersistAll(new Date());
    return {
      deletedOrderId: orderId,
      deletedSeriesId,
      updatedOrders: reconciled.orders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  async createSeries(input: CreateSeriesInput): Promise<{
    series: OrderSeries;
    orders: Order[];
    attachments: OrderAttachment[];
  }> {
    const client = this.getClient();
    const { data: existingCodes, error: codeErr } = await client
      .from('orders')
      .select('order_code');
    if (codeErr) throw translatePgError(codeErr, '讀取訂單編號失敗');

    const pseudoOrders = (existingCodes as Array<{ order_code: string }>).map(
      (row) => ({ orderCode: row.order_code }) as Order,
    );
    const nextNum = getNextOrderCodeNumber(pseudoOrders);
    const { series, orders: draftOrders } = createSeriesRecords(
      input,
      nextNum,
      new Date(),
    );

    const { data: seriesData, error: seriesErr } = await client
      .from('order_series')
      .insert({
        id: series.id,
        owner_id: this.ownerId,
        persona_id: series.personaId,
        title: series.title,
        description: series.description,
        completion_bonus_base: series.completionBonusBase,
        completion_bonus_scaled: series.completionBonusScaled,
        created_at: series.createdAt,
      })
      .select()
      .single();
    if (seriesErr) throw translatePgError(seriesErr, '建立系列訂單失敗');

    const { data: ordersData, error: ordersErr } = await client
      .from('orders')
      .insert(draftOrders.map((d) => this.toDbOrderInsert(d)))
      .select();
    if (ordersErr) throw translatePgError(ordersErr, '建立系列步驟訂單失敗');

    const createdOrders = (ordersData as DbOrderRow[])
      .map(mapOrder)
      .sort((a, b) => (a.seriesPosition ?? 0) - (b.seriesPosition ?? 0));

    const allAttachments: OrderAttachment[] = [];
    for (let i = 0; i < input.steps.length; i += 1) {
      const step = input.steps[i];
      const draftOrder = draftOrders[i];
      if (draftOrder && step.attachments && step.attachments.length > 0) {
        const inserted = await this.insertAttachmentsForOrder(
          draftOrder.id,
          step.attachments,
        );
        allAttachments.push(...inserted);
      }
    }

    return {
      series: mapSeries(seriesData as DbOrderSeriesRow),
      orders: createdOrders,
      attachments: allAttachments,
    };
  }

  async updateSeries(
    seriesId: string,
    input: {
      title: string;
      description: string;
      personaId?: string;
      completionBonusBase?: number;
      completionBonusScaled?: number;
    },
  ): Promise<{ series: OrderSeries; updatedOrders: Order[] }> {
    const clean = input.title.trim();
    if (!clean) throw new Error('系列名稱不可為空');
    const client = this.getClient();
    const patch: {
      title: string;
      description: string;
      persona_id?: string;
      completion_bonus_base?: number;
      completion_bonus_scaled?: number;
    } = {
      title: clean,
      description: input.description.trim(),
    };
    if (input.personaId?.trim()) {
      patch.persona_id = input.personaId.trim();
    }
    if (input.completionBonusBase !== undefined) {
      patch.completion_bonus_base = Math.max(
        0,
        Math.floor(input.completionBonusBase),
      );
    }
    if (input.completionBonusScaled !== undefined) {
      patch.completion_bonus_scaled = Math.max(
        0,
        Math.floor(input.completionBonusScaled),
      );
    }
    const { data, error } = await client
      .from('order_series')
      .update(patch)
      .eq('id', seriesId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新系列資訊失敗');
    const updatedSeries = mapSeries(data as DbOrderSeriesRow);

    let updatedOrders: Order[] = [];
    if (patch.persona_id) {
      const { data: orderRows, error: ordErr } = await client
        .from('orders')
        .update({ persona_id: patch.persona_id })
        .eq('series_id', seriesId)
        .select();
      if (ordErr) throw translatePgError(ordErr, '同步更新系列訂單發起人失敗');
      updatedOrders = ((orderRows as DbOrderRow[] | null) ?? []).map(mapOrder);
    }

    return { series: updatedSeries, updatedOrders };
  }

  async appendSeriesStep(
    seriesId: string,
    step: CreateSeriesStepInput,
  ): Promise<{ order: Order; attachments: OrderAttachment[] }> {
    const client = this.getClient();
    const [seriesRes, ordersRes] = await Promise.all([
      client.from('order_series').select('*').eq('id', seriesId).single(),
      client.from('orders').select('*'),
    ]);
    if (seriesRes.error) throw translatePgError(seriesRes.error, '找不到指定系列訂單');
    if (ordersRes.error) throw translatePgError(ordersRes.error, '讀取訂單失敗');

    const series = mapSeries(seriesRes.data as DbOrderSeriesRow);
    const allOrders = (ordersRes.data as DbOrderRow[]).map(mapOrder);
    const existingSeriesOrders = allOrders.filter((o) => o.seriesId === seriesId);
    const nextNum = getNextOrderCodeNumber(allOrders);
    const draft = createAppendedSeriesOrder(
      series,
      existingSeriesOrders,
      step,
      nextNum,
      new Date(),
    );

    const { data, error } = await client
      .from('orders')
      .insert(this.toDbOrderInsert(draft))
      .select()
      .single();
    if (error) throw translatePgError(error, '追加系列步驟失敗');

    const order = mapOrder(data as DbOrderRow);
    const attachments = await this.insertAttachmentsForOrder(
      order.id,
      step.attachments,
    );
    return { order, attachments };
  }

  async reorderSeriesSteps(
    seriesId: string,
    orderedOrderIds: string[],
  ): Promise<Order[]> {
    const client = this.getClient();
    const nowMs = Date.now();
    const { data: existingRows, error: fetchErr } = await client
      .from('orders')
      .select('*')
      .eq('series_id', seriesId);
    if (fetchErr) throw translatePgError(fetchErr, '讀取系列步驟失敗');

    const orderById = new Map(
      ((existingRows as DbOrderRow[] | null) ?? [])
        .map(mapOrder)
        .map((o) => [o.id, o]),
    );

    const demoteToScheduledIds = new Set<string>();
    for (let idx = 0; idx < orderedOrderIds.length; idx++) {
      const order = orderById.get(orderedOrderIds[idx]);
      if (!order || order.status !== 'available') continue;
      if (idx > 0) {
        const prev = orderById.get(orderedOrderIds[idx - 1]);
        const prevSatisfied =
          prev &&
          (prev.status === 'completed' ||
            (CLOSED_STATUSES.includes(prev.status) &&
              prev.releaseNextOnFailOrExpire));
        if (!prevSatisfied) {
          demoteToScheduledIds.add(order.id);
        }
      }
    }

    await Promise.all(
      orderedOrderIds.map((id, idx) => {
        const existing = orderById.get(id);
        if (demoteToScheduledIds.has(id) && existing) {
          const keepFutureRelease =
            existing.releaseAt && new Date(existing.releaseAt).getTime() > nowMs
              ? existing.releaseAt
              : null;
          return client
            .from('orders')
            .update({
              series_position: idx + 1,
              status: 'scheduled',
              release_at: keepFutureRelease,
              available_unread: false,
              accepted_unread: false,
            })
            .eq('id', id)
            .eq('series_id', seriesId);
        }
        return client
          .from('orders')
          .update({ series_position: idx + 1 })
          .eq('id', id)
          .eq('series_id', seriesId);
      }),
    );
    const reconciled = await this.reconcileAndPersistAll(new Date());
    return reconciled.orders
      .filter((o) => o.seriesId === seriesId)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
  }

  async deleteSeriesStep(orderId: string): Promise<{
    deletedOrderId: string;
    updatedSeriesOrders: Order[];
    unlockedOrders: Order[];
  }> {
    const client = this.getClient();
    const target = await this.fetchOrderById(orderId);
    if (!target.seriesId) throw new Error('找不到指定系列步驟');
    if (target.status !== 'scheduled') {
      throw new Error('僅可移除尚未解鎖釋出的系列步驟');
    }
    const seriesId = target.seriesId;

    const { data: seriesRows, error: rowsErr } = await client
      .from('orders')
      .select('*')
      .eq('series_id', seriesId);
    if (rowsErr) throw translatePgError(rowsErr, '讀取系列步驟失敗');
    const sameSeries = (seriesRows as DbOrderRow[])
      .map(mapOrder)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
    if (sameSeries.length <= 1) {
      throw new Error('系列至少需保留 1 張訂單');
    }

    const { data: attRows } = await client
      .from('order_attachments')
      .select('file_path')
      .eq('order_id', orderId);
    const attPaths = ((attRows as Array<{ file_path: string }> | null) ?? []).map(
      (r) => r.file_path,
    );

    const { error: delErr } = await client.from('orders').delete().eq('id', orderId);
    if (delErr) throw translatePgError(delErr, '移除系列步驟失敗');

    await this.cleanupUnusedStoragePaths(attPaths);

    const remaining = sameSeries.filter((o) => o.id !== orderId);
    await Promise.all(
      remaining.map((o, idx) =>
        client
          .from('orders')
          .update({ series_position: idx + 1 })
          .eq('id', o.id),
      ),
    );

    const reconciled = await this.reconcileAndPersistAll(new Date());
    const updatedSeriesOrders = reconciled.orders
      .filter((o) => o.seriesId === seriesId)
      .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));

    return {
      deletedOrderId: orderId,
      updatedSeriesOrders,
      unlockedOrders: reconciled.changedOrders,
    };
  }

  private async runRecurringGenerationAndReconcile(
    now: Date,
    initialRules?: RecurringRule[],
    initialOrders?: Order[],
  ): Promise<{
    orders: Order[];
    createdOrders: Order[];
    createdAttachments: OrderAttachment[];
    recurringRules: RecurringRule[];
    changedOrderIds: string[];
  }> {
    const client = this.getClient();
    let rules = initialRules;
    let orders = initialOrders;

    if (!rules || !orders) {
      const [rulesRes, ordersRes] = await Promise.all([
        rules
          ? Promise.resolve({ data: null, error: null })
          : client
              .from('recurring_rules')
              .select('*')
              .order('created_at', { ascending: false }),
        orders
          ? Promise.resolve({ data: null, error: null })
          : client.from('orders').select('*').order('created_at', { ascending: false }),
      ]);
      if (rulesRes.error) throw translatePgError(rulesRes.error, '讀取週期規則失敗');
      if (ordersRes.error) throw translatePgError(ordersRes.error, '讀取訂單失敗');
      if (!rules && rulesRes.data) {
        rules = (rulesRes.data as DbRecurringRuleRow[]).map(mapRecurringRule);
      }
      if (!orders && ordersRes.data) {
        orders = (ordersRes.data as DbOrderRow[]).map(mapOrder);
      }
    }

    const safeRules = rules ?? [];
    let safeOrders = orders ?? [];

    // Auto-purge soft-deleted orders older than 7 days
    const expiredTrash = safeOrders.filter((o) => isSoftDeleteExpired(o, now));
    if (expiredTrash.length > 0) {
      const purgedIds = new Set<string>();
      for (const trashOrder of expiredTrash) {
        try {
          const { data: attRows } = await client
            .from('order_attachments')
            .select('file_path')
            .eq('order_id', trashOrder.id);
          const attPaths = ((attRows as Array<{ file_path: string }> | null) ?? []).map(
            (r) => r.file_path,
          );
          const { error: purgeErr } = await client
            .from('orders')
            .delete()
            .eq('id', trashOrder.id);
          if (!purgeErr) {
            purgedIds.add(trashOrder.id);
            await this.cleanupUnusedStoragePaths(attPaths);
          }
        } catch {
          // Ignore individual purge failure; retry on next sync
        }
      }
      if (purgedIds.size > 0) {
        safeOrders = safeOrders.filter((o) => !purgedIds.has(o.id));
      }
    }

    const nextCode = getNextOrderCodeNumber(safeOrders);
    const generated = generateDueRecurringOrders(
      safeRules,
      safeOrders,
      nextCode,
      now,
    );

    const insertedOrders: Order[] = [];
    const insertedAttachments: OrderAttachment[] = [];

    for (const draft of generated.createdOrders) {
      const { data: insertedRow, error: insErr } = await client
        .from('orders')
        .insert(this.toDbOrderInsert(draft))
        .select()
        .single();
      if (insErr) {
        if (insErr.code === '23505') {
          continue;
        }
        throw translatePgError(insErr, '建立週期排程訂單失敗');
      }
      const mapped = mapOrder(insertedRow as DbOrderRow);
      insertedOrders.push(mapped);

      const draftAtts = generated.createdAttachments.filter(
        (a) => a.orderId === draft.id,
      );
      if (draftAtts.length > 0) {
        const atts = await this.insertAttachmentsForOrder(
          mapped.id,
          draftAtts.map((a) => ({
            filePath: a.filePath,
            publicUrl: a.publicUrl,
            fileName: a.fileName,
          })),
        );
        insertedAttachments.push(...atts);
      }
    }

    const updatedRuleMap = new Map(generated.updatedRules.map((r) => [r.id, r]));
    if (generated.updatedRules.length > 0) {
      await Promise.all(
        generated.updatedRules.map((r) =>
          client
            .from('recurring_rules')
            .update({
              generated_count: r.generatedCount,
              last_generated_date: r.lastGeneratedDate,
              next_run_date: r.nextRunDate,
              is_active: r.isActive,
            })
            .eq('id', r.id),
        ),
      );
    }

    const combinedOrders = [...insertedOrders, ...safeOrders];
    const reconciled = reconcileOverdueOrders(combinedOrders, now);
    if (reconciled.changedOrders.length > 0) {
      await Promise.all(
        reconciled.changedOrders.map((o) =>
          client
            .from('orders')
            .update({
              status: o.status,
              release_at: o.releaseAt,
              accepted_at: o.acceptedAt,
              ended_at: o.endedAt,
              available_unread: o.availableUnread,
              accepted_unread: o.acceptedUnread,
            })
            .eq('id', o.id),
        ),
      );
    }

    const finalRules = safeRules.map((r) => updatedRuleMap.get(r.id) ?? r);
    return {
      orders: reconciled.orders,
      createdOrders: insertedOrders,
      createdAttachments: insertedAttachments,
      recurringRules: finalRules,
      changedOrderIds: reconciled.changedIds,
    };
  }

  async createRecurringRule(input: CreateRecurringRuleInput): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }> {
    const client = this.getClient();
    const now = new Date();
    const draft = buildNewRecurringRuleRecord(input, now);

    const { data, error } = await client
      .from('recurring_rules')
      .insert(this.toDbRecurringInsert(draft))
      .select()
      .single();
    if (error) throw translatePgError(error, '建立週期排程規則失敗');

    let savedRule = mapRecurringRule(data as DbRecurringRuleRow);
    const sync = await this.runRecurringGenerationAndReconcile(now);
    savedRule = sync.recurringRules.find((r) => r.id === savedRule.id) ?? savedRule;

    const spawnedForRule = sync.orders.filter(
      (o) =>
        o.recurringRuleId === savedRule.id &&
        sync.createdOrders.some((c) => c.id === o.id),
    );
    return {
      rule: savedRule,
      spawnedOrders: spawnedForRule,
      spawnedAttachments: sync.createdAttachments,
    };
  }

  async updateRecurringRule(
    ruleId: string,
    input: UpdateRecurringRuleInput,
  ): Promise<RecurringRule> {
    const client = this.getClient();
    const { data: existingRow, error: fetchErr } = await client
      .from('recurring_rules')
      .select('*')
      .eq('id', ruleId)
      .single();
    if (fetchErr) throw translatePgError(fetchErr, '找不到指定週期規則');

    const now = new Date();
    const next = applyRecurringRuleUpdate(
      mapRecurringRule(existingRow as DbRecurringRuleRow),
      input,
      now,
    );

    const { data, error } = await client
      .from('recurring_rules')
      .update({
        persona_id: next.personaId,
        order_type_id: next.orderTypeId,
        title: next.title,
        description: next.description,
        difficulty: next.difficulty,
        is_timed: next.isTimed,
        auto_accept: next.autoAccept,
        bonus_mode: next.bonusMode,
        bonus_per_day: next.bonusPerDay,
        bonus_initial: next.bonusInitial,
        bonus_decay_per_day: next.bonusDecayPerDay,
        recurrence_type: next.recurrenceType,
        recurrence_config: next.recurrenceConfig,
        overlap_policy: next.overlapPolicy,
        end_mode: next.endMode,
        end_date: next.endDate,
        max_occurrences: next.maxOccurrences,
        anchor_date: next.anchorDate,
        next_run_date: next.nextRunDate,
        template_attachments: next.templateAttachments,
        is_active: next.isActive,
      })
      .eq('id', ruleId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新週期排程規則失敗');
    return mapRecurringRule(data as DbRecurringRuleRow);
  }

  async toggleRecurringRuleActive(
    ruleId: string,
    isActive: boolean,
  ): Promise<{
    rule: RecurringRule;
    spawnedOrders: Order[];
    spawnedAttachments: OrderAttachment[];
  }> {
    const client = this.getClient();
    const { data, error } = await client
      .from('recurring_rules')
      .update({ is_active: isActive })
      .eq('id', ruleId)
      .select()
      .single();
    if (error) throw translatePgError(error, '切換週期規則狀態失敗');

    let savedRule = mapRecurringRule(data as DbRecurringRuleRow);
    if (!isActive) {
      return { rule: savedRule, spawnedOrders: [], spawnedAttachments: [] };
    }

    const sync = await this.runRecurringGenerationAndReconcile(new Date());
    savedRule = sync.recurringRules.find((r) => r.id === savedRule.id) ?? savedRule;
    const spawnedForRule = sync.orders.filter(
      (o) =>
        o.recurringRuleId === savedRule.id &&
        sync.createdOrders.some((c) => c.id === o.id),
    );
    return {
      rule: savedRule,
      spawnedOrders: spawnedForRule,
      spawnedAttachments: sync.createdAttachments,
    };
  }

  async deleteRecurringRule(ruleId: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client
      .from('recurring_rules')
      .delete()
      .eq('id', ruleId);
    if (error) throw translatePgError(error, '刪除週期規則失敗');
  }

  async triggerRecurringRuleNow(ruleId: string): Promise<{
    rule: RecurringRule;
    order: Order;
    attachments: OrderAttachment[];
  }> {
    const client = this.getClient();
    const now = new Date();
    const [ruleRes, codesRes] = await Promise.all([
      client.from('recurring_rules').select('*').eq('id', ruleId).single(),
      client.from('orders').select('order_code'),
    ]);
    if (ruleRes.error) throw translatePgError(ruleRes.error, '找不到指定週期規則');
    if (codesRes.error) throw translatePgError(codesRes.error, '讀取訂單編號失敗');

    const rule = mapRecurringRule(ruleRes.data as DbRecurringRuleRow);
    const pseudoOrders = (codesRes.data as Array<{ order_code: string }>).map(
      (row) => ({ orderCode: row.order_code }) as Order,
    );
    const nextNum = getNextOrderCodeNumber(pseudoOrders);
    const { order: draftOrder, attachments: draftAttachments } =
      instantiateRecurringOrder(rule, null, nextNum, now);

    const { data: orderData, error: orderErr } = await client
      .from('orders')
      .insert(this.toDbOrderInsert(draftOrder))
      .select()
      .single();
    if (orderErr) throw translatePgError(orderErr, '手動產生週期訂單失敗');

    const insertedOrder = mapOrder(orderData as DbOrderRow);
    const insertedAtts = await this.insertAttachmentsForOrder(
      insertedOrder.id,
      draftAttachments.map((a) => ({
        filePath: a.filePath,
        publicUrl: a.publicUrl,
        fileName: a.fileName,
      })),
    );

    const nextCount = rule.generatedCount + 1;
    const hitMax =
      rule.endMode === 'max_occurrences' &&
      rule.maxOccurrences !== null &&
      nextCount >= rule.maxOccurrences;

    const { data: ruleData, error: ruleErr } = await client
      .from('recurring_rules')
      .update({
        generated_count: nextCount,
        is_active: hitMax ? false : rule.isActive,
        next_run_date: hitMax ? null : rule.nextRunDate,
      })
      .eq('id', ruleId)
      .select()
      .single();
    if (ruleErr) throw translatePgError(ruleErr, '更新週期計數失敗');

    return {
      rule: mapRecurringRule(ruleData as DbRecurringRuleRow),
      order: insertedOrder,
      attachments: insertedAtts,
    };
  }

  async syncRecurringAndOverdue(): Promise<{
    orders: Order[];
    attachments: OrderAttachment[];
    recurringRules: RecurringRule[];
    createdOrderIds: string[];
    changedOrderIds: string[];
  }> {
    const client = this.getClient();
    const sync = await this.runRecurringGenerationAndReconcile(new Date());
    const { data: attRows, error: attErr } = await client
      .from('order_attachments')
      .select('*')
      .order('created_at', { ascending: true });
    if (attErr) throw translatePgError(attErr, '載入訂單附件失敗');

    return {
      orders: sync.orders,
      attachments: (attRows as DbOrderAttachmentRow[]).map(mapAttachment),
      recurringRules: sync.recurringRules,
      createdOrderIds: sync.createdOrders.map((o) => o.id),
      changedOrderIds: sync.changedOrderIds,
    };
  }

  async reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }> {
    const reconciled = await this.reconcileAndPersistAll(new Date());
    return {
      orders: reconciled.orders,
      changedIds: reconciled.changedIds,
    };
  }
}

// ---------- Auth Helpers ----------

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthStateChange(
  callback: (user: User | null) => void,
): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session?.user ?? null);
  });
  return () => data.subscription.unsubscribe();
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('signups not allowed')) {
    return '此終端機已鎖定公開註冊，僅開放既有帳號登入';
  }
  if (lower.includes('invalid login credentials')) {
    return 'Email 或密碼不正確，請重新確認';
  }
  if (lower.includes('password should be at least 6 characters')) {
    return '密碼至少需要 6 個字元';
  }
  if (lower.includes('email not confirmed')) {
    return '此信箱尚未完成驗證';
  }
  if (lower.includes('unable to validate email address')) {
    return 'Email 格式不正確，請檢查後重試';
  }
  return message;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  if (!supabase) throw new Error('尚未設定 Supabase');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(translateAuthError(error.message));
  if (!data.user) throw new Error('登入失敗，請稍後再試');
  return data.user;
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}

export async function updateUserProfileAvatars(patch: {
  porter_avatar_url?: string | null;
  admin_avatar_url?: string | null;
}): Promise<User | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.updateUser({ data: patch });
  if (error) throw new Error(error.message);
  return data.user ?? null;
}
