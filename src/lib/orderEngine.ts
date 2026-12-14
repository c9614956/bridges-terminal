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
  SeriesCompletionBonusResult,
  SeriesSummary,
  SortDirection,
  SortField,
  Unit,
  UnitInnerSortMode,
  UpdateOrderInput,
} from '../types/domain';
import {
  DIFFICULTY_LIKES,
  MAX_SERIES_STEPS,
  SOFT_DELETE_RETENTION_MS,
} from './constants';
import {
  buildTaiwanDeadlineIso,
  buildTaiwanStartOfDayIso,
  getTaiwanCalendarDayDiff,
} from './taiwanTime';

export function isOrderSoftDeleted(order: Pick<Order, 'deletedAt'>): boolean {
  return Boolean(order.deletedAt);
}

export function isSoftDeleteExpired(
  order: Pick<Order, 'deletedAt'>,
  now: Date = new Date(),
): boolean {
  if (!order.deletedAt) return false;
  const deletedMs = new Date(order.deletedAt).getTime();
  if (Number.isNaN(deletedMs)) return false;
  return now.getTime() - deletedMs >= SOFT_DELETE_RETENTION_MS;
}

export function getSoftDeleteRemainingLabel(
  deletedAt: string,
  now: Date = new Date(),
): string {
  const deletedMs = new Date(deletedAt).getTime();
  if (Number.isNaN(deletedMs)) return '7 天內可恢復';
  const remainingMs = deletedMs + SOFT_DELETE_RETENTION_MS - now.getTime();
  if (remainingMs <= 0) {
    return '已滿 7 天，即將自動永久清除';
  }
  const totalHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days > 0 && hours > 0) {
    return `剩餘 ${days} 天 ${hours} 小時自動清除`;
  }
  if (days > 0) {
    return `剩餘 ${days} 天自動清除`;
  }
  return `剩餘 ${hours} 小時自動清除`;
}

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

/**
 * Returns the number of calendar days elapsed after release/creation before decay_from_release reaches 0.
 * Returns null if bonusInitial <= 0 or bonusDecayPerDay <= 0 (does not decay to 0).
 */
export function computeDecayZeroDays(
  bonusInitial: number,
  bonusDecayPerDay: number,
): number | null {
  const initial = clampNonNegativeInt(bonusInitial);
  const decay = clampNonNegativeInt(bonusDecayPerDay);
  if (initial <= 0 || decay <= 0) {
    return null;
  }
  return Math.ceil(initial / decay);
}

export function getOrderMaxPossibleBonus(
  order: Pick<
    Order,
    | 'bonusMode'
    | 'bonusPerDay'
    | 'bonusInitial'
    | 'bonusDecayPerDay'
    | 'isTimed'
    | 'deadlineAt'
    | 'releaseAt'
    | 'createdAt'
  >,
): number {
  if (order.bonusMode === 'decay_from_release') {
    return clampNonNegativeInt(order.bonusInitial);
  }
  if (order.bonusMode === 'early_per_day') {
    if (!order.isTimed || !order.deadlineAt || order.bonusPerDay <= 0) {
      return 0;
    }
    const anchorIso = order.releaseAt ?? order.createdAt;
    const maxEarlyDays = Math.max(0, getTaiwanCalendarDayDiff(anchorIso, order.deadlineAt));
    return maxEarlyDays * clampNonNegativeInt(order.bonusPerDay);
  }
  return 0;
}

/**
 * Weighted Series Completion Bonus:
 * X + Y * [sum(ratio_i * difficulty_i) / sum(difficulty_i)]
 * evaluated over all steps in the series that have maxPossibleBonus > 0.
 */
export function computeSeriesCompletionBonus(
  series: Pick<OrderSeries, 'completionBonusBase' | 'completionBonusScaled'>,
  seriesOrders: Order[],
): SeriesCompletionBonusResult {
  const baseBonus = clampNonNegativeInt(series.completionBonusBase);
  const scaledMax = clampNonNegativeInt(series.completionBonusScaled);

  let weightedRatioSum = 0;
  let totalDifficultyWeight = 0;
  let eligibleOrderCount = 0;

  for (const order of seriesOrders) {
    const maxPossible = getOrderMaxPossibleBonus(order);
    if (maxPossible <= 0) {
      continue;
    }
    eligibleOrderCount += 1;
    const achievedRatio =
      order.status === 'completed'
        ? Math.min(1, Math.max(0, order.awardedBonusLikes / maxPossible))
        : 0;
    const weight = Math.max(1, order.difficulty);
    weightedRatioSum += achievedRatio * weight;
    totalDifficultyWeight += weight;
  }

  const weightedRatio =
    totalDifficultyWeight > 0 ? weightedRatioSum / totalDifficultyWeight : 0;
  const scaledPart =
    scaledMax > 0 ? Math.round(scaledMax * weightedRatio) : 0;
  const totalSeriesBonus = baseBonus + scaledPart;
  const pct = Math.round(weightedRatio * 100);
  const summary =
    eligibleOrderCount > 0
      ? `系列完成獎勵 ${baseBonus} + (${scaledMax} × ${pct}%) = +${totalSeriesBonus} 讚`
      : baseBonus > 0
        ? `系列完成固定獎勵 +${baseBonus} 讚`
        : '';

  return {
    totalSeriesBonus,
    basePart: baseBonus,
    scaledPart,
    weightedRatio,
    hasBonusSteps: eligibleOrderCount > 0,
    eligibleOrderCount,
    totalDifficultyWeight,
    summary,
  };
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
    seriesBonusLikes: 0,
    seriesId: null,
    seriesPosition: null,
    releaseNextOnFailOrExpire: Boolean(input.releaseNextOnFailOrExpire),
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    clonedFromOrderId: input.clonedFromOrderId ?? null,
    currentVersion: 1,
    availableUnread: status === 'available',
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
    existing.status === 'expired' ||
    existing.status === 'cancelled'
  ) {
    throw new Error('已結案、失敗、過期或已取消的訂單無法直接編輯');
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
  let nextAvailableUnread = existing.availableUnread;
  let nextAcceptedUnread = existing.acceptedUnread;

  if (existing.status === 'paused') {
    nextStatus = 'paused';
    nextAcceptedAt = null;
    nextAvailableUnread = false;
    nextAcceptedUnread = false;
  } else if (existing.seriesId !== null && existing.status === 'scheduled') {
    nextStatus = 'scheduled';
    nextAcceptedAt = null;
    nextAvailableUnread = false;
    nextAcceptedUnread = false;
  } else if (releaseAt && nowMs < new Date(releaseAt).getTime()) {
    nextStatus = 'scheduled';
    nextAcceptedAt = null;
    nextAvailableUnread = false;
    nextAcceptedUnread = false;
  } else if (existing.status === 'scheduled') {
    if (input.isTimed && autoAccept) {
      nextStatus = 'accepted';
      nextAcceptedAt = nowIso;
      nextAvailableUnread = false;
      nextAcceptedUnread = true;
    } else {
      nextStatus = 'available';
      nextAcceptedAt = null;
      nextAvailableUnread = true;
      nextAcceptedUnread = false;
    }
  } else if (existing.status === 'available' && input.isTimed && autoAccept) {
    nextStatus = 'accepted';
    nextAcceptedAt = nowIso;
    nextAvailableUnread = false;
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
    availableUnread: nextAvailableUnread,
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
      availableUnread: false,
      acceptedUnread: true,
    };
  }
  return {
    ...existing,
    status: 'available',
    releaseAt: nowIso,
    acceptedAt: null,
    availableUnread: true,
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
    seriesBonusLikes: 0,
    availableUnread: false,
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
    (prev.status === 'failed' ||
      prev.status === 'expired' ||
      prev.status === 'cancelled') &&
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
  if (input.steps.length > MAX_SERIES_STEPS) {
    throw new Error(`系列訂單最多只能包含 ${MAX_SERIES_STEPS} 個步驟`);
  }

  const series: OrderSeries = {
    id: generateId(),
    personaId: input.personaId,
    title: trimmedTitle,
    description: input.description.trim(),
    completionBonusBase: clampNonNegativeInt(input.completionBonusBase),
    completionBonusScaled: clampNonNegativeInt(input.completionBonusScaled),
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
      availableUnread: false,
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
  if (existingSeriesOrders.length >= MAX_SERIES_STEPS) {
    throw new Error(`系列訂單最多只能包含 ${MAX_SERIES_STEPS} 個步驟`);
  }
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
    ((last.status === 'failed' ||
      last.status === 'expired' ||
      last.status === 'cancelled') &&
      last.releaseNextOnFailOrExpire);

  if (!predecessorReady) {
    return {
      ...base,
      status: 'scheduled',
      acceptedAt: null,
      availableUnread: false,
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
    .filter((o) => o.seriesId === series.id && !o.deletedAt)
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
  let totalDifficulty = 0;
  for (const order of orders) {
    if (order.status === 'completed') {
      completedCount += 1;
    }
    totalBaseLikes += order.baseLikes;
    totalDifficulty += order.difficulty;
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
    totalDifficulty,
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
      if (order.seriesId && !order.deletedAt) {
        const list = seriesMap.get(order.seriesId) ?? [];
        list.push(order);
        seriesMap.set(order.seriesId, list);
      }
    }
    for (const list of seriesMap.values()) {
      list.sort((a, b) => (a.seriesPosition ?? 9999) - (b.seriesPosition ?? 9999));
    }

    working = working.map((order) => {
      if (order.deletedAt) return order;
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
              availableUnread: false,
              acceptedUnread: true,
            };
          } else {
            nextOrder = {
              ...nextOrder,
              status: 'available',
              releaseAt: effectiveReleaseAt,
              availableUnread: true,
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
            availableUnread: false,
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
      orig.availableUnread !== finalOrder.availableUnread ||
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
        availableUnread: false,
        acceptedUnread: false,
      };
    }
  }
  return {
    ...order,
    status: 'accepted',
    acceptedAt: now.toISOString(),
    availableUnread: false,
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

export function markOrderRead(order: Order): Order {
  if (!order.availableUnread && !order.acceptedUnread) {
    return order;
  }
  return {
    ...order,
    availableUnread: false,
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
    availableUnread: true,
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
    availableUnread: false,
    acceptedUnread: false,
  };
}

export function pauseOrder(order: Order): Order {
  if (order.status !== 'available' && order.status !== 'accepted') {
    throw new Error('只有待承接或已承接的訂單可以暫停');
  }
  return {
    ...order,
    status: 'paused',
    acceptedAt: null,
    availableUnread: false,
    acceptedUnread: false,
  };
}

export function resumePausedOrder(order: Order, now: Date = new Date()): Order {
  if (order.status !== 'paused') {
    throw new Error('只有已暫停的訂單可以恢復');
  }
  if (
    order.isTimed &&
    order.deadlineAt &&
    now.getTime() > new Date(order.deadlineAt).getTime()
  ) {
    throw new Error('此限時訂單已超過截止時間，請先修改截止時間後再恢復，或直接取消訂單');
  }
  return {
    ...order,
    status: 'available',
    acceptedAt: null,
    availableUnread: true,
    acceptedUnread: false,
  };
}

export function cancelOrder(order: Order, now: Date = new Date()): Order {
  if (
    order.status === 'completed' ||
    order.status === 'failed' ||
    order.status === 'expired' ||
    order.status === 'cancelled'
  ) {
    throw new Error('已結案、失敗、過期或已取消的訂單無法重複取消');
  }
  return {
    ...order,
    status: 'cancelled',
    endedAt: now.toISOString(),
    availableUnread: false,
    acceptedUnread: false,
  };
}

export function restoreFailedOrCancelledOrder(
  order: Order,
  now: Date = new Date(),
): Order {
  if (order.status === 'failed') {
    if (
      order.isTimed &&
      order.deadlineAt &&
      now.getTime() > new Date(order.deadlineAt).getTime()
    ) {
      throw new Error('此限時訂單已超過截止時間，無法退回已承接；請使用「複製重發」另開新單');
    }
    return {
      ...order,
      status: 'accepted',
      endedAt: null,
      acceptedAt: order.acceptedAt ?? now.toISOString(),
      availableUnread: false,
      acceptedUnread: true,
    };
  }

  if (order.status === 'cancelled') {
    if (
      order.isTimed &&
      order.deadlineAt &&
      now.getTime() > new Date(order.deadlineAt).getTime()
    ) {
      throw new Error('此限時訂單已超過截止時間，無法恢復至待承接；請使用「複製重發」另開新單');
    }
    return {
      ...order,
      status: 'available',
      endedAt: null,
      acceptedAt: null,
      availableUnread: true,
      acceptedUnread: false,
    };
  }

  throw new Error('只有已失敗或已取消的訂單可以恢復');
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
    seriesBonusLikes: 0,
    availableUnread: false,
    acceptedUnread: false,
  };

  return {
    order: updatedOrder,
    ledgerEntry: {
      orderId: order.id,
      personaId: order.personaId,
      baseLikes: awardedBaseLikes,
      bonusLikes: awardedBonusLikes,
      seriesBonusLikes: 0,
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

const ZHUYIN_UNIT_COLLATOR = new Intl.Collator('zh-Hant-TW-u-co-zhuyin', {
  numeric: true,
  sensitivity: 'base',
});
const ASCII_ALPHANUM_START = /^[0-9A-Za-z]/;
export const UNASSIGNED_UNIT_KEY = '__unassigned__';
export const UNASSIGNED_UNIT_LABEL = '未分類';

export function compareUnitNamesZhuyin(a: string, b: string): number {
  const aTrim = a.trim();
  const bTrim = b.trim();
  const aAscii = ASCII_ALPHANUM_START.test(aTrim);
  const bAscii = ASCII_ALPHANUM_START.test(bTrim);
  if (aAscii !== bAscii) {
    return aAscii ? -1 : 1;
  }
  const cmp = ZHUYIN_UNIT_COLLATOR.compare(aTrim, bTrim);
  if (cmp !== 0) {
    return cmp;
  }
  return aTrim.localeCompare(bTrim);
}

export interface UnitOrderGroup {
  unitKey: string;
  unitName: string;
  unitLogoUrl: string | null;
  orders: Order[];
}

export function groupOrdersByUnit(
  orders: Order[],
  personas: Persona[],
  units: Unit[],
  direction: SortDirection,
  innerSort: UnitInnerSortMode = 'lv_asc',
): UnitOrderGroup[] {
  const personaById = new Map(personas.map((p) => [p.id, p]));
  const unitById = new Map(units.map((u) => [u.id, u]));
  const buckets = new Map<string, UnitOrderGroup>();

  for (const order of orders) {
    const persona = personaById.get(order.personaId);
    const unit = persona ? unitById.get(persona.unitId) : undefined;
    const unitKey = unit ? unit.id : UNASSIGNED_UNIT_KEY;
    const unitName = unit ? unit.name : UNASSIGNED_UNIT_LABEL;
    const unitLogoUrl = unit?.logoUrl ?? null;

    let group = buckets.get(unitKey);
    if (!group) {
      group = { unitKey, unitName, unitLogoUrl, orders: [] };
      buckets.set(unitKey, group);
    }
    group.orders.push(order);
  }

  for (const group of buckets.values()) {
    group.orders.sort((a, b) => {
      if (innerSort === 'lv_asc' || innerSort === 'lv_desc') {
        if (a.difficulty !== b.difficulty) {
          return innerSort === 'lv_asc'
            ? a.difficulty - b.difficulty
            : b.difficulty - a.difficulty;
        }
        const timeDiff =
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        if (timeDiff !== 0) {
          return timeDiff;
        }
        return a.orderCode.localeCompare(b.orderCode);
      }

      // date_desc / date_asc: sort by 接案日期 (acceptedAt, fallback to createdAt)
      const aDateMs = new Date(a.acceptedAt ?? a.createdAt).getTime();
      const bDateMs = new Date(b.acceptedAt ?? b.createdAt).getTime();
      if (aDateMs !== bDateMs) {
        return innerSort === 'date_desc' ? bDateMs - aDateMs : aDateMs - bDateMs;
      }
      if (a.difficulty !== b.difficulty) {
        return b.difficulty - a.difficulty;
      }
      return a.orderCode.localeCompare(b.orderCode);
    });
  }

  const mul = direction === 'asc' ? 1 : -1;
  return Array.from(buckets.values()).sort((a, b) => {
    const aUnassigned = a.unitKey === UNASSIGNED_UNIT_KEY;
    const bUnassigned = b.unitKey === UNASSIGNED_UNIT_KEY;
    if (aUnassigned !== bUnassigned) {
      return aUnassigned ? 1 : -1;
    }
    const nameDiff = mul * compareUnitNamesZhuyin(a.unitName, b.unitName);
    if (nameDiff !== 0) {
      return nameDiff;
    }
    return a.unitKey.localeCompare(b.unitKey);
  });
}

export function sortOrders(
  orders: Order[],
  sortBy: SortField,
  direction: SortDirection,
  context?: { personas: Persona[]; units: Unit[] },
): Order[] {
  const mul = direction === 'asc' ? 1 : -1;

  if (sortBy === 'unit') {
    if (context) {
      return groupOrdersByUnit(
        orders,
        context.personas,
        context.units,
        direction,
      ).flatMap((group) => group.orders);
    }
    return [...orders].sort((a, b) => {
      if (a.difficulty !== b.difficulty) {
        return a.difficulty - b.difficulty;
      }
      const bCreated = new Date(b.createdAt).getTime();
      const aCreated = new Date(a.createdAt).getTime();
      if (bCreated !== aCreated) {
        return bCreated - aCreated;
      }
      return a.orderCode.localeCompare(b.orderCode);
    });
  }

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
        paused: 0,
        cancelled: 0,
      },
      totalOrders: 0,
      baseLikesGiven: 0,
      bonusLikesGiven: 0,
      totalLikesGiven: 0,
    };
  }

  const deletedOrderIds = new Set<string>();
  for (const order of orders) {
    if (order.deletedAt) {
      deletedOrderIds.add(order.id);
      continue;
    }
    const stat = statsMap[order.personaId];
    if (!stat) {
      continue;
    }
    stat.counts[order.status] += 1;
    stat.totalOrders += 1;
  }

  for (const entry of ledger) {
    if (deletedOrderIds.has(entry.orderId)) {
      continue;
    }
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
