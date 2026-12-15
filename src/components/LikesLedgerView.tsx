import { useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  CalendarDays,
  CalendarRange,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import type { LikesLedgerEntry, Order, Persona, Unit } from '../types/domain';
import { getDifficultyColor } from '../lib/constants';
import { formatTaiwanDateTime, getTaiwanDateString } from '../lib/taiwanTime';
import { PersonaAvatar } from './PersonaAvatar';

interface LikesLedgerViewProps {
  personas: Persona[];
  units: Unit[];
  orders: Order[];
  ledger: LikesLedgerEntry[];
  embedded?: boolean;
}

interface PeriodStats {
  orderCount: number;
  totalLikes: number;
  totalLv: number;
  lvCounts: number[]; // index 0..9 -> LV.1..LV.10
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getTaiwanWeekRange(todayYmd: string): {
  mondayYmd: string;
  sundayYmd: string;
  label: string;
} {
  const [y, m, d] = todayYmd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = dow === 0 ? -6 : 1 - dow;
  const mondayYmd = addDaysToYmd(todayYmd, offsetFromMonday);
  const sundayYmd = addDaysToYmd(mondayYmd, 6);
  const fmtMd = (s: string) => {
    const [, mm, dd] = s.split('-');
    return `${Number(mm)}/${Number(dd)}`;
  };
  return {
    mondayYmd,
    sundayYmd,
    label: `${fmtMd(mondayYmd)} ~ ${fmtMd(sundayYmd)}`,
  };
}

function buildPeriodStats(
  completedOrders: Order[],
  ledgerEntries: LikesLedgerEntry[],
): PeriodStats {
  const lvCounts = Array.from({ length: 10 }, () => 0);
  let totalLv = 0;
  for (const order of completedOrders) {
    const lv = Math.max(1, Math.min(10, Math.round(order.difficulty)));
    lvCounts[lv - 1] += 1;
    totalLv += order.difficulty;
  }
  let totalLikes = 0;
  for (const entry of ledgerEntries) {
    totalLikes += entry.totalLikes;
  }
  return {
    orderCount: completedOrders.length,
    totalLikes,
    totalLv,
    lvCounts,
  };
}

function LvDistributionChart({
  lvCounts,
  totalOrders,
  title = 'LV.1～10 比例分布',
  compact = false,
}: {
  lvCounts: number[];
  totalOrders: number;
  title?: string;
  compact?: boolean;
}) {
  return (
    <div className={`lv-chart-panel${compact ? ' is-compact' : ''}`}>
      <div className="lv-chart-header">
        <span className="lv-chart-title">{title}</span>
        <span className="lv-chart-total mono">共 {totalOrders} 單</span>
      </div>
      <div className="lv-bar-chart" role="img" aria-label={title}>
        {lvCounts.map((count, idx) => {
          const lv = idx + 1;
          const pct = totalOrders > 0 ? (count / totalOrders) * 100 : 0;
          const color = getDifficultyColor(lv);
          const barHeightPct = count > 0 ? Math.max(10, Math.round(pct)) : 0;
          return (
            <div
              key={lv}
              className="lv-bar-col"
              title={`LV.${lv}：${count} 單（${pct.toFixed(1)}%）`}
            >
              <span className="lv-bar-pct mono">
                {count > 0 ? `${Math.round(pct)}%` : ''}
              </span>
              <div className="lv-bar-track">
                <div
                  className="lv-bar-fill"
                  style={{
                    height: `${barHeightPct}%`,
                    backgroundColor: color,
                    boxShadow: count > 0 ? `0 0 8px ${color}55` : 'none',
                  }}
                />
              </div>
              <span className="lv-bar-label mono" style={{ color }}>
                {lv}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LikesLedgerView({
  personas,
  units,
  orders,
  ledger,
  embedded = false,
}: LikesLedgerViewProps) {
  const [todayYmd] = useState(() => getTaiwanDateString(new Date()));

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const personaById = useMemo(
    () => new Map(personas.map((p) => [p.id, p])),
    [personas],
  );
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const timeBounds = useMemo(() => {
    const [yearStr, monthStr, dayStr] = todayYmd.split('-');
    const monthPrefix = `${yearStr}-${monthStr}`;
    const yearPrefix = `${yearStr}-`;
    const week = getTaiwanWeekRange(todayYmd);
    return {
      todayYmd,
      todayLabel: `${Number(monthStr)}/${Number(dayStr)}`,
      weekMonday: week.mondayYmd,
      weekSunday: week.sundayYmd,
      weekLabel: week.label,
      monthPrefix,
      monthLabel: `${yearStr} 年 ${Number(monthStr)} 月`,
      yearPrefix,
      yearLabel: `${yearStr} 年`,
    };
  }, [todayYmd]);

  const totals = useMemo(() => {
    let base = 0;
    let bonus = 0;
    let total = 0;
    for (const entry of ledger) {
      base += entry.baseLikes;
      bonus += entry.bonusLikes;
      total += entry.totalLikes;
    }
    return { base, bonus, total };
  }, [ledger]);

  const { overallStats, dayStats, weekStats, monthStats, yearStats } = useMemo(() => {
    const completedOrders = orders.filter(
      (o) => !o.deletedAt && o.status === 'completed',
    );

    const dayOrders: Order[] = [];
    const weekOrders: Order[] = [];
    const monthOrders: Order[] = [];
    const yearOrders: Order[] = [];

    for (const order of completedOrders) {
      const refIso = order.endedAt ?? order.createdAt;
      const ymd = getTaiwanDateString(new Date(refIso));
      if (ymd === timeBounds.todayYmd) dayOrders.push(order);
      if (ymd >= timeBounds.weekMonday && ymd <= timeBounds.weekSunday) {
        weekOrders.push(order);
      }
      if (ymd.startsWith(timeBounds.monthPrefix)) monthOrders.push(order);
      if (ymd.startsWith(timeBounds.yearPrefix)) yearOrders.push(order);
    }

    const dayLedger: LikesLedgerEntry[] = [];
    const weekLedger: LikesLedgerEntry[] = [];
    const monthLedger: LikesLedgerEntry[] = [];
    const yearLedger: LikesLedgerEntry[] = [];

    for (const entry of ledger) {
      const ymd = getTaiwanDateString(new Date(entry.awardedAt));
      if (ymd === timeBounds.todayYmd) dayLedger.push(entry);
      if (ymd >= timeBounds.weekMonday && ymd <= timeBounds.weekSunday) {
        weekLedger.push(entry);
      }
      if (ymd.startsWith(timeBounds.monthPrefix)) monthLedger.push(entry);
      if (ymd.startsWith(timeBounds.yearPrefix)) yearLedger.push(entry);
    }

    return {
      overallStats: buildPeriodStats(completedOrders, ledger),
      dayStats: buildPeriodStats(dayOrders, dayLedger),
      weekStats: buildPeriodStats(weekOrders, weekLedger),
      monthStats: buildPeriodStats(monthOrders, monthLedger),
      yearStats: buildPeriodStats(yearOrders, yearLedger),
    };
  }, [orders, ledger, timeBounds]);

  const personaBreakdown = useMemo(() => {
    const acc = new Map<
      string,
      {
        personaId: string;
        completedCount: number;
        baseLikes: number;
        bonusLikes: number;
        totalLikes: number;
      }
    >();

    for (const p of personas) {
      acc.set(p.id, {
        personaId: p.id,
        completedCount: 0,
        baseLikes: 0,
        bonusLikes: 0,
        totalLikes: 0,
      });
    }

    for (const entry of ledger) {
      const existing = acc.get(entry.personaId) ?? {
        personaId: entry.personaId,
        completedCount: 0,
        baseLikes: 0,
        bonusLikes: 0,
        totalLikes: 0,
      };
      existing.completedCount += 1;
      existing.baseLikes += entry.baseLikes;
      existing.bonusLikes += entry.bonusLikes;
      existing.totalLikes += entry.totalLikes;
      acc.set(entry.personaId, existing);
    }

    return Array.from(acc.values()).sort((a, b) => b.totalLikes - a.totalLikes);
  }, [personas, ledger]);

  const sortedLedger = useMemo(
    () =>
      [...ledger].sort(
        (a, b) =>
          new Date(b.awardedAt).getTime() - new Date(a.awardedAt).getTime(),
      ),
    [ledger],
  );

  const periodCards = [
    {
      key: 'day',
      title: '當日結算',
      tag: `今日 ${timeBounds.todayLabel}`,
      icon: <Calendar size={14} style={{ color: '#5eb8cc' }} />,
      stats: dayStats,
    },
    {
      key: 'week',
      title: '本週結算',
      tag: `週一～日 · ${timeBounds.weekLabel}`,
      icon: <CalendarRange size={14} style={{ color: '#4ea885' }} />,
      stats: weekStats,
    },
    {
      key: 'month',
      title: '本月結算',
      tag: timeBounds.monthLabel,
      icon: <CalendarDays size={14} style={{ color: '#e8a84e' }} />,
      stats: monthStats,
    },
    {
      key: 'year',
      title: '當年結算',
      tag: timeBounds.yearLabel,
      icon: <Sparkles size={14} style={{ color: '#b794e6' }} />,
      stats: yearStats,
    },
  ];

  return (
    <section
      className="settlement-dashboard"
      aria-labelledby={embedded ? undefined : 'ledger-heading'}
    >
      {!embedded && (
        <div className="page-header" style={{ marginBottom: 0 }}>
          <div>
            <div className="page-eyebrow">LIKES LEDGER & ATTRIBUTION</div>
            <h1 id="ledger-heading" className="page-title">
              結算與讚數帳本
            </h1>
            <p className="page-subtitle">
              完整紀錄累計、當日、本週、本月與當年的結算成果，以及每位分身送出的讚數貢獻。
            </p>
          </div>
        </div>
      )}

      {/* Above-the-fold compact summary: Overall (3 KPIs + Chart) + 2x2 (Day / Week / Month / Year) */}
      <div className="settlement-above-fold">
        {/* 1. Overall Settlement (3 KPIs: Total Likes w/ base+bonus subtext, Completed Count, Total LV + LV Chart) */}
        <div className="settlement-section-card settlement-overall-card">
          <div className="settlement-section-head">
            <div className="settlement-section-title">
              <Award size={15} style={{ color: '#e8a84e' }} />
              <span>累計總結算</span>
            </div>
            <span className="settlement-period-tag mono">ALL TIME</span>
          </div>
          <div className="settlement-split-grid">
            <div className="settlement-overall-metrics-3">
              <div className="metric-box settlement-metric-compact">
                <div className="metric-box-label">總獲得讚數</div>
                <div className="settlement-metric-right">
                  <div className="metric-box-value amber" id="ledger-total-likes">
                    👍 {totals.total.toLocaleString()}
                  </div>
                  <div className="settlement-likes-sub mono">
                    <span style={{ color: 'var(--accent-cyan)' }}>
                      基本 {totals.base.toLocaleString()}
                    </span>
                    <span> · </span>
                    <span style={{ color: 'var(--accent-emerald)' }}>
                      額外 +{totals.bonus.toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
              <div className="metric-box settlement-metric-compact">
                <div className="metric-box-label">已結案領讚筆數</div>
                <div className="metric-box-value">{ledger.length}</div>
              </div>
              <div className="metric-box settlement-metric-compact">
                <div className="metric-box-label">總解決訂單 LV</div>
                <div className="metric-box-value settlement-lv-value">
                  LV.{overallStats.totalLv.toLocaleString()}
                </div>
              </div>
            </div>
            <LvDistributionChart
              lvCounts={overallStats.lvCounts}
              totalOrders={overallStats.orderCount}
              title="累計 LV.1～10 比例分布"
              compact
            />
          </div>
        </div>

        {/* 2. 2x2 Grid: Top-Left Day, Top-Right Week, Bottom-Left Month, Bottom-Right Year */}
        <div className="settlement-2x2-grid">
          {periodCards.map((card) => (
            <div
              key={card.key}
              className="settlement-section-card settlement-quad-card"
            >
              <div className="settlement-section-head">
                <div className="settlement-section-title">
                  {card.icon}
                  <span>{card.title}</span>
                </div>
                <span className="settlement-period-tag mono">{card.tag}</span>
              </div>
              <div className="settlement-quad-metrics">
                <div className="metric-box settlement-metric-mini">
                  <div className="metric-box-label">結案訂單</div>
                  <div className="metric-box-value">{card.stats.orderCount}</div>
                </div>
                <div className="metric-box settlement-metric-mini">
                  <div className="metric-box-label">獲得讚數</div>
                  <div className="metric-box-value amber">
                    👍 {card.stats.totalLikes.toLocaleString()}
                  </div>
                </div>
                <div className="metric-box settlement-metric-mini">
                  <div className="metric-box-label">總 LV</div>
                  <div className="metric-box-value settlement-lv-value">
                    LV.{card.stats.totalLv.toLocaleString()}
                  </div>
                </div>
              </div>
              <LvDistributionChart
                lvCounts={card.stats.lvCounts}
                totalOrders={card.stats.orderCount}
                title="LV.1～10 比例分布"
                compact
              />
            </div>
          ))}
        </div>
      </div>

      {/* Below the fold: Per-Persona Attribution & Full Likes Ledger */}
      <div className="panel">
        <h2 className="panel-title">各分身給讚貢獻明細</h2>
        {personaBreakdown.length === 0 ? (
          <div className="empty-state">目前尚無分身資料。</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>委託分身</th>
                  <th>所屬單位</th>
                  <th>結案單數</th>
                  <th>任務基本讚</th>
                  <th>額外獎勵讚</th>
                  <th>累計總讚數</th>
                  <th style={{ minWidth: 140 }}>佔比</th>
                </tr>
              </thead>
              <tbody>
                {personaBreakdown.map((row) => {
                  const persona = personaById.get(row.personaId);
                  const unit = persona ? unitById.get(persona.unitId) : undefined;
                  const ratio =
                    totals.total > 0
                      ? Math.round((row.totalLikes / totals.total) * 100)
                      : 0;
                  return (
                    <tr key={row.personaId}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <PersonaAvatar
                            name={persona?.name ?? '?'}
                            avatarUrl={persona?.avatarUrl ?? null}
                            size="sm"
                          />
                          <div>
                            <div style={{ fontWeight: 700 }}>
                              {persona?.name ?? '已移除分身'}
                            </div>
                            {persona?.title && (
                              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                {persona.title}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>{unit?.name ?? '未指派'}</td>
                      <td className="mono">{row.completedCount}</td>
                      <td className="mono" style={{ color: 'var(--accent-cyan)' }}>
                        {row.baseLikes.toLocaleString()}
                      </td>
                      <td className="mono" style={{ color: 'var(--accent-emerald)' }}>
                        +{row.bonusLikes.toLocaleString()}
                      </td>
                      <td className="mono" style={{ fontWeight: 700, color: 'var(--accent-amber)' }}>
                        👍 {row.totalLikes.toLocaleString()}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div
                            style={{
                              flex: 1,
                              height: 6,
                              backgroundColor: 'var(--bg-elevated)',
                              borderRadius: 999,
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${ratio}%`,
                                height: '100%',
                                backgroundColor: 'var(--accent-amber)',
                              }}
                            />
                          </div>
                          <span className="mono" style={{ fontSize: 12, minWidth: 36 }}>
                            {ratio}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h2 className="panel-title">完整領讚流水帳</h2>
        {sortedLedger.length === 0 ? (
          <div className="empty-state">
            尚未有任何結案領讚紀錄。完成第一筆訂單後，系統會自動記帳於此！
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>入帳時間</th>
                  <th>訂單編號／標題</th>
                  <th>發讚分身</th>
                  <th>基本讚</th>
                  <th>額外獎勵</th>
                  <th>總計</th>
                  <th>備註</th>
                </tr>
              </thead>
              <tbody>
                {sortedLedger.map((entry) => {
                  const persona = personaById.get(entry.personaId);
                  const order = orderById.get(entry.orderId);
                  return (
                    <tr key={entry.id}>
                      <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        {formatTaiwanDateTime(entry.awardedAt)}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {order ? (
                            <>
                              <span className="mono" style={{ color: 'var(--accent-cyan)', marginRight: 6 }}>
                                {order.orderCode}
                              </span>
                              {order.title}
                            </>
                          ) : (
                            '（訂單已移除）'
                          )}
                        </div>
                      </td>
                      <td>{persona?.name ?? '已移除分身'}</td>
                      <td className="mono" style={{ color: 'var(--accent-cyan)' }}>
                        +{entry.baseLikes.toLocaleString()}
                      </td>
                      <td className="mono" style={{ color: 'var(--accent-emerald)' }}>
                        {entry.bonusLikes > 0
                          ? `+${entry.bonusLikes.toLocaleString()}`
                          : '—'}
                      </td>
                      <td className="mono" style={{ fontWeight: 700, color: 'var(--accent-amber)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <ThumbsUp size={12} />
                          {entry.totalLikes.toLocaleString()}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {entry.seriesBonusLikes > 0
                          ? `系列結算 +${entry.seriesBonusLikes.toLocaleString()}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
