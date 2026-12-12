import type { Session, User } from '@supabase/supabase-js';
import type {
  AttachmentInput,
  CreateOrderInput,
  CreateSeriesInput,
  CreateSeriesStepInput,
  DataMode,
  LikesLedgerEntry,
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  TerminalSnapshot,
  Unit,
  UpdateOrderInput,
} from '../types/domain';
import {
  acceptOrder as acceptOrderRule,
  completeOrder as completeOrderRule,
  createAppendedSeriesOrder,
  createOrderRecord,
  createSeriesRecords,
  failOrderManually,
  generateId,
  getNextOrderCodeNumber,
  markOrderAcceptedRead,
  reconcileOverdueOrders,
  releaseOrderNow as releaseOrderNowRule,
  reopenCompletedOrder,
  returnOrderToAvailable,
  updateOrderRecord,
} from './orderEngine';
import { compressAttachmentImage, compressAvatarImage } from './imageUtils';
import { createSeedSnapshot } from './seedData';
import { supabase } from './supabaseClient';

const LOCAL_STORAGE_KEY = 'bridges_terminal_v1';

export interface TerminalDataService {
  readonly mode: DataMode;
  loadSnapshot(): Promise<TerminalSnapshot>;
  createUnit(name: string): Promise<Unit>;
  renameUnit(id: string, name: string): Promise<Unit>;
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
  markAcceptedOrderRead(orderId: string): Promise<Order>;
  returnOrder(orderId: string): Promise<Order>;
  failOrder(orderId: string): Promise<{ order: Order; unlockedOrders: Order[] }>;
  completeOrder(orderId: string): Promise<{
    order: Order;
    ledgerEntry: LikesLedgerEntry;
    bonusSummary: string;
    unlockedOrders: Order[];
  }>;
  reopenOrder(orderId: string): Promise<Order>;
  createSeries(input: CreateSeriesInput): Promise<{
    series: OrderSeries;
    orders: Order[];
    attachments: OrderAttachment[];
  }>;
  updateSeries(
    seriesId: string,
    input: { title: string; description: string },
  ): Promise<OrderSeries>;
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
  reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }>;
  resetDemoData?(): Promise<TerminalSnapshot>;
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
          series: Array.isArray(parsed.series) ? parsed.series : [],
          orders: parsed.orders.map((o) => ({
            ...o,
            acceptedUnread: Boolean(o.acceptedUnread),
          })),
          attachments: Array.isArray(parsed.attachments) ? parsed.attachments : [],
          ledger: parsed.ledger,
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
    const reconciled = reconcileOverdueOrders(snapshot.orders);
    if (reconciled.changedIds.length > 0) {
      const nextSnapshot = { ...snapshot, orders: reconciled.orders };
      writeLocalSnapshot(nextSnapshot);
      return nextSnapshot;
    }
    return snapshot;
  }

  async createUnit(name: string): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.units.some((u) => u.name === clean)) {
      throw new Error('此單位名稱已存在');
    }
    const unit: Unit = {
      id: generateId(),
      name: clean,
      createdAt: new Date().toISOString(),
    };
    writeLocalSnapshot({ ...snapshot, units: [...snapshot.units, unit] });
    return unit;
  }

  async renameUnit(id: string, name: string): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const snapshot = readLocalSnapshot();
    if (snapshot.units.some((u) => u.id !== id && u.name === clean)) {
      throw new Error('此單位名稱已存在');
    }
    let updated: Unit | null = null;
    const units = snapshot.units.map((u) => {
      if (u.id === id) {
        updated = { ...u, name: clean };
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

  async markAcceptedOrderRead(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = markOrderAcceptedRead(target);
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
    unlockedOrders: Order[];
  }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const now = new Date();
    const { order, ledgerEntry, bonusSummary } = completeOrderRule(target, now);
    const fullEntry: LikesLedgerEntry = {
      id: generateId(),
      ...ledgerEntry,
    };
    const nextOrders = snapshot.orders.map((o) => (o.id === orderId ? order : o));
    const reconciled = reconcileOverdueOrders(nextOrders, now);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);
    const finalOrder = reconciled.orders.find((o) => o.id === orderId) ?? order;

    writeLocalSnapshot({
      ...snapshot,
      orders: reconciled.orders,
      ledger: [fullEntry, ...snapshot.ledger],
    });
    return {
      order: finalOrder,
      ledgerEntry: fullEntry,
      bonusSummary,
      unlockedOrders,
    };
  }

  async reopenOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = reopenCompletedOrder(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
      ledger: snapshot.ledger.filter((entry) => entry.orderId !== orderId),
    });
    return updated;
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
    input: { title: string; description: string },
  ): Promise<OrderSeries> {
    const clean = input.title.trim();
    if (!clean) throw new Error('系列名稱不可為空');
    const snapshot = readLocalSnapshot();
    let updated: OrderSeries | null = null;
    const nextSeries = snapshot.series.map((s) => {
      if (s.id === seriesId) {
        updated = { ...s, title: clean, description: input.description.trim() };
        return updated;
      }
      return s;
    });
    if (!updated) throw new Error('找不到指定系列訂單');
    writeLocalSnapshot({ ...snapshot, series: nextSeries });
    return updated;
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
    const positionMap = new Map(orderedOrderIds.map((id, idx) => [id, idx + 1]));
    const updatedOrders = snapshot.orders.map((o) => {
      if (o.seriesId !== seriesId) return o;
      const nextPos = positionMap.get(o.id);
      return nextPos !== undefined ? { ...o, seriesPosition: nextPos } : o;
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
  series_id: string | null;
  series_position: number | null;
  release_next_on_fail_or_expire: boolean;
  recurring_rule_id: string | null;
  cloned_from_order_id: string | null;
  current_version: number;
  accepted_unread?: boolean;
}

interface DbLedgerRow {
  id: string;
  owner_id: string;
  order_id: string;
  persona_id: string;
  base_likes: number;
  bonus_likes: number;
  total_likes: number;
  awarded_at: string;
}

function mapUnit(row: DbUnitRow): Unit {
  return {
    id: row.id,
    name: row.name,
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
    seriesId: row.series_id,
    seriesPosition: row.series_position,
    releaseNextOnFailOrExpire: row.release_next_on_fail_or_expire,
    recurringRuleId: row.recurring_rule_id,
    clonedFromOrderId: row.cloned_from_order_id,
    currentVersion: row.current_version,
    acceptedUnread: Boolean(row.accepted_unread),
  };
}

function mapLedger(row: DbLedgerRow): LikesLedgerEntry {
  return {
    id: row.id,
    orderId: row.order_id,
    personaId: row.persona_id,
    baseLikes: row.base_likes,
    bonusLikes: row.bonus_likes,
    totalLikes: row.total_likes,
    awardedAt: row.awarded_at,
  };
}

function translatePgError(err: { code?: string; message: string }, fallback: string): Error {
  if (err.code === '23505') {
    return new Error('名稱重複，請使用其他名稱');
  }
  if (err.code === '23503') {
    return new Error('此項目仍有關聯資料（如分身或訂單），無法直接刪除');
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
      ordersRes,
      attachmentsRes,
      ledgerRes,
    ] = await Promise.all([
      client.from('units').select('*').order('created_at', { ascending: true }),
      client.from('personas').select('*').order('created_at', { ascending: true }),
      client.from('order_types').select('*').order('created_at', { ascending: true }),
      client.from('order_series').select('*').order('created_at', { ascending: false }),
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
    if (ordersRes.error) throw translatePgError(ordersRes.error, '載入訂單失敗');
    if (attachmentsRes.error) {
      throw translatePgError(attachmentsRes.error, '載入訂單附件失敗');
    }
    if (ledgerRes.error) throw translatePgError(ledgerRes.error, '載入讚數帳本失敗');

    const orders = (ordersRes.data as DbOrderRow[]).map(mapOrder);
    const reconciled = reconcileOverdueOrders(orders, new Date());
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
              accepted_unread: o.acceptedUnread,
            })
            .eq('id', o.id),
        ),
      );
    }

    return {
      units: (unitsRes.data as DbUnitRow[]).map(mapUnit),
      personas: (personasRes.data as DbPersonaRow[]).map(mapPersona),
      orderTypes: (typesRes.data as DbOrderTypeRow[]).map(mapOrderType),
      series: (seriesRes.data as DbOrderSeriesRow[]).map(mapSeries),
      orders: reconciled.orders,
      attachments: (attachmentsRes.data as DbOrderAttachmentRow[]).map(mapAttachment),
      ledger: (ledgerRes.data as DbLedgerRow[]).map(mapLedger),
    };
  }

  async createUnit(name: string): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('units')
      .insert({ owner_id: this.ownerId, name: clean })
      .select()
      .single();
    if (error) throw translatePgError(error, '建立單位失敗');
    return mapUnit(data as DbUnitRow);
  }

  async renameUnit(id: string, name: string): Promise<Unit> {
    const clean = name.trim();
    if (!clean) throw new Error('單位名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('units')
      .update({ name: clean })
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
      series_id: draft.seriesId,
      series_position: draft.seriesPosition,
      release_next_on_fail_or_expire: draft.releaseNextOnFailOrExpire,
      cloned_from_order_id: draft.clonedFromOrderId,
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
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '承接訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async markAcceptedOrderRead(orderId: string): Promise<Order> {
    const client = this.getClient();
    const { data, error } = await client
      .from('orders')
      .update({ accepted_unread: false })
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
    unlockedOrders: Order[];
  }> {
    const client = this.getClient();
    const now = new Date();
    const current = await this.fetchOrderById(orderId);
    const { order: next, ledgerEntry, bonusSummary } = completeOrderRule(current, now);

    const { data: orderData, error: orderErr } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
        awarded_base_likes: next.awardedBaseLikes,
        awarded_bonus_likes: next.awardedBonusLikes,
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (orderErr) throw translatePgError(orderErr, '結案訂單失敗');

    const { data: ledgerData, error: ledgerErr } = await client
      .from('likes_ledger')
      .insert({
        owner_id: this.ownerId,
        order_id: ledgerEntry.orderId,
        persona_id: ledgerEntry.personaId,
        base_likes: ledgerEntry.baseLikes,
        bonus_likes: ledgerEntry.bonusLikes,
        awarded_at: ledgerEntry.awardedAt,
      })
      .select()
      .single();
    if (ledgerErr) throw translatePgError(ledgerErr, '寫入讚數帳本失敗');

    const reconciled = await this.reconcileAndPersistAll(now);
    const finalOrder =
      reconciled.orders.find((o) => o.id === orderId) ??
      mapOrder(orderData as DbOrderRow);
    const unlockedOrders = reconciled.changedOrders.filter((o) => o.id !== orderId);

    return {
      order: finalOrder,
      ledgerEntry: mapLedger(ledgerData as DbLedgerRow),
      bonusSummary,
      unlockedOrders,
    };
  }

  async reopenOrder(orderId: string): Promise<Order> {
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
        accepted_unread: next.acceptedUnread,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '退回已結案訂單失敗');
    return mapOrder(data as DbOrderRow);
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
    input: { title: string; description: string },
  ): Promise<OrderSeries> {
    const clean = input.title.trim();
    if (!clean) throw new Error('系列名稱不可為空');
    const client = this.getClient();
    const { data, error } = await client
      .from('order_series')
      .update({
        title: clean,
        description: input.description.trim(),
      })
      .eq('id', seriesId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新系列資訊失敗');
    return mapSeries(data as DbOrderSeriesRow);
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
    await Promise.all(
      orderedOrderIds.map((id, idx) =>
        client
          .from('orders')
          .update({ series_position: idx + 1 })
          .eq('id', id)
          .eq('series_id', seriesId),
      ),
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
