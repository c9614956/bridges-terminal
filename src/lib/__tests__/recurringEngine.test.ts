import { describe, expect, it } from 'vitest';
import type { RecurringRule } from '../../types/domain';
import {
  computeOccurrenceDeadlineIso,
  generateDueRecurringOrders,
  previewNextOccurrences,
  scheduleAfterCompletionNextRun,
} from '../recurringEngine';
import { evaluateBonusLikes } from '../orderEngine';

function makeRule(partial: Partial<RecurringRule> = {}): RecurringRule {
  return {
    id: 'rule-1',
    personaId: 'p1',
    orderTypeId: 't1',
    title: '測試週期單',
    description: '',
    difficulty: 3,
    isTimed: false,
    autoAccept: false,
    bonusMode: 'none',
    bonusPerDay: 0,
    bonusInitial: 0,
    bonusDecayPerDay: 0,
    recurrenceType: 'daily',
    recurrenceConfig: { intervalDays: 1 },
    overlapPolicy: 'stack',
    endMode: 'never',
    endDate: null,
    maxOccurrences: null,
    generatedCount: 0,
    anchorDate: '2026-12-01',
    lastGeneratedDate: null,
    nextRunDate: '2026-12-01',
    templateAttachments: [],
    isActive: true,
    createdAt: '2026-12-01T00:00:00Z',
    ...partial,
  };
}

describe('Recurring Engine (Wave 3)', () => {
  it('supports every-X-days and every-X-weeks multi-weekday occurrences', () => {
    const every3Days = makeRule({
      recurrenceType: 'daily',
      recurrenceConfig: { intervalDays: 3 },
      anchorDate: '2026-12-10',
    });
    const previewDays = previewNextOccurrences(
      every3Days,
      4,
      new Date('2026-12-10T09:00:00+08:00'),
    );
    expect(previewDays.map((p) => p.releaseDate)).toEqual([
      '2026-12-10',
      '2026-12-13',
      '2026-12-16',
      '2026-12-19',
    ]);

    // Every 2 weeks on Monday (1) and Thursday (4), anchored on Sunday 2026-12-06
    const biweekly = makeRule({
      recurrenceType: 'weekly',
      recurrenceConfig: { intervalWeeks: 2, weekdays: [1, 4] },
      anchorDate: '2026-12-06',
    });
    const previewWeekly = previewNextOccurrences(
      biweekly,
      4,
      new Date('2026-12-06T09:00:00+08:00'),
    );
    expect(previewWeekly.map((p) => p.releaseDate)).toEqual([
      '2026-12-07', // Mon week 0
      '2026-12-10', // Thu week 0
      '2026-12-21', // Mon week 2
      '2026-12-24', // Thu week 2
    ]);
  });

  it('supports monthly multi-days, month-end alignment (31 -> Feb 28/29), and cross-month deadline (21st -> next 8th)', () => {
    const monthly = makeRule({
      recurrenceType: 'monthly_days',
      recurrenceConfig: {
        intervalMonths: 1,
        monthDays: [15, 31],
        includeLastDay: true,
      },
      anchorDate: '2026-01-01',
    });
    const preview = previewNextOccurrences(
      monthly,
      5,
      new Date('2026-01-01T09:00:00+08:00'),
    );
    expect(preview.map((p) => p.releaseDate)).toEqual([
      '2026-01-15',
      '2026-01-31',
      '2026-02-15',
      '2026-02-28',
      '2026-03-15',
    ]);

    // Leap year Feb 29 (2024)
    const leap = previewNextOccurrences(
      { ...monthly, anchorDate: '2024-01-01', nextRunDate: '2024-01-01' },
      4,
      new Date('2024-01-01T09:00:00+08:00'),
    );
    expect(leap.map((p) => p.releaseDate)).toEqual([
      '2024-01-15',
      '2024-01-31',
      '2024-02-15',
      '2024-02-29',
    ]);

    const cardRule = makeRule({
      isTimed: true,
      recurrenceType: 'monthly_days',
      recurrenceConfig: {
        intervalMonths: 1,
        monthDays: [21],
        deadlineMode: 'monthly_fixed_day',
        deadlineMonthOffset: 1,
        deadlineDayOfMonth: 8,
        deadlineTime: '20:00',
      },
      anchorDate: '2026-12-01',
    });
    expect(computeOccurrenceDeadlineIso(cardRule, '2026-12-21')).toBe(
      '2027-01-08T20:00:00+08:00',
    );
  });

  it('supports yearly multi-dates and specific arbitrary dates', () => {
    const yearly = makeRule({
      recurrenceType: 'yearly_dates',
      recurrenceConfig: {
        intervalYears: 1,
        yearDates: [
          { month: 2, day: 29 },
          { month: 5, day: 1 },
        ],
      },
      anchorDate: '2024-01-01',
    });
    expect(
      previewNextOccurrences(yearly, 4, new Date('2024-01-01T09:00:00+08:00')).map(
        (p) => p.releaseDate,
      ),
    ).toEqual(['2024-02-29', '2024-05-01', '2025-02-28', '2025-05-01']);

    const specific = makeRule({
      recurrenceType: 'specific_dates',
      recurrenceConfig: {
        specificDates: ['2026-12-20', '2026-12-15', '2027-01-05', '2026-12-15'],
      },
      anchorDate: '2026-12-10',
    });
    expect(
      previewNextOccurrences(specific, 5, new Date('2026-12-10T09:00:00+08:00')).map(
        (p) => p.releaseDate,
      ),
    ).toEqual(['2026-12-15', '2026-12-20', '2027-01-05']);
  });

  it('catches up missed untimed monthly occurrences after 3 months offline with decayed bonus', () => {
    const untimedBill = makeRule({
      isTimed: false,
      difficulty: 2,
      bonusMode: 'decay_from_release',
      bonusInitial: 80,
      bonusDecayPerDay: 2,
      recurrenceType: 'monthly_days',
      recurrenceConfig: { intervalMonths: 1, monthDays: [10] },
      anchorDate: '2026-09-01',
      overlapPolicy: 'stack',
    });

    // User opens app on 2026-12-12 (3 months later: Oct 10, Nov 10, Dec 10 + Sep 10 = 4 occurrences!)
    const { createdOrders, updatedRules } = generateDueRecurringOrders(
      [untimedBill],
      [],
      1,
      new Date('2026-12-12T10:00:00+08:00'),
    );
    expect(createdOrders.map((o) => o.recurringOccurrenceDate)).toEqual([
      '2026-09-10',
      '2026-10-10',
      '2026-11-10',
      '2026-12-10',
    ]);
    expect(createdOrders.every((o) => o.status === 'available' && o.availableUnread)).toBe(
      true,
    );
    // Dec 10 bonus (2 days elapsed -> 80 - 4 = 76) > Oct 10 bonus (63 days elapsed -> 0)
    const sepBonus = evaluateBonusLikes(createdOrders[0], '2026-12-12T10:00:00+08:00').bonusLikes;
    const decBonus = evaluateBonusLikes(createdOrders[3], '2026-12-12T10:00:00+08:00').bonusLikes;
    expect(sepBonus).toBe(0);
    expect(decBonus).toBe(76);
    expect(updatedRules[0].nextRunDate).toBe('2027-01-10');
  });

  it('respects skip_if_open overlap policy, end conditions, and after_completion_days rescheduling', () => {
    const skipRule = makeRule({
      recurrenceType: 'daily',
      recurrenceConfig: { intervalDays: 1 },
      anchorDate: '2026-12-10',
      overlapPolicy: 'skip_if_open',
      endMode: 'max_occurrences',
      maxOccurrences: 2,
    });

    const firstPass = generateDueRecurringOrders(
      [skipRule],
      [],
      1,
      new Date('2026-12-12T09:00:00+08:00'),
    );
    // Day 1 (12-10) created, days 11 & 12 skipped because 12-10 is still open!
    expect(firstPass.createdOrders).toHaveLength(1);
    expect(firstPass.createdOrders[0].recurringOccurrenceDate).toBe('2026-12-10');
    expect(firstPass.updatedRules[0].generatedCount).toBe(1);

    // After-completion days
    const afterRule = makeRule({
      recurrenceType: 'after_completion_days',
      recurrenceConfig: { afterCompletionDays: 5 },
      anchorDate: '2026-12-01',
      nextRunDate: '2026-12-01',
    });
    const spawned = generateDueRecurringOrders(
      [afterRule],
      [],
      10,
      new Date('2026-12-01T10:00:00+08:00'),
    );
    expect(spawned.createdOrders).toHaveLength(1);
    expect(spawned.updatedRules[0].nextRunDate).toBeNull();

    const rescheduled = scheduleAfterCompletionNextRun(
      spawned.updatedRules[0],
      '2026-12-03T15:00:00+08:00',
    );
    expect(rescheduled.nextRunDate).toBe('2026-12-08');
  });
});
