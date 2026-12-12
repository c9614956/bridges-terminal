import type {
  BonusEvaluation,
  BonusMode,
  CreateOrderInput,
  CreateSeriesInput,
  CreateSeriesStepInput,
  LikesLedgerEntry,
  Order,
  OrderAttachment,
  OrderSeries,
  Persona,
  PersonaStats,
  SeriesSummary,
  SortDirection,
  SortField,
  UpdateOrderInput,
} from '../types/domain';
import { DIFFICULTY_LIKES } from './constants';
import {
  buildTaiwanDeadlineIso,
  buildTaiwanStartOfDayIso,
  getTaiwanCalendarDayDiff,
} from './taiwanTime';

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

function clampNonNegativeInt(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.floor(value));
}

function normalizeBonusSettings(
  input: Pick<
    CreateOrderInput,
    'bonusMode' | 'bonusPerDay' | 'bonusInitial' | 'bonusDecayPerDay'
  >,
  isTimed: boolean,
): {
  bonusMode: BonusMode;
  bonusPerDay: number;
  bonusInitial: number;
  bonusDecayPerDay: number;
} {
  let mode: BonusMode = input.bonusMode ?? 'none';
  if (mode === 'early_per_day' && !isTimed) {
    mode = 'none';
  }
  if (mode === 'early_per_day') {
    const perDay = clampNonNegativeInt(input.bonusPerDay);
    if (perDay <= 0) {
      return {
        bonusMode: 'none',
        bonusPerDay: 0,
        bonusInitial: 0,
        bonusDecayPerDay: 0,
      };
    }
    return {
      bonusMode: 'early_per_day',
      bonusPerDay: perDay,
      bonusInitial: 0,
      bonusDecayPerDay: 0,
    };
  }
  if (mode === 'decay_from_release') {
    const initial = clampNonNegativeInt(input.bonusInitial);
    const decay = clampNonNegativeInt(input.bonusDecayPerDay);
    if (initial <= 0) {
      return {
        bonusMode: 'none',
        bonusPerDay: 0,
        bonusInitial: 0,
        bonusDecayPerDay: 0,
      };
    }
    return {
      bonusMode: 'decay_from_release',
      bonusPerDay: 0,
      bonusInitial: initial,
      bonusDecayPerDay: decay,
    };
  }
  return {
    bonusMode: 'none',
    bonusPerDay: 0,
    bonusInitial: 0,
    bonusDecayPerDay: 0,
  };
}

/**
 * Calculates extra bonus Likes anchored to Taiwan calendar dates (Asia/Taipei).
 * Guarantees bonusLikes >= 0 and never reduces base Likes.
 */
export function evaluateBonusLikes(
  order: Pick<
    Order,
    | 'bonusMode'
    | 'bonusPerDay'
    | 'bonusInitial'
    | 'bonusDecayPerDay'
    | 'deadlineAt'
    | 'releaseAt'
    | 'createdAt'
    | 'isTimed'
  >,
  atIso: string = new Date().toISOString(),
): BonusEvaluation {
  if (order.bonusMode === 'early_per_day') {
    if (!order.isTimed || !order.deadlineAt || order.bonusPerDay <= 0) {
      return { bonusLikes: 0, summary: '' };
    }
    const perDay = clampNonNegativeInt(order.bonusPerDay);
    const earlyDays = Math.max(0, getTaiwanCalendarDayDiff(atIso, order.deadlineAt));
    const bonusLikes = earlyDays * perDay;
    return {
      bonusLikes,
      summary:
        earlyDays > 0
          ? `提早 ${earlyDays} 天完成（+${perDay}/天）`
          : '截止當日完成（提早獎勵 +0）',
    };
  }

  if (order.bonusMode === 'decay_from_release') {
    const initial = clampNonNegativeInt(order.bonusInitial);
    if (initial <= 0) {
      return { bonusLikes: 0, summary: '' };
    }
    const decay = clampNonNegativeInt(order.bonusDecayPerDay);
    const anchorIso = order.releaseAt ?? order.createdAt;
    const daysElapsed = Math.max(0, getTaiwanCalendarDayDiff(anchorIso, atIso));
    const bonusLikes = Math.max(0, initial - daysElapsed * decay);
    return {
      bonusLikes,
      summary: `釋出第 ${daysElapsed + 1} 天完成（首日 ${initial}，每日 -${decay}）`,
    };
  }

  return { bonusLikes: 0, summary: '' };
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

  const releaseDateTrimmed = (input.releaseDate ?? '').trim();
  const releaseAt = releaseDateTrimmed
    ? buildTaiwanStartOfDayIso(releaseDateTrimmed)
    : null;

  let deadlineAt: string | null = null;
  let autoAccept = false;
  if (input.isTimed) {
    if (!input.deadlineDate) {
      throw new Error('限時訂單必須設定截止日期');
    }
    deadlineAt = buildTaiwanDeadlineIso(input.deadlineDate, input.deadlineTime);
    autoAccept = Boolean(input.autoAccept);
  }

  if (
    releaseAt &&
    deadlineAt &&
    new Date(deadlineAt).getTime() <= new Date(releaseAt).getTime()
  ) {
    throw new Error('截止時間必須晚於釋出日期');
  }

  let status: Order['status'] = 'available';
  let acceptedAt: string | null = null;
  if (releaseAt && now.getTime() < new Date(releaseAt).getTime()) {
    status = 'scheduled';
  } else if (input.isTimed && autoAccept) {
    status = 'accepted';
    acceptedAt = nowIso;
  }

  const bonus = normalizeBonusSettings(input, input.isTimed);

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
    releaseAt,
    deadlineAt,
    acceptedAt,
    endedAt: null,
    bonusMode: bonus.bonusMode,
    bonusPerDay: bonus.bonusPerDay,
    bonusInitial: bonus.bonusInitial,
    bonusDecayPerDay: bonus.bonusDecayPerDay,
    awardedBaseLikes: 0,
    awardedBonusLikes: 0,
    seriesId: null,
    seriesPosition: null,
    releaseNextOnFailOrExpire: Boolean(input.releaseNextOnFailOrExpire),
    recurringRuleId: null,
    clonedFromOrderId: input.clonedFromOrderId ?? null,
    currentVersion: 1,
    acceptedUnread: status === 'accepted',
  };
}

export function updateOrderRecord(
  existing: Order,
  input: UpdateOrderInput,
  now: Date = new Date(),
): Order {
  if (
    existing.status === 'completed' ||
    existing.status === 'failed' ||
    existing.status === 'expired'
  ) {
    throw new Error('已結案、失敗或過期的訂單無法直接編輯');
  }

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
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  const releaseDateTrimmed = (input.releaseDate ?? '').trim();
  const releaseAt = releaseDateTrimmed
    ? buildTaiwanStartOfDayIso(releaseDateTrimmed)
    : null;

  let deadlineAt: string | null = null;
  let autoAccept = false;
  if (input.isTimed) {
    if (!input.deadlineDate) {
      throw new Error('限時訂單必須設定截止日期');
    }
    deadlineAt = buildTaiwanDeadlineIso(input.deadlineDate, input.deadlineTime);
    autoAccept = Boolean(input.autoAccept);
  }

  if (
    releaseAt &&
    deadlineAt &&
    new Date(deadlineAt).getTime() <= new Date(releaseAt).getTime()
  ) {
    throw new Error('截止時間必須晚於釋出日期');
  }

  let nextStatus = existing.status;
  let nextAcceptedAt = existing.acceptedAt;
  let nextAcceptedUnread = existing.acceptedUnread;

  if (existing.seriesId !== null && existing.status === 'scheduled') {
    nextStatus = 'scheduled';
    nextAcceptedAt = null;
    nextAcceptedUnread = false;
  } else if (releaseAt && nowMs < new Date(releaseAt).getTime()) {
    nextStatus = 'scheduled';
    nextAcceptedAt = null;
    nextAcceptedUnread = false;
  } else if (existing.status === 'scheduled') {
    if (input.isTimed && autoAccept) {
      nextStatus = 'accepted';
      nextAcceptedAt = nowIso;
      nextAcceptedUnread = true;
    } else {
      nextStatus = 'available';
      nextAcceptedAt = null;
      nextAcceptedUnread = false;
    }
  } else if (existing.status === 'available' && input.isTimed && autoAccept) {
    nextStatus = 'accepted';
    nextAcceptedAt = nowIso;
    nextAcceptedUnread = true;
  } else if (nextStatus === 'accepted') {
    nextAcceptedAt = existing.acceptedAt ?? nowIso;
  }

  const bonus = normalizeBonusSettings(input, input.isTimed);

  return {
    ...existing,
    personaId: input.personaId,
    orderTypeId: input.orderTypeId,
    title: trimmedTitle,
    description: input.description.trim(),
    difficulty: input.difficulty,
    baseLikes,
    status: nextStatus,
    isTimed: input.isTimed,
    autoAccept,
    releaseAt,
    deadlineAt,
    acceptedAt: nextAcceptedAt,
    bonusMode: bonus.bonusMode,
    bonusPerDay: bonus.bonusPerDay,
    bonusInitial: bonus.bonusInitial,
    bonusDecayPerDay: bonus.bonusDecayPerDay,
    releaseNextOnFailOrExpire:
      input.releaseNextOnFailOrExpire ?? existing.releaseNextOnFailOrExpire,
    acceptedUnread: nextAcceptedUnread,
  };
}

export function releaseOrderNow(
  existing: Order,
  now: Date = new Date(),
): Order {
  if (existing.status !== 'scheduled') {
    throw new Error('只有尚未釋出的未來訂單可以立即釋出');
  }
  const nowIso = now.toISOString();
  if (existing.isTimed && existing.autoAccept) {
    return {
      ...existing,
      status: 'accepted',
      releaseAt: nowIso,
      acceptedAt: nowIso,
      acceptedUnread: true,
    };
  }
  return {
    ...existing,
    status: 'available',
    releaseAt: nowIso,
    acceptedAt: null,
    acceptedUnread: false,
  };
}

export function reopenCompletedOrder(
  order: Order,
  now: Date = new Date(),
): Order {
  if (order.status !== 'completed') {
    throw new Error('只有已結案的訂單可以退回已承接');
  }
  if (
    order.isTimed &&
    order.deadlineAt &&
    now.getTime() > new Date(order.deadlineAt).getTime()
  ) {
    throw new Error('此限時訂單已超過截止時間，無法退回進行中；如需重做請另開新單');
  }
  return {
    ...order,
    status: 'accepted',
    acceptedAt: order.acceptedAt ?? now.toISOString(),
    endedAt: null,
    awardedBaseLikes: 0,
    awardedBonusLikes: 0,
    acceptedUnread: true,
  };
}

export function isSeriesPredecessorSatisfied(
  sortedSeriesOrders: Order[],
  index: number,
): boolean {
  if (index <= 0) {
    return true;
  }
  const prev = sortedSeriesOrders[index - 1];
  if (!prev) {
    return true;
  }
  if (prev.status === 'completed') {
    return true;
  }
  if (
    (prev.status === 'failed' || prev.status === 'expired') &&
    prev.releaseNextOnFailOrExpire
  ) {
    return true;
  }
  return false;
}

export function createSeriesRecords(
  input: CreateSeriesInput,
  nextOrderCodeNumber: number,
  now: Date = new Date(),
): { series: OrderSeries; orders: Order[] } {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) {
    throw new Error('系列名稱不可為空');
  }
  if (!input.personaId) {
    throw new Error('必須選擇委託分身');
  }
  if (input.steps.length === 0) {
    throw new Error('系列訂單至少需要 1 個步驟');
  }

  const series: OrderSeries = {
    id: generateId(),
    personaId: input.personaId,
    title: trimmedTitle,
    description: input.description.trim(),
    createdAt: now.toISOString(),
  };

  const orders: Order[] = input.steps.map((step, idx) => {
    const base = createOrderRecord(
      {
        personaId: input.personaId,
        orderTypeId: step.orderTypeId,
        title: step.title,
        description: step.description,
        difficulty: step.difficulty,
        isTimed: step.isTimed,
        autoAccept: step.autoAccept,
        releaseDate: step.releaseDate,
        deadlineDate: step.deadlineDate,
        deadlineTime: step.deadlineTime,
        bonusMode: step.bonusMode,
        bonusPerDay: step.bonusPerDay,
        bonusInitial: step.bonusInitial,
        bonusDecayPerDay: step.bonusDecayPerDay,
        releaseNextOnFailOrExpire: step.releaseNextOnFailOrExpire,
      },
      nextOrderCodeNumber + idx,
      now,
    );

    if (idx === 0) {
      return {
        ...base,
        seriesId: series.id,
        seriesPosition: 1,
        releaseNextOnFailOrExpire: Boolean(step.releaseNextOnFailOrExpire),
      };
    }

    return {
      ...base,
      status: 'scheduled',
      acceptedAt: null,
      acceptedUnread: false,
      seriesId: series.id,
      seriesPosition: idx + 1,
      releaseNextOnFailOrExpire: Boolean(step.releaseNextOnFailOrExpire),
    };
  });

  return { series, orders };
}

export function createAppendedSeriesOrder(
  series: OrderSeries,
  existingSeriesOrders: Order[],
  step: CreateSeriesStepInput,
  nextOrderCodeNumber: number,
  now: Date = new Date(),
): Order {
  const sorted = [...existingSeriesOrders].sort(
    (a, b) => (a.seriesPosition ?? 0) - (b.seriesPosition ?? 0),
  );
  const maxPos =
    sorted.length > 0
      ? Math.max(...sorted.map((o) => o.seriesPosition ?? 0))
      : 0;
  const nextPos = maxPos + 1;

  const base = createOrderRecord(
    {
      personaId: series.personaId,
      orderTypeId: step.orderTypeId,
      title: step.title,
      description: step.description,
      difficulty: step.difficulty,
      isTimed: step.isTimed,
      autoAccept: step.autoAccept,
      releaseDate: step.releaseDate,
      deadlineDate: step.deadlineDate,
      deadlineTime: step.deadlineTime,
      bonusMode: step.bonusMode,
      bonusPerDay: step.bonusPerDay,
      bonusInitial: step.bonusInitial,
      bonusDecayPerDay: step.bonusDecayPerDay,
      releaseNextOnFailOrExpire: step.releaseNextOnFailOrExpire,
    },
    nextOrderCodeNumber,
    now,
  );

  const last = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const predecessorReady =
    !last ||
    last.status === 'completed' ||
    ((last.status === 'failed' || last.status === 'expired') &&
      last.releaseNextOnFailOrExpire);

  if (!predecessorReady) {
    return {
      ...base,
      status: 'scheduled',
      acceptedAt: null,
      acceptedUnread: false,
      seriesId: series.id,
      seriesPosition: nextPos,
      releaseNextOnFailOrExpire: Boolean(step.releaseNextOnFailOrExpire),
    };
  }

  return {
    ...base,
    seriesId: series.id,
    seriesPosition: nextPos,
    releaseNextOnFailOrExpire: Boolean(step.releaseNextOnFailOrExpire),
  };
}

export function computeSeriesSummary(
  series: OrderSeries,
  allOrders: Order[],
): SeriesSummary {
  const orders = allOrders
    .filter((o) => o.seriesId === series.id)
    .sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));

  const timedOrders = orders.filter((o) => o.isTimed && Boolean(o.deadlineAt));
  let finalDeadlineAt: string | null = null;
  let finalDeadlineStepPosition: number | null = null;
  let maxDeadlineMs = -1;

  for (const timedOrder of timedOrders) {
    const ms = new Date(timedOrder.deadlineAt!).getTime();
    if (ms > maxDeadlineMs) {
      maxDeadlineMs = ms;
      finalDeadlineAt = timedOrder.deadlineAt;
      finalDeadlineStepPosition = timedOrder.seriesPosition;
    }
  }

  let completedCount = 0;
  let totalBaseLikes = 0;
  for (const order of orders) {
    if (order.status === 'completed') {
      completedCount += 1;
    }
    totalBaseLikes += order.baseLikes;
  }

  return {
    series,
    orders,
    totalCount: orders.length,
    completedCount,
    isTimedSeries: timedOrders.length > 0,
    finalDeadlineAt,
    finalDeadlineStepPosition,
    totalBaseLikes,
  };
}

/**
 * 1. Releases standalone scheduled orders whose releaseAt <= now.
 * 2. Releases series scheduled orders whose predecessor is satisfied AND (releaseAt is null or releaseAt <= now).
 * 3. Transitions timed available/accepted orders past their deadline:
 *    - available -> expired (endedAt = deadlineAt)
 *    - accepted -> failed (endedAt = deadlineAt)
 * Loops until convergence so cascading unlocks and deadlines resolve consistently.
 */
export function reconcileOverdueOrders(
  orders: Order[],
  now: Date = new Date(),
): { orders: Order[]; changedOrders: Order[]; changedIds: string[] } {
  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  let working = orders.map((o) => ({ ...o }));

  const maxPasses = orders.length + 1;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let passChanged = false;

    const seriesMap = new Map<string, Order[]>();
    for (const order of working) {
      if (order.seriesId) {
        const list = seriesMap.get(order.seriesId) ?? [];
        list.push(order);
        seriesMap.set(order.seriesId, list);
      }
    }
    for (const list of seriesMap.values()) {
      list.sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
    }

    working = working.map((order) => {
      let nextOrder = order;

      // Step 1: Release scheduled orders when eligible
      if (nextOrder.status === 'scheduled') {
        let shouldRelease = false;
        if (nextOrder.seriesId === null) {
          shouldRelease =
            Boolean(nextOrder.releaseAt) &&
            nowMs >= new Date(nextOrder.releaseAt!).getTime();
        } else {
          const seriesOrders = seriesMap.get(nextOrder.seriesId) ?? [];
          const idx = seriesOrders.findIndex((o) => o.id === nextOrder.id);
          const predecessorOk = isSeriesPredecessorSatisfied(seriesOrders, idx);
          const releaseDateOk =
            !nextOrder.releaseAt ||
            nowMs >= new Date(nextOrder.releaseAt).getTime();
          shouldRelease = predecessorOk && releaseDateOk;
        }

        if (shouldRelease) {
          const effectiveReleaseAt = nextOrder.releaseAt ?? nowIso;
          if (nextOrder.isTimed && nextOrder.autoAccept) {
            nextOrder = {
              ...nextOrder,
              status: 'accepted',
              releaseAt: effectiveReleaseAt,
              acceptedAt: effectiveReleaseAt,
              acceptedUnread: true,
            };
          } else {
            nextOrder = {
              ...nextOrder,
              status: 'available',
              releaseAt: effectiveReleaseAt,
              acceptedUnread: false,
            };
          }
          passChanged = true;
        }
      }

      // Step 2: Check timed available/accepted orders past deadlineAt
      if (
        nextOrder.isTimed &&
        nextOrder.deadlineAt &&
        (nextOrder.status === 'available' || nextOrder.status === 'accepted')
      ) {
        const deadlineMs = new Date(nextOrder.deadlineAt).getTime();
        if (nowMs > deadlineMs) {
          const nextStatus = nextOrder.status === 'available' ? 'expired' : 'failed';
          nextOrder = {
            ...nextOrder,
            status: nextStatus,
            endedAt: nextOrder.deadlineAt,
            acceptedUnread: false,
          };
          passChanged = true;
        }
      }

      return nextOrder;
    });

    if (!passChanged) {
      break;
    }
  }

  const changedOrders: Order[] = [];
  const changedIds: string[] = [];

  for (let i = 0; i < orders.length; i += 1) {
    const orig = orders[i];
    const finalOrder = working[i];
    if (
      orig.status !== finalOrder.status ||
      orig.releaseAt !== finalOrder.releaseAt ||
      orig.acceptedAt !== finalOrder.acceptedAt ||
      orig.endedAt !== finalOrder.endedAt ||
      orig.acceptedUnread !== finalOrder.acceptedUnread
    ) {
      changedOrders.push(finalOrder);
      changedIds.push(finalOrder.id);
    }
  }

  return {
    orders: working,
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
        acceptedUnread: false,
      };
    }
  }
  return {
    ...order,
    status: 'accepted',
    acceptedAt: now.toISOString(),
    acceptedUnread: true,
  };
}

export function markOrderAcceptedRead(order: Order): Order {
  if (!order.acceptedUnread) {
    return order;
  }
  return {
    ...order,
    acceptedUnread: false,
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
    acceptedUnread: false,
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
    acceptedUnread: false,
  };
}

export function completeOrder(
  order: Order,
  now: Date = new Date(),
): { order: Order; ledgerEntry: Omit<LikesLedgerEntry, 'id'>; bonusSummary: string } {
  if (order.status !== 'accepted') {
    throw new Error('只有已承接的訂單可以交付結案');
  }
  const nowIso = now.toISOString();
  const awardedBaseLikes = order.baseLikes;
  const bonusEval = evaluateBonusLikes(order, nowIso);
  const awardedBonusLikes = bonusEval.bonusLikes;

  const updatedOrder: Order = {
    ...order,
    status: 'completed',
    endedAt: nowIso,
    awardedBaseLikes,
    awardedBonusLikes,
    acceptedUnread: false,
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
    bonusSummary: bonusEval.summary,
  };
}

/**
 * Builds a pre-filled draft input from a failed or expired order.
 * Intentionally clears releaseDate, deadlineDate and deadlineTime so the persona adjusts dates before publishing.
 */
export function buildCloneDraft(
  order: Order,
  attachments: OrderAttachment[] = [],
): CreateOrderInput {
  return {
    personaId: order.personaId,
    orderTypeId: order.orderTypeId,
    title: order.title,
    description: order.description,
    difficulty: order.difficulty,
    isTimed: order.isTimed,
    autoAccept: order.autoAccept,
    releaseDate: '',
    deadlineDate: '',
    deadlineTime: '',
    bonusMode: order.bonusMode,
    bonusPerDay: order.bonusPerDay,
    bonusInitial: order.bonusInitial,
    bonusDecayPerDay: order.bonusDecayPerDay,
    releaseNextOnFailOrExpire: false,
    attachments: attachments.map((a) => ({
      filePath: a.filePath,
      publicUrl: a.publicUrl,
      fileName: a.fileName,
    })),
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
    const aEndRaw =
      a.endedAt ?? a.deadlineAt ?? (a.status === 'scheduled' ? a.releaseAt : null);
    const bEndRaw =
      b.endedAt ?? b.deadlineAt ?? (b.status === 'scheduled' ? b.releaseAt : null);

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
        scheduled: 0,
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
    stat.counts[order.status] += 1;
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
