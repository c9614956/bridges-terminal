import { describe, expect, it } from 'vitest';
import {
  acceptOrder,
  buildCloneDraft,
  completeOrder,
  computePersonaStats,
  createOrderRecord,
  evaluateBonusLikes,
  failOrderManually,
  getBaseLikesForDifficulty,
  reconcileOverdueOrders,
  releaseOrderNow,
  returnOrderToAvailable,
  sortOrders,
  updateOrderRecord,
} from '../orderEngine';
import {
  buildTaiwanDeadlineIso,
  buildTaiwanStartOfDayIso,
  getTaiwanCalendarDayDiff,
  getTaiwanDateString,
} from '../taiwanTime';
import type { LikesLedgerEntry, Order, Persona } from '../../types/domain';

describe('Difficulty & Likes mapping', () => {
  it('maps levels 1 to 10 to exact spec Likes values', () => {
    const expected: Array<[number, number]> = [
      [1, 5],
      [2, 10],
      [3, 20],
      [4, 50],
      [5, 100],
      [6, 200],
      [7, 400],
      [8, 800],
      [9, 1200],
      [10, 1500],
    ];
    for (const [level, likes] of expected) {
      expect(getBaseLikesForDifficulty(level)).toBe(likes);
    }
  });

  it('rejects out-of-range difficulty levels', () => {
    expect(() => getBaseLikesForDifficulty(0)).toThrow();
    expect(() => getBaseLikesForDifficulty(11)).toThrow();
  });
});

describe('Taiwan Time Utilities (Asia/Taipei UTC+8)', () => {
  it('defaults deadline time to 23:59:59+08:00 when time is omitted', () => {
    expect(buildTaiwanDeadlineIso('2026-12-15')).toBe('2026-12-15T23:59:59+08:00');
    expect(buildTaiwanDeadlineIso('2026-12-15', '')).toBe('2026-12-15T23:59:59+08:00');
    expect(buildTaiwanDeadlineIso('2026-12-15', '18:30')).toBe('2026-12-15T18:30:00+08:00');
    expect(buildTaiwanStartOfDayIso('2026-12-15')).toBe('2026-12-15T00:00:00+08:00');
  });

  it('computes calendar day diff in Taiwan timezone across UTC midnight boundary', () => {
    // 2026-12-10T16:30:00Z is 2026-12-11T00:30:00+08:00 in Taiwan
    const fromIso = '2026-12-10T16:30:00Z';
    const toIso = '2026-12-13T23:59:59+08:00';
    expect(getTaiwanDateString(new Date(fromIso))).toBe('2026-12-11');
    expect(getTaiwanCalendarDayDiff(fromIso, toIso)).toBe(2);
  });
});

describe('Order creation, lifecycle & overdue reconciliation', () => {
  const baseTime = new Date('2026-12-11T10:00:00+08:00');

  it('creates timed auto-accept order in accepted state and manual/untimed in available', () => {
    const autoOrder = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '繳納電費',
        description: '自動強制承接',
        difficulty: 4,
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-20',
      },
      1,
      baseTime,
      'o-auto',
    );
    expect(autoOrder.status).toBe('accepted');
    expect(autoOrder.acceptedAt).toBe(baseTime.toISOString());
    expect(autoOrder.baseLikes).toBe(50);
    expect(autoOrder.deadlineAt).toBe('2026-12-20T23:59:59+08:00');

    const manualTimed = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '搶購活動票',
        description: '手動選擇接單',
        difficulty: 3,
        isTimed: true,
        autoAccept: false,
        deadlineDate: '2026-12-15',
        deadlineTime: '12:00',
      },
      2,
      baseTime,
      'o-manual',
    );
    expect(manualTimed.status).toBe('available');
    expect(manualTimed.acceptedAt).toBeNull();

    const untimed = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '整理書桌',
        description: '',
        difficulty: 1,
        isTimed: false,
        autoAccept: true,
      },
      3,
      baseTime,
      'o-untimed',
    );
    expect(untimed.status).toBe('available');
    expect(untimed.autoAccept).toBe(false);
    expect(untimed.deadlineAt).toBeNull();
  });

  it('creates future scheduled order (even with autoAccept) in scheduled state and releases on time', () => {
    const scheduledAuto = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '參加婚禮前準備紅包',
        description: '',
        difficulty: 5,
        isTimed: true,
        autoAccept: true,
        releaseDate: '2026-12-20',
        deadlineDate: '2026-12-25',
      },
      1,
      baseTime,
      'o-sched',
    );
    expect(scheduledAuto.status).toBe('scheduled');
    expect(scheduledAuto.acceptedAt).toBeNull();
    expect(scheduledAuto.releaseAt).toBe('2026-12-20T00:00:00+08:00');

    // Before releaseAt -> stays scheduled
    const beforeRelease = reconcileOverdueOrders(
      [scheduledAuto],
      new Date('2026-12-19T23:59:00+08:00'),
    );
    expect(beforeRelease.orders[0].status).toBe('scheduled');

    // On releaseAt -> autoAccept promotes directly to accepted
    const onRelease = reconcileOverdueOrders(
      [scheduledAuto],
      new Date('2026-12-20T00:05:00+08:00'),
    );
    expect(onRelease.changedIds).toEqual(['o-sched']);
    expect(onRelease.orders[0].status).toBe('accepted');
    expect(onRelease.orders[0].acceptedAt).toBe('2026-12-20T00:00:00+08:00');
  });

  it('validates that deadline must be after release date', () => {
    expect(() =>
      createOrderRecord(
        {
          personaId: 'p1',
          orderTypeId: 't1',
          title: '錯誤區間訂單',
          description: '',
          difficulty: 2,
          isTimed: true,
          autoAccept: false,
          releaseDate: '2026-12-20',
          deadlineDate: '2026-12-18',
        },
        1,
        baseTime,
      ),
    ).toThrow(/晚於釋出日期/);
  });

  it('transitions overdue available -> expired and accepted -> failed without re-accepting returned orders', () => {
    const availableTimed = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '限時未接單',
        description: '',
        difficulty: 2,
        isTimed: true,
        autoAccept: false,
        deadlineDate: '2026-12-11',
        deadlineTime: '18:00',
      },
      1,
      baseTime,
      'o-1',
    );

    const autoAcceptedTimed = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '限時已接單',
        description: '',
        difficulty: 5,
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-11',
        deadlineTime: '18:00',
      },
      2,
      baseTime,
      'o-2',
    );

    const returnedAutoOrder = returnOrderToAvailable(
      createOrderRecord(
        {
          personaId: 'p1',
          orderTypeId: 't1',
          title: '退回的強制單',
          description: '',
          difficulty: 2,
          isTimed: true,
          autoAccept: true,
          deadlineDate: '2026-12-15',
        },
        3,
        baseTime,
        'o-3',
      ),
    );
    expect(returnedAutoOrder.status).toBe('available');

    const untimedOrder = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '無限時單',
        description: '',
        difficulty: 3,
        isTimed: false,
        autoAccept: false,
      },
      4,
      baseTime,
      'o-4',
    );

    const afterDeadline = new Date('2026-12-11T18:05:00+08:00');
    const reconciled = reconcileOverdueOrders(
      [availableTimed, autoAcceptedTimed, returnedAutoOrder, untimedOrder],
      afterDeadline,
    );

    expect(reconciled.changedIds).toEqual(['o-1', 'o-2']);
    expect(reconciled.orders[0].status).toBe('expired');
    expect(reconciled.orders[0].endedAt).toBe('2026-12-11T18:00:00+08:00');
    expect(reconciled.orders[1].status).toBe('failed');
    expect(reconciled.orders[1].endedAt).toBe('2026-12-11T18:00:00+08:00');
    expect(reconciled.orders[2].status).toBe('available');
    expect(reconciled.orders[3].status).toBe('available');
  });

  it('supports edit order, immediate manual release, return, manual fail, complete, and clone draft', () => {
    const scheduled = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '未來單初始標題',
        description: '舊描述',
        difficulty: 4,
        isTimed: false,
        autoAccept: false,
        releaseDate: '2026-12-20',
      },
      9,
      baseTime,
      'o-9',
    );
    expect(scheduled.status).toBe('scheduled');

    const editedScheduled = updateOrderRecord(
      scheduled,
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '未來單修改後標題',
        description: '新描述',
        difficulty: 6,
        isTimed: true,
        autoAccept: false,
        releaseDate: '2026-12-20',
        deadlineDate: '2026-12-25',
        bonusMode: 'early_per_day',
        bonusPerDay: 20,
      },
      baseTime,
    );
    expect(editedScheduled.title).toBe('未來單修改後標題');
    expect(editedScheduled.baseLikes).toBe(200);
    expect(editedScheduled.status).toBe('scheduled');
    expect(editedScheduled.bonusMode).toBe('early_per_day');
    expect(editedScheduled.bonusPerDay).toBe(20);

    const releasedNow = releaseOrderNow(editedScheduled, baseTime);
    expect(releasedNow.status).toBe('available');

    const accepted = acceptOrder(releasedNow, new Date('2026-12-11T11:00:00+08:00'));
    expect(accepted.status).toBe('accepted');

    const returned = returnOrderToAvailable(accepted);
    expect(returned.status).toBe('available');
    expect(returned.acceptedAt).toBeNull();

    const reAccepted = acceptOrder(returned, new Date('2026-12-11T12:00:00+08:00'));
    // Complete on 2026-12-23 vs deadline 2026-12-25 => 2 early calendar days => +40 bonus
    const doneTime = new Date('2026-12-23T09:00:00+08:00');
    const { order: completed, ledgerEntry } = completeOrder(reAccepted, doneTime);

    expect(completed.status).toBe('completed');
    expect(completed.awardedBaseLikes).toBe(200);
    expect(completed.awardedBonusLikes).toBe(40);
    expect(ledgerEntry.baseLikes).toBe(200);
    expect(ledgerEntry.bonusLikes).toBe(40);
    expect(ledgerEntry.totalLikes).toBe(240);

    expect(() =>
      updateOrderRecord(completed, {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '不可改',
        description: '',
        difficulty: 1,
        isTimed: false,
        autoAccept: false,
      }),
    ).toThrow();

    const manualFailOrder = failOrderManually(reAccepted, doneTime);
    expect(manualFailOrder.status).toBe('failed');
    expect(manualFailOrder.endedAt).toBe(doneTime.toISOString());

    const draft = buildCloneDraft(manualFailOrder);
    expect(draft.title).toBe('未來單修改後標題');
    expect(draft.difficulty).toBe(6);
    expect(draft.bonusMode).toBe('early_per_day');
    expect(draft.bonusPerDay).toBe(20);
    expect(draft.clonedFromOrderId).toBe('o-9');
    expect(draft.releaseDate).toBe('');
    expect(draft.deadlineDate).toBe('');
    expect(draft.deadlineTime).toBe('');
  });
});

describe('Bonus Likes Engine (Taiwan calendar dates, floor 0, protect base likes)', () => {
  const baseTime = new Date('2026-12-10T09:00:00+08:00');

  it('computes early_per_day using Taiwan calendar days (even 23:50 before midnight counts 1 day)', () => {
    const order = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '提早完成任務',
        description: '',
        difficulty: 4, // 50 base
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-15',
        deadlineTime: '18:00',
        bonusMode: 'early_per_day',
        bonusPerDay: 30,
      },
      1,
      baseTime,
    );

    // Completed at 2026-12-13 23:55+08:00 => 2 Taiwan calendar days before 2026-12-15
    const evalEarly = evaluateBonusLikes(order, '2026-12-13T23:55:00+08:00');
    expect(evalEarly.bonusLikes).toBe(60);

    // Completed on deadline date 2026-12-15 01:00+08:00 => 0 early days
    const evalSameDay = evaluateBonusLikes(order, '2026-12-15T01:00:00+08:00');
    expect(evalSameDay.bonusLikes).toBe(0);
  });

  it('computes decay_from_release with N on day 1, N - k*A thereafter, floored at 0 without hurting base likes', () => {
    const order = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '遞減獎勵任務',
        description: '',
        difficulty: 5, // 100 base
        isTimed: false,
        autoAccept: false,
        bonusMode: 'decay_from_release',
        bonusInitial: 50,
        bonusDecayPerDay: 15,
      },
      2,
      baseTime,
    );

    // Day 1 (2026-12-10) -> full 50
    expect(evaluateBonusLikes(order, '2026-12-10T22:00:00+08:00').bonusLikes).toBe(50);
    // Day 2 (2026-12-11) -> 50 - 15 = 35
    expect(evaluateBonusLikes(order, '2026-12-11T08:00:00+08:00').bonusLikes).toBe(35);
    // Day 4 (2026-12-13, elapsed=3) -> 50 - 45 = 5
    expect(evaluateBonusLikes(order, '2026-12-13T10:00:00+08:00').bonusLikes).toBe(5);
    // Day 10 (2026-12-19, elapsed=9) -> floored at 0 (no negative)
    expect(evaluateBonusLikes(order, '2026-12-19T10:00:00+08:00').bonusLikes).toBe(0);

    const accepted = acceptOrder(order, baseTime);
    const { ledgerEntry } = completeOrder(accepted, new Date('2026-12-19T10:00:00+08:00'));
    expect(ledgerEntry.baseLikes).toBe(100);
    expect(ledgerEntry.bonusLikes).toBe(0);
    expect(ledgerEntry.totalLikes).toBe(100);
  });
});

describe('Sorting & Persona Statistics', () => {
  const makeOrder = (partial: Partial<Order> & { id: string }): Order => ({
    orderCode: 'ORD-001',
    personaId: 'p1',
    orderTypeId: 't1',
    title: 'Task',
    description: '',
    difficulty: 5,
    baseLikes: 100,
    status: 'available',
    isTimed: false,
    autoAccept: false,
    createdAt: '2026-12-10T10:00:00Z',
    releaseAt: null,
    deadlineAt: null,
    acceptedAt: null,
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
    clonedFromOrderId: null,
    currentVersion: 1,
    ...partial,
  });

  it('sorts orders by createdAt, endTime (nulls last), and difficulty in asc/desc', () => {
    const o1 = makeOrder({
      id: '1',
      difficulty: 8,
      createdAt: '2026-12-01T10:00:00Z',
      deadlineAt: '2026-12-20T23:59:59+08:00',
      isTimed: true,
    });
    const o2 = makeOrder({
      id: '2',
      difficulty: 2,
      createdAt: '2026-12-03T10:00:00Z',
      deadlineAt: null,
      endedAt: null,
      isTimed: false,
    });
    const o3 = makeOrder({
      id: '3',
      difficulty: 5,
      createdAt: '2026-12-02T10:00:00Z',
      deadlineAt: '2026-12-12T23:59:59+08:00',
      isTimed: true,
    });

    expect(sortOrders([o1, o2, o3], 'createdAt', 'asc').map((o) => o.id)).toEqual(['1', '3', '2']);
    expect(sortOrders([o1, o2, o3], 'createdAt', 'desc').map((o) => o.id)).toEqual(['2', '3', '1']);
    expect(sortOrders([o1, o2, o3], 'difficulty', 'asc').map((o) => o.id)).toEqual(['2', '3', '1']);
    expect(sortOrders([o1, o2, o3], 'difficulty', 'desc').map((o) => o.id)).toEqual(['1', '3', '2']);
    expect(sortOrders([o1, o2, o3], 'endTime', 'asc').map((o) => o.id)).toEqual(['3', '1', '2']);
    expect(sortOrders([o1, o2, o3], 'endTime', 'desc').map((o) => o.id)).toEqual(['1', '3', '2']);
  });

  it('computes per-persona counts (including scheduled) and separated base/bonus likes given', () => {
    const personas: Persona[] = [
      {
        id: 'p1',
        unitId: 'u1',
        name: '蝦皮賣家',
        description: '',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ];
    const orders: Order[] = [
      makeOrder({ id: 'o0', personaId: 'p1', status: 'scheduled' }),
      makeOrder({ id: 'o1', personaId: 'p1', status: 'available' }),
      makeOrder({ id: 'o2', personaId: 'p1', status: 'completed' }),
      makeOrder({ id: 'o3', personaId: 'p1', status: 'failed' }),
    ];
    const ledger: LikesLedgerEntry[] = [
      {
        id: 'l1',
        orderId: 'o2',
        personaId: 'p1',
        baseLikes: 100,
        bonusLikes: 20,
        totalLikes: 120,
        awardedAt: '2026-12-10T00:00:00Z',
      },
    ];

    const stats = computePersonaStats(personas, orders, ledger);
    expect(stats['p1'].counts.scheduled).toBe(1);
    expect(stats['p1'].counts.available).toBe(1);
    expect(stats['p1'].counts.completed).toBe(1);
    expect(stats['p1'].counts.failed).toBe(1);
    expect(stats['p1'].baseLikesGiven).toBe(100);
    expect(stats['p1'].bonusLikesGiven).toBe(20);
    expect(stats['p1'].totalLikesGiven).toBe(120);
  });
});
