import { useMemo } from 'react';
import { ThumbsUp } from 'lucide-react';
import type { LikesLedgerEntry, Order, Persona, Unit } from '../types/domain';
import { formatTaiwanDateTime } from '../lib/taiwanTime';
import { PersonaAvatar } from './PersonaAvatar';

interface LikesLedgerViewProps {
  personas: Persona[];
  units: Unit[];
  orders: Order[];
  ledger: LikesLedgerEntry[];
}

export function LikesLedgerView({
  personas,
  units,
  orders,
  ledger,
}: LikesLedgerViewProps) {
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const personaById = useMemo(
    () => new Map(personas.map((p) => [p.id, p])),
    [personas],
  );
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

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

  return (
    <section className="stack-lg" aria-labelledby="ledger-heading">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="page-eyebrow">LIKES LEDGER & ATTRIBUTION</div>
          <h1 id="ledger-heading" className="page-title">
            讚數明細與來源帳本
          </h1>
          <p className="page-subtitle">
            完整紀錄每位分身送出的讚數貢獻，並將任務基本讚與額外獎勵讚分開帳列。
          </p>
        </div>
      </div>

      {/* Top Metrics */}
      <div className="metrics-grid">
        <div className="metric-box">
          <div className="metric-box-label">總獲得讚數</div>
          <div className="metric-box-value amber" id="ledger-total-likes">
            👍 {totals.total.toLocaleString()}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-box-label">任務基本讚（未扣減保護）</div>
          <div className="metric-box-value cyan">
            {totals.base.toLocaleString()}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-box-label">額外獎勵讚（提早／遞減獎勵）</div>
          <div className="metric-box-value emerald">
            {totals.bonus.toLocaleString()}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-box-label">已結案領讚筆數</div>
          <div className="metric-box-value">{ledger.length}</div>
        </div>
      </div>

      {/* Per-Persona Attribution */}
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
                  const pct =
                    totals.total > 0
                      ? Math.round((row.totalLikes / totals.total) * 100)
                      : 0;
                  return (
                    <tr key={row.personaId}>
                      <td style={{ fontWeight: 600 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <PersonaAvatar
                            name={persona?.name ?? '?'}
                            avatarUrl={persona?.avatarUrl ?? null}
                            size="sm"
                          />
                          <span>{persona?.name ?? '未知分身'}</span>
                        </div>
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {unit?.name ?? '未分類'}
                        {persona?.title?.trim() ? ` · ${persona.title.trim()}` : ''}
                      </td>
                      <td className="mono">{row.completedCount}</td>
                      <td className="mono">{row.baseLikes.toLocaleString()}</td>
                      <td className="mono">{row.bonusLikes.toLocaleString()}</td>
                      <td
                        className="mono"
                        style={{ color: 'var(--accent-amber)', fontWeight: 700 }}
                      >
                        <ThumbsUp size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        {row.totalLikes.toLocaleString()}
                      </td>
                      <td>
                        <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {pct}%
                        </div>
                        <div className="progress-track">
                          <div
                            className="progress-fill"
                            style={{ width: `${pct}%` }}
                          />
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

      {/* Chronological Ledger */}
      <div className="panel">
        <h2 className="panel-title">逐筆獲讚流水紀錄</h2>
        {sortedLedger.length === 0 ? (
          <div className="empty-state">
            完成第一張訂單結案後，系統將於此記錄來源分身與讚數明細。
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>結算時間（台灣）</th>
                  <th>訂單編號 / 任務標題</th>
                  <th>委託分身</th>
                  <th>難度</th>
                  <th>基本讚</th>
                  <th>額外讚</th>
                  <th>總計</th>
                </tr>
              </thead>
              <tbody>
                {sortedLedger.map((entry) => {
                  const persona = personaById.get(entry.personaId);
                  const unit = persona ? unitById.get(persona.unitId) : undefined;
                  const order = orderById.get(entry.orderId);
                  return (
                    <tr key={entry.id}>
                      <td className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                        {formatTaiwanDateTime(entry.awardedAt)}
                      </td>
                      <td>
                        <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)', marginRight: 6 }}>
                          {order?.orderCode ?? 'ORD'}
                        </span>
                        <span>{order?.title ?? '已結案訂單'}</span>
                      </td>
                      <td>
                        {persona?.name ?? '未知分身'}
                        {unit || persona?.title?.trim() ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                            {' '}
                            ({unit?.name ?? '未分類'}
                            {persona?.title?.trim() ? ` · ${persona.title.trim()}` : ''})
                          </span>
                        ) : null}
                      </td>
                      <td className="mono">
                        {order ? `Lv.${order.difficulty}` : '—'}
                      </td>
                      <td className="mono">{entry.baseLikes.toLocaleString()}</td>
                      <td className="mono">
                        {entry.bonusLikes.toLocaleString()}
                        {entry.seriesBonusLikes > 0 && (
                          <span style={{ display: 'block', fontSize: 11, color: 'var(--accent-cyan)' }}>
                            含系列獎勵 +{entry.seriesBonusLikes.toLocaleString()}
                          </span>
                        )}
                      </td>
                      <td
                        className="mono"
                        style={{ color: 'var(--accent-amber)', fontWeight: 700 }}
                      >
                        +{entry.totalLikes.toLocaleString()}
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
