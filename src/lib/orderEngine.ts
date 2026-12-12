import type {
  CreateOrderInput,
  LikesLedgerEntry,
  Order,
  Persona,
  PersonaStats,
  SortDirection,
  SortField,
} from '../types/domain';
import { DIFFICULTY_LIKES } from './constants';
import { buildTaiwanDeadlineIso } from './taiwanTime';

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function getBaseLikesForDifficulty(difficulty: number): number {
  const likes = DIFFICULTY_LIKES[difficulty];
  if (likes === undefined) {
    throw new Error(`Invalid difficulty level: ${difficulty}. Must be 1–10.`);
  }
  return likes;
}

export function formatOrderCode(num: number): string {
  return `ORD-${String(num).padStart(3, '0')}`;
}

export function getNextOrderCodeNumber(orders: Order[]): number {
  let maxNum = 0;
  for (const order of orders) {
    const match = /^ORD-(\d+)$/.exec(order.orderCode);
    if (match) {
      const parsed = Number(match[1]);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return maxNum + 1;
}

export function createOrderRecord(
  input: CreateOrderInput,
  nextOrderCodeNumber: number,
  now: Date = new Date(),
  id: string = generateId(),
): Order {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) {
    throw new Error('訂單標題不可為空');
  }
  if (!input.personaId) {
    throw new Error('必須選擇委託分身');
  }
  if (!input.orderTypeId) {
    throw new Error('必須選擇訂單類型');
  }

  const baseLikes = getBaseLikesForDifficulty(input.difficulty);
  const nowIso = now.toISOString();

  let deadlineAt: string | null = null;
  let autoAccept = false;
  let status: Order['status'] = 'available';
  let acceptedAt: string | null = null;

  if (input.isTimed) {
    if (!input.deadlineDate) {
      throw new Error('限時訂單必須設定截止日期');
    }
    deadlineAt = buildTaiwanDeadlineIso(input.deadlineDate, input.deadlineTime);
    autoAccept = Boolean(input.autoAccept);
    if (autoAccept) {
      status = 'accepted';
      acceptedAt = nowIso;
    }
  }

  return {
    id,
    orderCode: formatOrderCode(nextOrderCodeNumber),
    personaId: input.personaId,
    orderTypeId: input.orderTypeId,
    title: trimmedTitle,
    description: input.description.trim(),
    difficulty: input.difficulty,
    baseLikes,
    status,
    isTimed: input.isTimed,
    autoAccept,
    createdAt: nowIso,
    releaseAt: null,
    deadlineAt,
    acceptedAt,
    endedAt: null,
    bonusMode: 'none',
    bonusPerDay: 0,
    bonusInitial: 0,
    bonusDecayPerDay: 0,
    awardedBaseLikes: 0,
    awardedBonusLikes: 0,
    seriesId: null,
    seriesPosition: null,
    releaseNextOnFailOrExpire: false,
    recurringRuleId: null,
    clonedFromOrderId: input.clonedFromOrderId ?? null,
    currentVersion: 1,
  };
}

/**
 * Transitions timed orders past their deadline:
 * - available -> expired (endedAt = deadlineAt)
 * - accepted -> failed (endedAt = deadlineAt)
 * Never auto-accepts a manually returned order.
 */
export function reconcileOverdueOrders(
  orders: Order[],
  now: Date = new Date(),
): { orders: Order[]; changedOrders: Order[]; changedIds: string[] } {
  const nowMs = now.getTime();
  const changedOrders: Order[] = [];
  const changedIds: string[] = [];

  const updated = orders.map((order) => {
    if (!order.isTimed || !order.deadlineAt) {
      return order;
    }
    if (order.status !== 'available' && order.status !== 'accepted') {
      return order;
    }
    const deadlineMs = new Date(order.deadlineAt).getTime();
    if (nowMs <= deadlineMs) {
      return order;
    }

    const nextStatus = order.status === 'available' ? 'expired' : 'failed';
    const nextOrder: Order = {
      ...order,
      status: nextStatus,
      endedAt: order.deadlineAt,
    };
    changedOrders.push(nextOrder);
    changedIds.push(order.id);
    return nextOrder;
  });

  return {
    orders: updated,
    changedOrders,
    changedIds,
  };
}

export function acceptOrder(order: Order, now: Date = new Date()): Order {
  if (order.status !== 'available') {
    throw new Error('只有待承接狀態的訂單可以承接');
  }
  if (order.isTimed && order.deadlineAt) {
    const deadlineMs = new Date(order.deadlineAt).getTime();
    if (now.getTime() > deadlineMs) {
      return {
        ...order,
        status: 'expired',
        endedAt: order.deadlineAt,
      };
    }
  }
  return {
    ...order,
    status: 'accepted',
    acceptedAt: now.toISOString(),
  };
}

export function returnOrderToAvailable(order: Order): Order {
  if (order.status !== 'accepted') {
    throw new Error('只有已承接的訂單可以退回待承接清單');
  }
  return {
    ...order,
    status: 'available',
    acceptedAt: null,
  };
}

export function failOrderManually(order: Order, now: Date = new Date()): Order {
  if (order.status !== 'accepted') {
    throw new Error('只有已承接的訂單可以手動宣告失敗');
  }
  return {
    ...order,
    status: 'failed',
    endedAt: now.toISOString(),
  };
}

export function completeOrder(
  order: Order,
  now: Date = new Date(),
): { order: Order; ledgerEntry: Omit<LikesLedgerEntry, 'id'> } {
  if (order.status !== 'accepted') {
    throw new Error('只有已承接的訂單可以交付結案');
  }
  const nowIso = now.toISOString();
  const awardedBaseLikes = order.baseLikes;
  const awardedBonusLikes = 0;

  const updatedOrder: Order = {
    ...order,
    status: 'completed',
    endedAt: nowIso,
    awardedBaseLikes,
    awardedBonusLikes,
  };

  return {
    order: updatedOrder,
    ledgerEntry: {
      orderId: order.id,
      personaId: order.personaId,
      baseLikes: awardedBaseLikes,
      bonusLikes: awardedBonusLikes,
      totalLikes: awardedBaseLikes + awardedBonusLikes,
      awardedAt: nowIso,
    },
  };
}

/**
 * Builds a pre-filled draft input from a failed or expired order.
 * Intentionally clears deadlineDate and deadlineTime so the persona adjusts dates before publishing.
 */
export function buildCloneDraft(order: Order): CreateOrderInput {
  return {
    personaId: order.personaId,
    orderTypeId: order.orderTypeId,
    title: order.title,
    description: order.description,
    difficulty: order.difficulty,
    isTimed: order.isTimed,
    autoAccept: order.autoAccept,
    deadlineDate: '',
    deadlineTime: '',
    clonedFromOrderId: order.id,
  };
}

export function sortOrders(
  orders: Order[],
  sortBy: SortField,
  direction: SortDirection,
): Order[] {
  const mul = direction === 'asc' ? 1 : -1;

  return [...orders].sort((a, b) => {
    const aCreated = new Date(a.createdAt).getTime();
    const bCreated = new Date(b.createdAt).getTime();

    if (sortBy === 'createdAt') {
      return mul * (aCreated - bCreated);
    }

    if (sortBy === 'difficulty') {
      if (a.difficulty !== b.difficulty) {
        return mul * (a.difficulty - b.difficulty);
      }
      return mul * (aCreated - bCreated);
    }

    // sortBy === 'endTime'
    const aEndRaw = a.endedAt ?? a.deadlineAt;
    const bEndRaw = b.endedAt ?? b.deadlineAt;

    if (aEndRaw === null && bEndRaw === null) {
      return mul * (aCreated - bCreated);
    }
    if (aEndRaw === null) {
      return 1;
    }
    if (bEndRaw === null) {
      return -1;
    }

    const aEnd = new Date(aEndRaw).getTime();
    const bEnd = new Date(bEndRaw).getTime();
    if (aEnd !== bEnd) {
      return mul * (aEnd - bEnd);
    }
    return mul * (aCreated - bCreated);
  });
}

export function computePersonaStats(
  personas: Persona[],
  orders: Order[],
  ledger: LikesLedgerEntry[],
): Record<string, PersonaStats> {
  const statsMap: Record<string, PersonaStats> = {};

  for (const persona of personas) {
    statsMap[persona.id] = {
      personaId: persona.id,
      counts: {
        available: 0,
        accepted: 0,
        completed: 0,
        failed: 0,
        expired: 0,
      },
      totalOrders: 0,
      baseLikesGiven: 0,
      bonusLikesGiven: 0,
      totalLikesGiven: 0,
    };
  }

  for (const order of orders) {
    const stat = statsMap[order.personaId];
    if (!stat) {
      continue;
    }
    if (order.status !== 'scheduled') {
      stat.counts[order.status] += 1;
    }
    stat.totalOrders += 1;
  }

  for (const entry of ledger) {
    const stat = statsMap[entry.personaId];
    if (!stat) {
      continue;
    }
    stat.baseLikesGiven += entry.baseLikes;
    stat.bonusLikesGiven += entry.bonusLikes;
    stat.totalLikesGiven += entry.totalLikes;
  }

  return statsMap;
}
