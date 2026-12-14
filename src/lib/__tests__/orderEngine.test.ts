import { describe, expect, it } from 'vitest';
import {
  acceptOrder,
  buildCloneDraft,
  cancelOrder,
  compareUnitNamesZhuyin,
  completeOrder,
  computeDecayZeroDays,
  computePersonaStats,
  computeSeriesCompletionBonus,
  computeSeriesSummary,
  createAppendedSeriesOrder,
  createOrderRecord,
  createSeriesRecords,
  evaluateBonusLikes,
  failOrderManually,
  getBaseLikesForDifficulty,
  getSoftDeleteRemainingLabel,
  groupOrdersByUnit,
  isOrderSoftDeleted,
  isSoftDeleteExpired,
  markOrderAcceptedRead,
  markOrderRead,
  pauseOrder,
  reconcileOverdueOrders,
  releaseOrderNow,
  reopenCompletedOrder,
  restoreFailedOrCancelledOrder,
  resumePausedOrder,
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
import type { LikesLedgerEntry, Order, Persona, Unit } from '../../types/domain';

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
    seriesBonusLikes: 0,
    seriesId: null,
    seriesPosition: null,
    releaseNextOnFailOrExpire: false,
    recurringRuleId: null,
    recurringOccurrenceDate: null,
    clonedFromOrderId: null,
    currentVersion: 1,
    availableUnread: false,
    acceptedUnread: false,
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

  it('compares unit names ASCII-first then Traditional Chinese Zhuyin', () => {
    const sample = [
      '蝦皮經營團隊',
      '家人',
      'CBG 研發團隊',
      'CBG 行銷團隊',
      'Alpha 專案',
      '2號倉庫',
      '10號倉庫',
      '幫手',
      '朋友',
      '阿公',
    ];
    expect([...sample].sort(compareUnitNamesZhuyin)).toEqual([
      '2號倉庫',
      '10號倉庫',
      'Alpha 專案',
      'CBG 行銷團隊',
      'CBG 研發團隊',
      '幫手',
      '朋友',
      '家人',
      '蝦皮經營團隊',
      '阿公',
    ]);
  });

  it('groups by unit in A->Z / Z->A (Zhuyin) while always sorting orders inside each unit LV low->high', () => {
    const units: Unit[] = [
      { id: 'u-family', name: '家人', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'u-cbg', name: 'CBG 研發團隊', createdAt: '2026-12-01T00:00:00Z' },
      { id: 'u-shopee', name: '蝦皮經營團隊', createdAt: '2026-12-01T00:00:00Z' },
    ];
    const personas: Persona[] = [
      {
        id: 'p-family',
        unitId: 'u-family',
        name: '管家',
        title: '',
        description: '',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'p-cbg',
        unitId: 'u-cbg',
        name: '工程師',
        title: '',
        description: '',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'p-shopee',
        unitId: 'u-shopee',
        name: '店長',
        title: '',
        description: '',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'p-orphan',
        unitId: 'u-missing',
        name: '孤立分身',
        title: '',
        description: '',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00Z',
      },
    ];
    const oFamHigh = makeOrder({
      id: 'fam-8',
      orderCode: 'ORD-001',
      personaId: 'p-family',
      difficulty: 8,
      createdAt: '2026-12-05T10:00:00Z',
    });
    const oFamLowOld = makeOrder({
      id: 'fam-2-old',
      orderCode: 'ORD-002',
      personaId: 'p-family',
      difficulty: 2,
      createdAt: '2026-12-01T10:00:00Z',
    });
    const oFamLowNew = makeOrder({
      id: 'fam-2-new',
      orderCode: 'ORD-003',
      personaId: 'p-family',
      difficulty: 2,
      createdAt: '2026-12-06T10:00:00Z',
    });
    const oCbg = makeOrder({
      id: 'cbg-4',
      orderCode: 'ORD-004',
      personaId: 'p-cbg',
      difficulty: 4,
      createdAt: '2026-12-02T10:00:00Z',
    });
    const oShopeeLow = makeOrder({
      id: 'shp-1',
      orderCode: 'ORD-005',
      personaId: 'p-shopee',
      difficulty: 1,
      createdAt: '2026-12-03T10:00:00Z',
    });
    const oShopeeHigh = makeOrder({
      id: 'shp-9',
      orderCode: 'ORD-006',
      personaId: 'p-shopee',
      difficulty: 9,
      createdAt: '2026-12-04T10:00:00Z',
    });
    const oOrphan = makeOrder({
      id: 'orp-3',
      orderCode: 'ORD-007',
      personaId: 'p-orphan',
      difficulty: 3,
      createdAt: '2026-12-07T10:00:00Z',
    });

    const all = [oFamHigh, oShopeeHigh, oOrphan, oFamLowOld, oCbg, oFamLowNew, oShopeeLow];

    const ascGroups = groupOrdersByUnit(all, personas, units, 'asc');
    expect(ascGroups.map((g) => g.unitName)).toEqual([
      'CBG 研發團隊',
      '家人',
      '蝦皮經營團隊',
      '未分類',
    ]);
    // Inside each group: LV low->high, tie breaks newest createdAt first
    expect(ascGroups[1].orders.map((o) => o.id)).toEqual([
      'fam-2-new',
      'fam-2-old',
      'fam-8',
    ]);
    expect(ascGroups[2].orders.map((o) => o.id)).toEqual(['shp-1', 'shp-9']);

    const descGroups = groupOrdersByUnit(all, personas, units, 'desc');
    // Unassigned remains last even when unit names are Z -> A
    expect(descGroups.map((g) => g.unitName)).toEqual([
      '蝦皮經營團隊',
      '家人',
      'CBG 研發團隊',
      '未分類',
    ]);
    // Inside each group stays LV low->high regardless of desc direction
    expect(descGroups[0].orders.map((o) => o.id)).toEqual(['shp-1', 'shp-9']);
    expect(descGroups[1].orders.map((o) => o.id)).toEqual([
      'fam-2-new',
      'fam-2-old',
      'fam-8',
    ]);

    expect(
      sortOrders(all, 'unit', 'asc', { personas, units }).map((o) => o.id),
    ).toEqual(ascGroups.flatMap((g) => g.orders).map((o) => o.id));
    expect(
      sortOrders(all, 'unit', 'desc', { personas, units }).map((o) => o.id),
    ).toEqual(descGroups.flatMap((g) => g.orders).map((o) => o.id));
  });

  it('computes per-persona counts (including scheduled) and separated base/bonus likes given', () => {
    const personas: Persona[] = [
      {
        id: 'p1',
        unitId: 'u1',
        name: '蝦皮賣家',
        title: '店長',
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
        seriesBonusLikes: 0,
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

describe('Wave 2: Reopen Completed Orders & Series Orders Engine', () => {
  const baseNow = new Date('2026-12-10T10:00:00+08:00');

  it('reopenCompletedOrder reverts completed order back to accepted and rejects overdue timed orders', () => {
    const timed = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '限時結案單',
        description: '',
        difficulty: 4,
        isTimed: true,
        autoAccept: false,
        deadlineDate: '2026-12-12',
      },
      1,
      baseNow,
    );
    const { order: completed } = completeOrder(
      acceptOrder(timed, baseNow),
      new Date('2026-12-10T12:00:00+08:00'),
    );
    expect(completed.awardedBaseLikes).toBe(50);

    const reopened = reopenCompletedOrder(
      completed,
      new Date('2026-12-11T09:00:00+08:00'),
    );
    expect(reopened.status).toBe('accepted');
    expect(reopened.endedAt).toBeNull();
    expect(reopened.awardedBaseLikes).toBe(0);
    expect(reopened.awardedBonusLikes).toBe(0);

    expect(() =>
      reopenCompletedOrder(completed, new Date('2026-12-13T01:00:00+08:00')),
    ).toThrow(/截止時間/);
  });

  it('createSeriesRecords sets step 1 active and steps 2+ scheduled, and unlocks step 2 upon completion + releaseDate', () => {
    const { series, orders } = createSeriesRecords(
      {
        personaId: 'p1',
        title: '開店籌備系列',
        description: '依序完成步驟',
        steps: [
          {
            orderTypeId: 't1',
            title: '步驟一：註冊賣場',
            description: '',
            difficulty: 3,
            isTimed: false,
            autoAccept: false,
            releaseNextOnFailOrExpire: false,
          },
          {
            orderTypeId: 't1',
            title: '步驟二：上架商品',
            description: '',
            difficulty: 5,
            isTimed: false,
            autoAccept: false,
            releaseDate: '2026-12-15',
            bonusMode: 'decay_from_release',
            bonusInitial: 40,
            bonusDecayPerDay: 10,
            releaseNextOnFailOrExpire: false,
          },
          {
            orderTypeId: 't1',
            title: '步驟三：開幕促銷',
            description: '',
            difficulty: 6,
            isTimed: true,
            autoAccept: true,
            deadlineDate: '2026-12-20',
            releaseNextOnFailOrExpire: false,
          },
        ],
      },
      10,
      baseNow,
    );

    expect(orders.map((o) => o.orderCode)).toEqual(['ORD-010', 'ORD-011', 'ORD-012']);
    expect(orders[0].status).toBe('available');
    expect(orders[1].status).toBe('scheduled');
    expect(orders[2].status).toBe('scheduled');

    // Step 1 untimed, Step 3 timed => whole series is a timed series
    const summary = computeSeriesSummary(series, orders);
    expect(summary.isTimedSeries).toBe(true);
    expect(summary.finalDeadlineStepPosition).toBe(3);
    expect(summary.finalDeadlineAt).toBe(buildTaiwanDeadlineIso('2026-12-20'));

    // Complete step 1 before step 2 releaseDate (2026-12-15) -> step 2 remains scheduled
    const accepted1 = acceptOrder(orders[0], baseNow);
    const { order: done1 } = completeOrder(accepted1, new Date('2026-12-12T10:00:00+08:00'));
    const recBeforeRelease = reconcileOverdueOrders(
      [done1, orders[1], orders[2]],
      new Date('2026-12-12T10:05:00+08:00'),
    );
    expect(recBeforeRelease.orders[1].status).toBe('scheduled');

    // Reach releaseDate 2026-12-15 -> step 2 unlocks cleanly, step 3 stays scheduled
    const recOnRelease = reconcileOverdueOrders(
      recBeforeRelease.orders,
      new Date('2026-12-15T01:00:00+08:00'),
    );
    expect(recOnRelease.orders[1].status).toBe('available');
    expect(recOnRelease.orders[2].status).toBe('scheduled');

    // Complete step 2 -> step 3 unlocks immediately and autoAccept triggers!
    const accepted2 = acceptOrder(recOnRelease.orders[1], new Date('2026-12-15T10:00:00+08:00'));
    const { order: done2 } = completeOrder(accepted2, new Date('2026-12-15T12:00:00+08:00'));
    const recStep3 = reconcileOverdueOrders(
      [recOnRelease.orders[0], done2, recOnRelease.orders[2]],
      new Date('2026-12-15T12:01:00+08:00'),
    );
    expect(recStep3.orders[2].status).toBe('accepted');
    expect(recStep3.orders[2].releaseAt).toBeTruthy();
  });

  it('respects releaseNextOnFailOrExpire flag when a series order fails or auto-expires', () => {
    const { orders: blockingOrders } = createSeriesRecords(
      {
        personaId: 'p1',
        title: '嚴格前置系列',
        description: '',
        steps: [
          {
            orderTypeId: 't1',
            title: '前單（失敗則阻擋）',
            description: '',
            difficulty: 2,
            isTimed: true,
            autoAccept: false,
            deadlineDate: '2026-12-11',
            releaseNextOnFailOrExpire: false,
          },
          {
            orderTypeId: 't1',
            title: '後單',
            description: '',
            difficulty: 2,
            isTimed: false,
            autoAccept: false,
            releaseNextOnFailOrExpire: false,
          },
        ],
      },
      1,
      baseNow,
    );

    const { orders: passingOrders } = createSeriesRecords(
      {
        personaId: 'p1',
        title: '容錯續放系列',
        description: '',
        steps: [
          {
            orderTypeId: 't1',
            title: '前單（失敗仍續放）',
            description: '',
            difficulty: 2,
            isTimed: true,
            autoAccept: true,
            deadlineDate: '2026-12-11',
            releaseNextOnFailOrExpire: true,
          },
          {
            orderTypeId: 't1',
            title: '後單（含遞減獎勵）',
            description: '',
            difficulty: 2,
            isTimed: false,
            autoAccept: false,
            bonusMode: 'decay_from_release',
            bonusInitial: 30,
            bonusDecayPerDay: 5,
            releaseNextOnFailOrExpire: false,
          },
        ],
      },
      10,
      baseNow,
    );

    // Blocking series auto-expires step 1 -> step 2 stays scheduled
    const recBlock = reconcileOverdueOrders(
      blockingOrders,
      new Date('2026-12-12T01:00:00+08:00'),
    );
    expect(recBlock.orders[0].status).toBe('expired');
    expect(recBlock.orders[1].status).toBe('scheduled');

    // Manual fail on容錯系列 unlocks step 2 and stamps releaseAt for decay_from_release
    const failed = failOrderManually(passingOrders[0], new Date('2026-12-11T10:00:00+08:00'));
    const recPass = reconcileOverdueOrders(
      [failed, passingOrders[1]],
      new Date('2026-12-11T10:01:00+08:00'),
    );
    expect(recPass.orders[1].status).toBe('available');
    expect(recPass.orders[1].releaseAt).toBe('2026-12-11T02:01:00.000Z');
  });

  it('createAppendedSeriesOrder appends to end and only unlocks if prior last order is already satisfied', () => {
    const { series, orders } = createSeriesRecords(
      {
        personaId: 'p1',
        title: '動態追加測試',
        description: '',
        steps: [
          {
            orderTypeId: 't1',
            title: '第一步',
            description: '',
            difficulty: 2,
            isTimed: false,
            autoAccept: false,
            releaseNextOnFailOrExpire: false,
          },
        ],
      },
      1,
      baseNow,
    );

    // Step 1 still available -> appended step 2 must stay scheduled
    const appendedLocked = createAppendedSeriesOrder(
      series,
      orders,
      {
        orderTypeId: 't1',
        title: '第二步',
        description: '',
        difficulty: 3,
        isTimed: false,
        autoAccept: false,
        releaseNextOnFailOrExpire: false,
      },
      2,
      baseNow,
    );
    expect(appendedLocked.seriesPosition).toBe(2);
    expect(appendedLocked.status).toBe('scheduled');

    // Complete step 1 & step 2 -> appended step 3 unlocks immediately as available
    const done1 = completeOrder(acceptOrder(orders[0], baseNow), baseNow).order;
    const done2 = completeOrder(
      acceptOrder({ ...appendedLocked, status: 'available' }, baseNow),
      baseNow,
    ).order;
    const appendedUnlocked = createAppendedSeriesOrder(
      series,
      [done1, done2],
      {
        orderTypeId: 't1',
        title: '第三步',
        description: '',
        difficulty: 4,
        isTimed: false,
        autoAccept: false,
        releaseNextOnFailOrExpire: false,
      },
      3,
      baseNow,
    );
    expect(appendedUnlocked.seriesPosition).toBe(3);
    expect(appendedUnlocked.status).toBe('available');
  });

  it('promotes available order to accepted with acceptedUnread when edited to autoAccept', () => {
    const manualOrder = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '手動轉強制測試單',
        description: '',
        difficulty: 3,
        isTimed: false,
        autoAccept: false,
      },
      101,
      baseNow,
    );
    expect(manualOrder.status).toBe('available');
    expect(manualOrder.acceptedUnread).toBe(false);

    const editNow = new Date('2026-12-10T11:30:00+08:00');
    const promoted = updateOrderRecord(
      manualOrder,
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '手動轉強制測試單',
        description: '改為限時自動接',
        difficulty: 3,
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-18',
      },
      editNow,
    );
    expect(promoted.status).toBe('accepted');
    expect(promoted.acceptedAt).toBe(editNow.toISOString());
    expect(promoted.acceptedUnread).toBe(true);

    // Subsequent edits preserve read state once dismissed
    const readOrder = markOrderAcceptedRead(promoted);
    expect(readOrder.acceptedUnread).toBe(false);
    const editedAgain = updateOrderRecord(
      readOrder,
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '手動轉強制測試單（微調）',
        description: '保留已讀狀態',
        difficulty: 3,
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-18',
      },
      editNow,
    );
    expect(editedAgain.status).toBe('accepted');
    expect(editedAgain.acceptedUnread).toBe(false);
  });

  it('tracks acceptedUnread across manual accept, releaseNow, reopen, and dismissal', () => {
    const availableOrder = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '手動承接紅點測試',
        description: '',
        difficulty: 2,
        isTimed: false,
        autoAccept: false,
      },
      102,
      baseNow,
    );
    const accepted = acceptOrder(availableOrder, baseNow);
    expect(accepted.acceptedUnread).toBe(true);

    const read = markOrderAcceptedRead(accepted);
    expect(read.acceptedUnread).toBe(false);
    expect(markOrderAcceptedRead(read)).toBe(read);

    const scheduledAuto = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '未來強制單釋出測試',
        description: '',
        difficulty: 2,
        isTimed: true,
        autoAccept: true,
        releaseDate: '2026-12-20',
        deadlineDate: '2026-12-25',
      },
      103,
      baseNow,
    );
    expect(scheduledAuto.acceptedUnread).toBe(false);
    const releasedAuto = releaseOrderNow(scheduledAuto, baseNow);
    expect(releasedAuto.status).toBe('accepted');
    expect(releasedAuto.acceptedUnread).toBe(true);

    const completed = completeOrder(releasedAuto, baseNow).order;
    expect(completed.acceptedUnread).toBe(false);

    const reopened = reopenCompletedOrder(completed, baseNow);
    expect(reopened.status).toBe('accepted');
    expect(reopened.acceptedUnread).toBe(true);
  });

  it('clears acceptedUnread on returnToAvailable, failOrderManually, and overdue fail', () => {
    const timedAuto = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '狀態結束清除紅點',
        description: '',
        difficulty: 2,
        isTimed: true,
        autoAccept: true,
        deadlineDate: '2026-12-12',
      },
      104,
      baseNow,
    );
    expect(timedAuto.acceptedUnread).toBe(true);
    expect(returnOrderToAvailable(timedAuto).acceptedUnread).toBe(false);
    expect(failOrderManually(timedAuto, baseNow).acceptedUnread).toBe(false);

    const rec = reconcileOverdueOrders([timedAuto], new Date('2026-12-13T01:00:00+08:00'));
    expect(rec.orders[0].status).toBe('failed');
    expect(rec.orders[0].acceptedUnread).toBe(false);
    expect(rec.orders[0].availableUnread).toBe(false);
  });
});

describe('Wave 3: Weighted Series Bonus, Decay-Zero, Paused/Cancelled & Unread', () => {
  const baseNow = new Date('2026-12-10T10:00:00+08:00');

  it('computes decay-zero calendar days accurately', () => {
    expect(computeDecayZeroDays(100, 20)).toBe(5);
    expect(computeDecayZeroDays(50, 20)).toBe(3);
    expect(computeDecayZeroDays(50, 0)).toBeNull();
    expect(computeDecayZeroDays(0, 10)).toBeNull();
  });

  it('computes difficulty-weighted series completion bonus matching exact user formula (600/15 = 40%)', () => {
    const { series, orders } = createSeriesRecords(
      {
        personaId: 'p1',
        title: '加權獎金系列測試',
        description: '',
        completionBonusBase: 200,
        completionBonusScaled: 500,
        steps: [
          // Step 1: LV5, max bonus 50 -> earned 25 (50%)
          {
            orderTypeId: 't1',
            title: '步驟一（LV5，額外50）',
            description: '',
            difficulty: 5,
            isTimed: false,
            autoAccept: false,
            bonusMode: 'decay_from_release',
            bonusInitial: 50,
            bonusDecayPerDay: 25,
            releaseNextOnFailOrExpire: false,
          },
          // Step 2: LV2, max bonus 20 -> earned 15 (75%)
          {
            orderTypeId: 't1',
            title: '步驟二（LV2，額外20）',
            description: '',
            difficulty: 2,
            isTimed: false,
            autoAccept: false,
            bonusMode: 'decay_from_release',
            bonusInitial: 20,
            bonusDecayPerDay: 5,
            releaseNextOnFailOrExpire: false,
          },
          // Step 3: LV8, max bonus 200 -> earned 50 (25%)
          {
            orderTypeId: 't1',
            title: '步驟三（LV8，額外200）',
            description: '',
            difficulty: 8,
            isTimed: false,
            autoAccept: false,
            bonusMode: 'decay_from_release',
            bonusInitial: 200,
            bonusDecayPerDay: 50,
            releaseNextOnFailOrExpire: false,
          },
          // Step 4: No extra bonus -> ignored in weight denominator
          {
            orderTypeId: 't1',
            title: '步驟四（無額外讚）',
            description: '',
            difficulty: 9,
            isTimed: false,
            autoAccept: false,
            releaseNextOnFailOrExpire: false,
          },
        ],
      },
      1,
      baseNow,
    );

    const simulatedOrders: Order[] = orders.map((o, idx) => ({
      ...o,
      status: 'completed',
      awardedBaseLikes: o.baseLikes,
      awardedBonusLikes: idx === 0 ? 25 : idx === 1 ? 15 : idx === 2 ? 50 : 0,
    }));

    const res = computeSeriesCompletionBonus(series, simulatedOrders);
    expect(res.hasBonusSteps).toBe(true);
    expect(res.eligibleOrderCount).toBe(3);
    expect(res.totalDifficultyWeight).toBe(15);
    expect(res.weightedRatio).toBeCloseTo(0.4, 6);
    expect(res.basePart).toBe(200);
    expect(res.scaledPart).toBe(200); // 500 * 0.4
    expect(res.totalSeriesBonus).toBe(400);
    expect(res.summary).toContain('40%');
  });

  it('enforces MAX_SERIES_STEPS (20) limit on creation and append', () => {
    const twentySteps = Array.from({ length: 20 }, (_, i) => ({
      orderTypeId: 't1',
      title: `步驟 ${i + 1}`,
      description: '',
      difficulty: 2,
      isTimed: false,
      autoAccept: false,
      releaseNextOnFailOrExpire: false,
    }));
    const { series, orders } = createSeriesRecords(
      { personaId: 'p1', title: '二十步系列', description: '', steps: twentySteps },
      1,
      baseNow,
    );
    expect(orders).toHaveLength(20);
    expect(() =>
      createAppendedSeriesOrder(
        series,
        orders,
        {
          orderTypeId: 't1',
          title: '第二十一步',
          description: '',
          difficulty: 2,
          isTimed: false,
          autoAccept: false,
          releaseNextOnFailOrExpire: false,
        },
        21,
        baseNow,
      ),
    ).toThrow(/20/);

    expect(() =>
      createSeriesRecords(
        {
          personaId: 'p1',
          title: '超過二十步',
          description: '',
          steps: [...twentySteps, { ...twentySteps[0], title: '21' }],
        },
        1,
        baseNow,
      ),
    ).toThrow(/20/);
  });

  it('handles pause/resume, cancel/restore, availableUnread, and markOrderRead', () => {
    const available = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: '待承接未讀測試',
        description: '',
        difficulty: 3,
        isTimed: true,
        autoAccept: false,
        deadlineDate: '2026-12-15',
      },
      10,
      baseNow,
    );
    expect(available.availableUnread).toBe(true);
    const readAvail = markOrderRead(available);
    expect(readAvail.availableUnread).toBe(false);

    const paused = pauseOrder(readAvail);
    expect(paused.status).toBe('paused');
    expect(paused.availableUnread).toBe(false);

    const resumed = resumePausedOrder(paused, baseNow);
    expect(resumed.status).toBe('available');
    expect(resumed.availableUnread).toBe(true);

    // Re-pause then cancel and restore -> available with unread
    const pausedAgain = pauseOrder(markOrderRead(resumed));
    const cancelled = cancelOrder(pausedAgain, baseNow);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.endedAt).toBe(baseNow.toISOString());

    const restoredFromCancel = restoreFailedOrCancelledOrder(
      cancelled,
      new Date('2026-12-11T10:00:00+08:00'),
    );
    expect(restoredFromCancel.status).toBe('available');
    expect(restoredFromCancel.availableUnread).toBe(true);
    expect(restoredFromCancel.endedAt).toBeNull();

    // Fail manually and restore back to accepted
    const accepted = acceptOrder(restoredFromCancel, baseNow);
    const failed = failOrderManually(accepted, baseNow);
    expect(failed.status).toBe('failed');
    const restoredFromFail = restoreFailedOrCancelledOrder(
      failed,
      new Date('2026-12-11T11:00:00+08:00'),
    );
    expect(restoredFromFail.status).toBe('accepted');
    expect(restoredFromFail.acceptedUnread).toBe(true);
    expect(restoredFromFail.endedAt).toBeNull();

    // Timed restore blocked once past deadline
    expect(() =>
      restoreFailedOrCancelledOrder(failed, new Date('2026-12-16T01:00:00+08:00')),
    ).toThrow(/截止時間/);
  });

  it('tracks 7-day soft-delete retention and excludes soft-deleted orders from reconcile & persona stats', () => {
    const deletedAt = '2026-12-10T10:00:00+08:00';
    const base = createOrderRecord(
      {
        personaId: 'p1',
        orderTypeId: 't1',
        title: 'Trash Order',
        description: '',
        difficulty: 3,
        isTimed: true,
        autoAccept: false,
        deadlineDate: '2026-12-11',
        deadlineTime: '00:00',
      },
      99,
      new Date('2026-12-09T10:00:00+08:00'),
    );
    const order = {
      ...base,
      id: 'trash-1',
      deletedAt,
    };

    expect(isOrderSoftDeleted(order)).toBe(true);
    expect(isSoftDeleteExpired(order, new Date('2026-12-16T23:59:59+08:00'))).toBe(false);
    expect(isSoftDeleteExpired(order, new Date('2026-12-17T10:00:00+08:00'))).toBe(true);

    const remaining = getSoftDeleteRemainingLabel(
      deletedAt,
      new Date('2026-12-12T10:00:00+08:00'),
    );
    expect(remaining).toContain('剩餘 5 天');

    // Reconcile should not expire a soft-deleted order
    const reconciled = reconcileOverdueOrders(
      [order],
      new Date('2026-12-15T12:00:00+08:00'),
    );
    expect(reconciled.orders[0].status).toBe('available');
    expect(reconciled.changedIds).toHaveLength(0);

    // Persona stats should exclude soft-deleted orders & their ledger entries
    const stats = computePersonaStats(
      [
        {
          id: 'p1',
          unitId: 'u1',
          name: 'P1',
          title: '',
          description: '',
          avatarUrl: null,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
      [order],
      [
        {
          id: 'l1',
          orderId: 'trash-1',
          personaId: 'p1',
          baseLikes: 100,
          bonusLikes: 20,
          seriesBonusLikes: 0,
          totalLikes: 120,
          awardedAt: '2026-12-09T00:00:00Z',
        },
      ],
    );
    expect(stats.p1.totalOrders).toBe(0);
    expect(stats.p1.totalLikesGiven).toBe(0);
  });
});


