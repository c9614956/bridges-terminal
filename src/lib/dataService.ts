import type { Session, User } from '@supabase/supabase-js';
import type {
  CreateOrderInput,
  DataMode,
  LikesLedgerEntry,
  Order,
  OrderType,
  Persona,
  TerminalSnapshot,
  Unit,
  UpdateOrderInput,
} from '../types/domain';
import {
  acceptOrder as acceptOrderRule,
  completeOrder as completeOrderRule,
  createOrderRecord,
  failOrderManually,
  generateId,
  getNextOrderCodeNumber,
  reconcileOverdueOrders,
  releaseOrderNow as releaseOrderNowRule,
  returnOrderToAvailable,
  updateOrderRecord,
} from './orderEngine';
import { compressAvatarImage } from './imageUtils';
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
    description: string;
    avatarUrl?: string | null;
  }): Promise<Persona>;
  updatePersona(
    id: string,
    input: {
      unitId: string;
      name: string;
      description: string;
      avatarUrl?: string | null;
    },
  ): Promise<Persona>;
  deletePersona(id: string): Promise<void>;
  uploadPersonaAvatar(file: File): Promise<string>;
  deletePersonaAvatar(avatarUrl: string): Promise<void>;
  createOrderType(input: { name: string; color: string }): Promise<OrderType>;
  updateOrderType(id: string, input: { name: string; color: string }): Promise<OrderType>;
  deleteOrderType(id: string): Promise<void>;
  createOrder(input: CreateOrderInput): Promise<Order>;
  updateOrder(orderId: string, input: UpdateOrderInput): Promise<Order>;
  releaseOrderNow(orderId: string): Promise<Order>;
  acceptOrder(orderId: string): Promise<Order>;
  returnOrder(orderId: string): Promise<Order>;
  failOrder(orderId: string): Promise<Order>;
  completeOrder(orderId: string): Promise<{
    order: Order;
    ledgerEntry: LikesLedgerEntry;
    bonusSummary: string;
  }>;
  reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }>;
  resetDemoData?(): Promise<TerminalSnapshot>;
}

// ---------- Local Storage Repository ----------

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
          personas: parsed.personas,
          orderTypes: parsed.orderTypes,
          orders: parsed.orders,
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

  async createOrder(input: CreateOrderInput): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const nextNum = getNextOrderCodeNumber(snapshot.orders);
    const created = createOrderRecord(input, nextNum, new Date());
    writeLocalSnapshot({ ...snapshot, orders: [created, ...snapshot.orders] });
    return created;
  }

  async updateOrder(orderId: string, input: UpdateOrderInput): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = updateOrderRecord(target, input, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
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

  async failOrder(orderId: string): Promise<Order> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const updated = failOrderManually(target, new Date());
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? updated : o)),
    });
    return updated;
  }

  async completeOrder(
    orderId: string,
  ): Promise<{ order: Order; ledgerEntry: LikesLedgerEntry; bonusSummary: string }> {
    const snapshot = readLocalSnapshot();
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target) throw new Error('找不到指定訂單');
    const { order, ledgerEntry, bonusSummary } = completeOrderRule(target, new Date());
    const fullEntry: LikesLedgerEntry = {
      id: generateId(),
      ...ledgerEntry,
    };
    writeLocalSnapshot({
      ...snapshot,
      orders: snapshot.orders.map((o) => (o.id === orderId ? order : o)),
      ledger: [fullEntry, ...snapshot.ledger],
    });
    return { order, ledgerEntry: fullEntry, bonusSummary };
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
    const [unitsRes, personasRes, typesRes, ordersRes, ledgerRes] = await Promise.all([
      client.from('units').select('*').order('created_at', { ascending: true }),
      client.from('personas').select('*').order('created_at', { ascending: true }),
      client.from('order_types').select('*').order('created_at', { ascending: true }),
      client.from('orders').select('*').order('created_at', { ascending: false }),
      client.from('likes_ledger').select('*').order('awarded_at', { ascending: false }),
    ]);

    if (unitsRes.error) throw translatePgError(unitsRes.error, '載入單位失敗');
    if (personasRes.error) throw translatePgError(personasRes.error, '載入分身失敗');
    if (typesRes.error) throw translatePgError(typesRes.error, '載入訂單類型失敗');
    if (ordersRes.error) throw translatePgError(ordersRes.error, '載入訂單失敗');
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
              accepted_at: o.acceptedAt,
              ended_at: o.endedAt,
            })
            .eq('id', o.id),
        ),
      );
    }

    return {
      units: (unitsRes.data as DbUnitRow[]).map(mapUnit),
      personas: (personasRes.data as DbPersonaRow[]).map(mapPersona),
      orderTypes: (typesRes.data as DbOrderTypeRow[]).map(mapOrderType),
      orders: reconciled.orders,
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
      description: string;
      avatar_url?: string | null;
    } = {
      unit_id: input.unitId,
      name: clean,
      description: input.description.trim(),
    };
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

  async createOrder(input: CreateOrderInput): Promise<Order> {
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
      .insert({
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
        cloned_from_order_id: draft.clonedFromOrderId,
      })
      .select()
      .single();
    if (error) throw translatePgError(error, '開立訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async updateOrder(orderId: string, input: UpdateOrderInput): Promise<Order> {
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
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '更新訂單失敗');
    return mapOrder(data as DbOrderRow);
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
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '承接訂單失敗');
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
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '退回訂單失敗');
    return mapOrder(data as DbOrderRow);
  }

  async failOrder(orderId: string): Promise<Order> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const next = failOrderManually(current, new Date());
    const { data, error } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
      })
      .eq('id', orderId)
      .select()
      .single();
    if (error) throw translatePgError(error, '宣告失敗操作失敗');
    return mapOrder(data as DbOrderRow);
  }

  async completeOrder(
    orderId: string,
  ): Promise<{ order: Order; ledgerEntry: LikesLedgerEntry; bonusSummary: string }> {
    const client = this.getClient();
    const current = await this.fetchOrderById(orderId);
    const { order: next, ledgerEntry, bonusSummary } = completeOrderRule(current, new Date());

    const { data: orderData, error: orderErr } = await client
      .from('orders')
      .update({
        status: next.status,
        ended_at: next.endedAt,
        awarded_base_likes: next.awardedBaseLikes,
        awarded_bonus_likes: next.awardedBonusLikes,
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

    return {
      order: mapOrder(orderData as DbOrderRow),
      ledgerEntry: mapLedger(ledgerData as DbLedgerRow),
      bonusSummary,
    };
  }

  async reconcileAllOverdue(): Promise<{ orders: Order[]; changedIds: string[] }> {
    const client = this.getClient();
    const { data, error } = await client
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw translatePgError(error, '檢查逾期訂單失敗');

    const orders = (data as DbOrderRow[]).map(mapOrder);
    const reconciled = reconcileOverdueOrders(orders, new Date());
    if (reconciled.changedOrders.length > 0) {
      await Promise.all(
        reconciled.changedOrders.map((o) =>
          client
            .from('orders')
            .update({
              status: o.status,
              accepted_at: o.acceptedAt,
              ended_at: o.endedAt,
            })
            .eq('id', o.id),
        ),
      );
    }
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
  if (lower.includes('invalid login credentials')) {
    return 'Email 或密碼不正確，請重新確認';
  }
  if (lower.includes('user already registered')) {
    return '此 Email 已註冊過，請切換到「帳號登入」';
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

export async function signUpWithEmail(
  email: string,
  password: string,
): Promise<{ user: User | null; needsEmailConfirm: boolean }> {
  if (!supabase) throw new Error('尚未設定 Supabase');
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw new Error(translateAuthError(error.message));
  return {
    user: data.user,
    needsEmailConfirm: !data.session,
  };
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(error.message);
}
