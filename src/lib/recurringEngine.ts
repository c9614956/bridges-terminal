import type {
  AttachmentInput,
  Order,
  OrderAttachment,
  RecurringRule,
} from '../types/domain';
import { RECURRENCE_TYPE_LABELS, WEEKDAY_LABELS } from './constants';
import { formatOrderCode, generateId, getBaseLikesForDifficulty } from './orderEngine';
import {
  buildTaiwanDeadlineIso,
  buildTaiwanStartOfDayIso,
  getTaiwanDateString,
} from './taiwanTime';

export interface ParsedYmd {
  year: number;
  month: number;
  day: number;
}

export function parseYmd(ymd: string): ParsedYmd {
  const [yStr, mStr, dStr] = ymd.split('-');
  return {
    year: Number(yStr),
    month: Number(mStr),
    day: Number(dStr),
  };
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDayInMonth(year: number, month: number, day: number): number {
  return Math.min(daysInMonth(year, month), Math.max(1, Math.floor(day)));
}

export function addTaiwanCalendarDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(dateStr);
  const utc = Date.UTC(year, month - 1, day) + deltaDays * 86_400_000;
  const d = new Date(utc);
  return formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function calendarDayDiff(fromDateStr: string, toDateStr: string): number {
  const a = parseYmd(fromDateStr);
  const b = parseYmd(toDateStr);
  const utcA = Date.UTC(a.year, a.month - 1, a.day);
  const utcB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((utcB - utcA) / 86_400_000);
}

export function addMonthsToYm(
  year: number,
  month: number,
  offsetMonths: number,
): { year: number; month: number } {
  const totalZeroBased = year * 12 + (month - 1) + offsetMonths;
  const nextYear = Math.floor(totalZeroBased / 12);
  const nextMonth = (totalZeroBased % 12) + 1;
  return { year: nextYear, month: nextMonth };
}

export function getTaiwanWeekday(dateStr: string): number {
  const { year, month, day } = parseYmd(dateStr);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function isWithinEndLimit(
  rule: Pick<RecurringRule, 'endMode' | 'endDate' | 'maxOccurrences'>,
  occurrenceDateStr: string,
  occurrenceNumber: number,
): boolean {
  if (rule.endMode === 'until_date' && rule.endDate && occurrenceDateStr > rule.endDate) {
    return false;
  }
  if (
    rule.endMode === 'max_occurrences' &&
    rule.maxOccurrences !== null &&
    rule.maxOccurrences !== undefined &&
    occurrenceNumber > rule.maxOccurrences
  ) {
    return false;
  }
  return true;
}

export function getNextOccurrenceOnOrAfter(
  rule: Pick<
    RecurringRule,
    'recurrenceType' | 'recurrenceConfig' | 'anchorDate' | 'nextRunDate'
  >,
  fromDateStr: string,
): string | null {
  const cfg = rule.recurrenceConfig ?? {};
  const anchor = rule.anchorDate || fromDateStr;
  const minDate = anchor > fromDateStr ? anchor : fromDateStr;

  if (rule.recurrenceType === 'daily') {
    const interval = Math.max(1, Math.floor(cfg.intervalDays ?? 1));
    const diff = Math.max(0, calendarDayDiff(anchor, minDate));
    const steps = Math.ceil(diff / interval);
    return addTaiwanCalendarDays(anchor, steps * interval);
  }

  if (rule.recurrenceType === 'weekly') {
    const interval = Math.max(1, Math.floor(cfg.intervalWeeks ?? 1));
    const weekdaysRaw =
      cfg.weekdays && cfg.weekdays.length > 0
        ? cfg.weekdays
        : [getTaiwanWeekday(anchor)];
    const weekdays = Array.from(
      new Set(weekdaysRaw.map((d) => Math.max(0, Math.min(6, Math.floor(d))))),
    ).sort((a, b) => a - b);

    const anchorSunday = addTaiwanCalendarDays(anchor, -getTaiwanWeekday(anchor));
    const diffFromSunday = Math.max(0, calendarDayDiff(anchorSunday, minDate));
    const startCycle = Math.floor(diffFromSunday / (interval * 7));

    for (let cycle = startCycle; cycle < startCycle + 500; cycle += 1) {
      const weekStart = addTaiwanCalendarDays(anchorSunday, cycle * interval * 7);
      for (const wd of weekdays) {
        const candidate = addTaiwanCalendarDays(weekStart, wd);
        if (candidate >= minDate) {
          return candidate;
        }
      }
    }
    return null;
  }

  if (rule.recurrenceType === 'monthly_days') {
    const interval = Math.max(1, Math.floor(cfg.intervalMonths ?? 1));
    const includeLastDay = Boolean(cfg.includeLastDay);
    const anchorYm = parseYmd(anchor);
    const minYm = parseYmd(minDate);
    const rawDays =
      cfg.monthDays && cfg.monthDays.length > 0
        ? cfg.monthDays
        : includeLastDay
          ? []
          : [anchorYm.day];

    const monthDiff = Math.max(
      0,
      (minYm.year - anchorYm.year) * 12 + (minYm.month - anchorYm.month),
    );
    const startCycle = Math.floor(monthDiff / interval);

    for (let cycle = startCycle; cycle < startCycle + 300; cycle += 1) {
      const { year, month } = addMonthsToYm(
        anchorYm.year,
        anchorYm.month,
        cycle * interval,
      );
      const daySet = new Set<number>();
      for (const d of rawDays) {
        daySet.add(clampDayInMonth(year, month, d));
      }
      if (includeLastDay) {
        daySet.add(daysInMonth(year, month));
      }
      const sortedDays = Array.from(daySet).sort((a, b) => a - b);
      for (const day of sortedDays) {
        const candidate = formatYmd(year, month, day);
        if (candidate >= minDate) {
          return candidate;
        }
      }
    }
    return null;
  }

  if (rule.recurrenceType === 'yearly_dates') {
    const interval = Math.max(1, Math.floor(cfg.intervalYears ?? 1));
    const anchorYm = parseYmd(anchor);
    const minYm = parseYmd(minDate);
    const pairs =
      cfg.yearDates && cfg.yearDates.length > 0
        ? cfg.yearDates
        : [{ month: anchorYm.month, day: anchorYm.day }];

    const yearDiff = Math.max(0, minYm.year - anchorYm.year);
    const startCycle = Math.floor(yearDiff / interval);

    for (let cycle = startCycle; cycle < startCycle + 120; cycle += 1) {
      const year = anchorYm.year + cycle * interval;
      const candidates = Array.from(
        new Set(
          pairs.map((p) => {
            const safeMonth = Math.max(1, Math.min(12, Math.floor(p.month)));
            const safeDay = clampDayInMonth(year, safeMonth, p.day);
            return formatYmd(year, safeMonth, safeDay);
          }),
        ),
      ).sort();
      for (const candidate of candidates) {
        if (candidate >= minDate) {
          return candidate;
        }
      }
    }
    return null;
  }

  if (rule.recurrenceType === 'specific_dates') {
    const dates = Array.from(
      new Set(
        (cfg.specificDates ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
      ),
    ).sort();
    for (const dateStr of dates) {
      if (dateStr >= fromDateStr) {
        return dateStr;
      }
    }
    return null;
  }

  if (rule.recurrenceType === 'after_completion_days') {
    if (rule.nextRunDate && rule.nextRunDate >= fromDateStr) {
      return rule.nextRunDate;
    }
    return rule.nextRunDate ?? null;
  }

  return null;
}

export function computeOccurrenceDeadlineIso(
  rule: Pick<RecurringRule, 'isTimed' | 'recurrenceConfig'>,
  occurrenceDateStr: string,
): string | null {
  if (!rule.isTimed) {
    return null;
  }
  const cfg = rule.recurrenceConfig ?? {};
  const timeStr = cfg.deadlineTime ?? '';

  if (cfg.deadlineMode === 'monthly_fixed_day') {
    const { year, month } = parseYmd(occurrenceDateStr);
    const monthOffset = Math.max(0, Math.floor(cfg.deadlineMonthOffset ?? 0));
    const targetDayRaw = Math.max(1, Math.min(31, Math.floor(cfg.deadlineDayOfMonth ?? 1)));
    let targetYm = addMonthsToYm(year, month, monthOffset);
    let targetDay = clampDayInMonth(targetYm.year, targetYm.month, targetDayRaw);
    let targetDate = formatYmd(targetYm.year, targetYm.month, targetDay);
    if (monthOffset === 0 && targetDate < occurrenceDateStr) {
      targetYm = addMonthsToYm(year, month, 1);
      targetDay = clampDayInMonth(targetYm.year, targetYm.month, targetDayRaw);
      targetDate = formatYmd(targetYm.year, targetYm.month, targetDay);
    }
    return buildTaiwanDeadlineIso(targetDate, timeStr);
  }

  const offsetDays = Math.max(0, Math.floor(cfg.deadlineOffsetDays ?? 0));
  const deadlineDate = addTaiwanCalendarDays(occurrenceDateStr, offsetDays);
  return buildTaiwanDeadlineIso(deadlineDate, timeStr);
}

export interface OccurrencePreviewItem {
  releaseDate: string;
  deadlineIso: string | null;
}

export function previewNextOccurrences(
  rule: Pick<
    RecurringRule,
    | 'recurrenceType'
    | 'recurrenceConfig'
    | 'anchorDate'
    | 'nextRunDate'
    | 'endMode'
    | 'endDate'
    | 'maxOccurrences'
    | 'generatedCount'
    | 'isTimed'
    | 'lastGeneratedDate'
  >,
  count: number = 5,
  now: Date = new Date(),
): OccurrencePreviewItem[] {
  const today = getTaiwanDateString(now);
  const startFrom =
    rule.lastGeneratedDate && rule.lastGeneratedDate >= today
      ? addTaiwanCalendarDays(rule.lastGeneratedDate, 1)
      : today;

  if (rule.recurrenceType === 'after_completion_days') {
    if (!rule.nextRunDate) return [];
    const nextNum = rule.generatedCount + 1;
    if (!isWithinEndLimit(rule, rule.nextRunDate, nextNum)) return [];
    return [
      {
        releaseDate: rule.nextRunDate,
        deadlineIso: computeOccurrenceDeadlineIso(rule, rule.nextRunDate),
      },
    ];
  }

  const items: OccurrencePreviewItem[] = [];
  let cursor = startFrom;
  let occNumber = rule.generatedCount;

  while (items.length < count) {
    const nextDate = getNextOccurrenceOnOrAfter(rule, cursor);
    if (!nextDate) break;
    occNumber += 1;
    if (!isWithinEndLimit(rule, nextDate, occNumber)) break;
    items.push({
      releaseDate: nextDate,
      deadlineIso: computeOccurrenceDeadlineIso(rule, nextDate),
    });
    cursor = addTaiwanCalendarDays(nextDate, 1);
  }

  return items;
}

export function instantiateRecurringOrder(
  rule: RecurringRule,
  occurrenceDateStr: string | null,
  orderCodeNumber: number,
  now: Date = new Date(),
  overrideOrderId?: string,
): { order: Order; attachments: OrderAttachment[] } {
  const effectiveDate = occurrenceDateStr ?? getTaiwanDateString(now);
  const startIso = occurrenceDateStr
    ? buildTaiwanStartOfDayIso(occurrenceDateStr)
    : now.toISOString();
  const status: Order['status'] =
    rule.isTimed && rule.autoAccept ? 'accepted' : 'available';
  const orderId = overrideOrderId ?? generateId();

  const order: Order = {
    id: orderId,
    orderCode: formatOrderCode(orderCodeNumber),
    personaId: rule.personaId,
    orderTypeId: rule.orderTypeId,
    title: rule.title,
    description: rule.description,
    difficulty: rule.difficulty,
    baseLikes: getBaseLikesForDifficulty(rule.difficulty),
    status,
    isTimed: rule.isTimed,
    autoAccept: rule.isTimed ? rule.autoAccept : false,
    createdAt: startIso,
    releaseAt: startIso,
    deadlineAt: computeOccurrenceDeadlineIso(rule, effectiveDate),
    acceptedAt: status === 'accepted' ? startIso : null,
    endedAt: null,
    bonusMode: rule.bonusMode,
    bonusPerDay: rule.bonusPerDay,
    bonusInitial: rule.bonusInitial,
    bonusDecayPerDay: rule.bonusDecayPerDay,
    awardedBaseLikes: 0,
    awardedBonusLikes: 0,
    seriesBonusLikes: 0,
    seriesId: null,
    seriesPosition: null,
    releaseNextOnFailOrExpire: false,
    recurringRuleId: rule.id,
    recurringOccurrenceDate: occurrenceDateStr,
    clonedFromOrderId: null,
    currentVersion: 1,
    availableUnread: status === 'available',
    acceptedUnread: status === 'accepted',
  };

  const attachments: OrderAttachment[] = (rule.templateAttachments ?? []).map(
    (att: AttachmentInput) => ({
      id: generateId(),
      orderId,
      filePath: att.filePath,
      publicUrl: att.publicUrl,
      fileName: att.fileName,
      createdAt: startIso,
    }),
  );

  return { order, attachments };
}

export function computeNextFutureRunDate(
  rule: RecurringRule,
  afterDateStr: string,
): { nextRunDate: string | null; shouldStayActive: boolean } {
  if (rule.recurrenceType === 'after_completion_days') {
    const candidate = rule.nextRunDate;
    if (!candidate) {
      return { nextRunDate: null, shouldStayActive: true };
    }
    const valid = isWithinEndLimit(rule, candidate, rule.generatedCount + 1);
    return {
      nextRunDate: valid ? candidate : null,
      shouldStayActive: valid,
    };
  }

  const nextDate = getNextOccurrenceOnOrAfter(
    rule,
    addTaiwanCalendarDays(afterDateStr, 1),
  );
  if (!nextDate) {
    return { nextRunDate: null, shouldStayActive: false };
  }
  const valid = isWithinEndLimit(rule, nextDate, rule.generatedCount + 1);
  return {
    nextRunDate: valid ? nextDate : null,
    shouldStayActive: valid,
  };
}

export function generateDueRecurringOrders(
  rules: RecurringRule[],
  existingOrders: Order[],
  startingOrderCodeNumber: number,
  now: Date = new Date(),
): {
  createdOrders: Order[];
  createdAttachments: OrderAttachment[];
  updatedRules: RecurringRule[];
} {
  const todayStr = getTaiwanDateString(now);
  let nextCodeNum = startingOrderCodeNumber;
  const createdOrders: Order[] = [];
  const createdAttachments: OrderAttachment[] = [];
  const updatedRules: RecurringRule[] = [];

  for (const origRule of rules) {
    if (!origRule.isActive) {
      continue;
    }

    let workingRule: RecurringRule = { ...origRule };
    let ruleMutated = false;

    const existingDatesForRule = new Set(
      existingOrders
        .filter(
          (o) =>
            o.recurringRuleId === workingRule.id && Boolean(o.recurringOccurrenceDate),
        )
        .map((o) => o.recurringOccurrenceDate!),
    );

    const hasOpenOrder = () =>
      [...existingOrders, ...createdOrders].some(
        (o) =>
          o.recurringRuleId === workingRule.id &&
          (o.status === 'available' ||
            o.status === 'accepted' ||
            o.status === 'paused'),
      );

    if (workingRule.recurrenceType === 'after_completion_days') {
      if (
        workingRule.nextRunDate &&
        workingRule.nextRunDate <= todayStr &&
        isWithinEndLimit(
          workingRule,
          workingRule.nextRunDate,
          workingRule.generatedCount + 1,
        )
      ) {
        const occDate = workingRule.nextRunDate;
        const alreadySpawned = existingDatesForRule.has(occDate);
        if (!alreadySpawned && !(workingRule.overlapPolicy === 'skip_if_open' && hasOpenOrder())) {
          const { order, attachments } = instantiateRecurringOrder(
            workingRule,
            occDate,
            nextCodeNum,
            now,
          );
          nextCodeNum += 1;
          createdOrders.push(order);
          createdAttachments.push(...attachments);
          workingRule = {
            ...workingRule,
            generatedCount: workingRule.generatedCount + 1,
            lastGeneratedDate: occDate,
            nextRunDate: null,
          };
          ruleMutated = true;
        } else {
          workingRule = {
            ...workingRule,
            lastGeneratedDate: occDate,
            nextRunDate: null,
          };
          ruleMutated = true;
        }
        if (
          workingRule.endMode === 'max_occurrences' &&
          workingRule.maxOccurrences !== null &&
          workingRule.generatedCount >= workingRule.maxOccurrences
        ) {
          workingRule.isActive = false;
        }
      }
      if (ruleMutated) {
        updatedRules.push(workingRule);
      }
      continue;
    }

    // Calendar-based rules (catch up all due dates <= todayStr, capped at 90 iterations safely)
    let cursor = workingRule.lastGeneratedDate
      ? addTaiwanCalendarDays(workingRule.lastGeneratedDate, 1)
      : workingRule.anchorDate || todayStr;

    let guard = 0;
    while (guard < 90) {
      guard += 1;
      const occDate = getNextOccurrenceOnOrAfter(workingRule, cursor);
      if (!occDate || occDate > todayStr) {
        break;
      }

      const nextNum = workingRule.generatedCount + 1;
      if (!isWithinEndLimit(workingRule, occDate, nextNum)) {
        workingRule = {
          ...workingRule,
          isActive: false,
          nextRunDate: null,
        };
        ruleMutated = true;
        break;
      }

      const alreadyExists = existingDatesForRule.has(occDate);
      const blockedByOpen =
        workingRule.overlapPolicy === 'skip_if_open' && hasOpenOrder();

      if (!alreadyExists && !blockedByOpen) {
        const { order, attachments } = instantiateRecurringOrder(
          workingRule,
          occDate,
          nextCodeNum,
          now,
        );
        nextCodeNum += 1;
        createdOrders.push(order);
        createdAttachments.push(...attachments);
        existingDatesForRule.add(occDate);
        workingRule = {
          ...workingRule,
          generatedCount: nextNum,
          lastGeneratedDate: occDate,
        };
        ruleMutated = true;
      } else {
        workingRule = {
          ...workingRule,
          lastGeneratedDate: occDate,
        };
        ruleMutated = true;
      }

      cursor = addTaiwanCalendarDays(occDate, 1);
    }

    const futureInfo = computeNextFutureRunDate(
      workingRule,
      workingRule.lastGeneratedDate && workingRule.lastGeneratedDate > todayStr
        ? workingRule.lastGeneratedDate
        : todayStr,
    );
    if (
      workingRule.nextRunDate !== futureInfo.nextRunDate ||
      workingRule.isActive !== futureInfo.shouldStayActive
    ) {
      workingRule = {
        ...workingRule,
        nextRunDate: futureInfo.nextRunDate,
        isActive: futureInfo.shouldStayActive,
      };
      ruleMutated = true;
    }

    if (ruleMutated) {
      updatedRules.push(workingRule);
    }
  }

  return { createdOrders, createdAttachments, updatedRules };
}

export function scheduleAfterCompletionNextRun(
  rule: RecurringRule,
  completedAtIso: string,
): RecurringRule {
  if (rule.recurrenceType !== 'after_completion_days' || !rule.isActive) {
    return rule;
  }
  const interval = Math.max(
    1,
    Math.floor(rule.recurrenceConfig.afterCompletionDays ?? 1),
  );
  const completedDate = getTaiwanDateString(new Date(completedAtIso));
  const nextDate = addTaiwanCalendarDays(completedDate, interval);
  const nextCount = rule.generatedCount + 1;
  const stillValid = isWithinEndLimit(rule, nextDate, nextCount);
  return {
    ...rule,
    nextRunDate: stillValid ? nextDate : null,
    isActive: stillValid,
  };
}

export function formatRecurrenceSummary(rule: RecurringRule): string {
  const cfg = rule.recurrenceConfig ?? {};
  switch (rule.recurrenceType) {
    case 'daily': {
      const n = Math.max(1, cfg.intervalDays ?? 1);
      return n === 1 ? '每天重複' : `每隔 ${n} 天重複`;
    }
    case 'weekly': {
      const n = Math.max(1, cfg.intervalWeeks ?? 1);
      const wds = (cfg.weekdays ?? [])
        .map((d) => WEEKDAY_LABELS[d] ?? '')
        .filter(Boolean)
        .join('、');
      const prefix = n === 1 ? '每週' : `每 ${n} 週`;
      return wds ? `${prefix}（週${wds}）` : prefix;
    }
    case 'monthly_days': {
      const n = Math.max(1, cfg.intervalMonths ?? 1);
      const parts: string[] = [];
      if (cfg.monthDays && cfg.monthDays.length > 0) {
        parts.push(cfg.monthDays.map((d) => `${d} 號`).join('、'));
      }
      if (cfg.includeLastDay) {
        parts.push('月底最後一天');
      }
      const prefix = n === 1 ? '每月' : `每 ${n} 個月`;
      return parts.length > 0 ? `${prefix}（${parts.join('、')}）` : prefix;
    }
    case 'yearly_dates': {
      const n = Math.max(1, cfg.intervalYears ?? 1);
      const parts = (cfg.yearDates ?? []).map((p) => `${p.month}/${p.day}`);
      const prefix = n === 1 ? '每年' : `每 ${n} 年`;
      return parts.length > 0 ? `${prefix}（${parts.join('、')}）` : prefix;
    }
    case 'specific_dates': {
      const count = cfg.specificDates?.length ?? 0;
      return `指定 ${count} 個日期`;
    }
    case 'after_completion_days': {
      const n = Math.max(1, cfg.afterCompletionDays ?? 1);
      return `完成後隔 ${n} 天重開`;
    }
    default:
      return RECURRENCE_TYPE_LABELS[rule.recurrenceType];
  }
}
