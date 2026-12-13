import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Edit3,
  Pause,
  Play,
  Plus,
  Repeat,
  ThumbsUp,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Order, OrderType, Persona, RecurringRule, Unit } from '../types/domain';
import { DIFFICULTY_LEVELS, getDifficultyColor } from '../lib/constants';
import { formatRecurrenceSummary, previewNextOccurrences } from '../lib/recurringEngine';
import { PersonaAvatar } from './PersonaAvatar';

interface RecurringRulesViewProps {
  rules: RecurringRule[];
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  orders: Order[];
  busyRuleId: string | null;
  onCreateRule: () => void;
  onEditRule: (rule: RecurringRule) => void;
  onToggleActive: (ruleId: string, nextActive: boolean) => void;
  onTriggerNow: (ruleId: string) => void;
  onRequestDeleteRule: (rule: RecurringRule) => void;
}

export function RecurringRulesView({
  rules,
  personas,
  units,
  orderTypes,
  orders,
  busyRuleId,
  onCreateRule,
  onEditRule,
  onToggleActive,
  onTriggerNow,
  onRequestDeleteRule,
}: RecurringRulesViewProps) {
  const [filterTab, setFilterTab] = useState<'all' | 'active' | 'paused'>('all');
  const [renderNow] = useState(() => new Date());

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const personaById = useMemo(() => new Map(personas.map((p) => [p.id, p])), [personas]);
  const typeById = useMemo(() => new Map(orderTypes.map((t) => [t.id, t])), [orderTypes]);

  const counts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let totalGenerated = 0;
    for (const r of rules) {
      if (r.isActive) active += 1;
      else paused += 1;
      totalGenerated += r.generatedCount;
    }
    return { all: rules.length, active, paused, totalGenerated };
  }, [rules]);

  const filteredRules = useMemo(() => {
    return rules.filter((r) => {
      if (filterTab === 'active') return r.isActive;
      if (filterTab === 'paused') return !r.isActive;
      return true;
    });
  }, [rules, filterTab]);

  return (
    <section className="stack-lg" aria-labelledby="recurring-view-heading">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="page-eyebrow">RECURRING LOGISTICS // M4 SCHEDULER</div>
          <h1 id="recurring-view-heading" className="page-title">
            週期排程與例行委託管理
          </h1>
          <p className="page-subtitle">
            設定每日、每週、每月（含月底對齊與跨月截止）、每年與指定日期的自動補開規則，或暫停排程並持續保留紅點提醒。
          </p>
        </div>

        <button
          type="button"
          id="btn-new-recurring-rule"
          className="btn btn-primary"
          onClick={onCreateRule}
        >
          <Plus size={16} />
          新增週期規則
        </button>
      </div>

      {/* Top Metrics */}
      <div className="metrics-grid">
        <div className="metric-box">
          <div className="metric-box-label">啟用中週期排程</div>
          <div className="metric-box-value cyan">{counts.active}</div>
        </div>
        <div className="metric-box">
          <div className="metric-box-label">已暫停週期（待恢復）</div>
          <div className="metric-box-value amber" id="recurring-paused-metric">
            {counts.paused}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-box-label">累計自動派發訂單</div>
          <div className="metric-box-value emerald">{counts.totalGenerated}</div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="status-tabs" role="tablist" aria-label="週期排程篩選">
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'all'}
          className={`status-tab ${filterTab === 'all' ? 'active' : ''}`}
          onClick={() => setFilterTab('all')}
        >
          <span>全部規則</span>
          <span className="tab-count">{counts.all}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'active'}
          className={`status-tab ${filterTab === 'active' ? 'active' : ''}`}
          onClick={() => setFilterTab('active')}
        >
          <span>啟用中</span>
          <span className="tab-count">{counts.active}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={filterTab === 'paused'}
          className={`status-tab ${filterTab === 'paused' ? 'active' : ''}`}
          onClick={() => setFilterTab('paused')}
        >
          <span>已暫停</span>
          <span className="tab-count">{counts.paused}</span>
          {counts.paused > 0 && (
            <span className="unread-dot-badge">{counts.paused}</span>
          )}
        </button>
      </div>

      {filteredRules.length === 0 ? (
        <div className="empty-state">
          <p style={{ margin: '0 0 12px' }}>
            {filterTab === 'paused'
              ? '目前沒有暫停中的週期排程規則。'
              : '尚未建立任何週期排程規則。'}
          </p>
          {filterTab !== 'paused' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onCreateRule}
            >
              <Plus size={15} />
              建立第一個週期規則
            </button>
          )}
        </div>
      ) : (
        <div className="stack-md">
          {filteredRules.map((rule) => {
            const persona = personaById.get(rule.personaId);
            const unit = persona ? unitById.get(persona.unitId) : undefined;
            const orderType = typeById.get(rule.orderTypeId);
            const isBusy = busyRuleId === rule.id;
            const diffLikes =
              DIFFICULTY_LEVELS.find((d) => d.level === rule.difficulty)?.likes ?? 20;
            const openSpawnedCount = orders.filter(
              (o) =>
                o.recurringRuleId === rule.id &&
                (o.status === 'available' ||
                  o.status === 'accepted' ||
                  o.status === 'paused'),
            ).length;
            const nextPreview = rule.isActive
              ? previewNextOccurrences(rule, 2, renderNow)
              : [];

            return (
              <article
                key={rule.id}
                className={`panel recurring-rule-card ${rule.isActive ? '' : 'is-paused'}`}
                data-recurring-rule-id={rule.id}
              >
                <div className="recurring-rule-head">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span className={`flag-tag ${rule.isActive ? 'timed' : 'scheduled'}`}>
                      <Repeat size={11} />
                      {rule.isActive ? '啟用排程中' : '已暫停排程'}
                    </span>
                    {orderType && (
                      <span className="type-pill">
                        <span
                          className="type-dot"
                          style={{ backgroundColor: orderType.color }}
                        />
                        {orderType.name}
                      </span>
                    )}
                    <span className="flag-tag">{formatRecurrenceSummary(rule)}</span>
                    {rule.isTimed && (
                      <span className="flag-tag timed">
                        限時{rule.autoAccept ? ' · 自動強接' : ''}
                      </span>
                    )}
                    <span className="flag-tag">
                      {rule.overlapPolicy === 'skip_if_open'
                        ? '未結案時略過本期'
                        : '逐期疊加開單'}
                    </span>
                  </div>

                  <div
                    className="compact-level-display"
                    style={{ color: getDifficultyColor(rule.difficulty) }}
                  >
                    LV.{rule.difficulty} · <ThumbsUp size={12} /> {diffLikes}
                  </div>
                </div>

                <h3 style={{ margin: '10px 0 4px', fontSize: 17 }}>{rule.title}</h3>
                {rule.description && (
                  <p className="order-desc" style={{ margin: '0 0 10px' }}>
                    {rule.description}
                  </p>
                )}

                <div className="recurring-rule-meta mono">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <PersonaAvatar
                      name={persona?.name ?? '?'}
                      avatarUrl={persona?.avatarUrl ?? null}
                      size="sm"
                    />
                    <span>
                      {persona?.name ?? '未知分身'}
                      {unit ? `（${unit.name}）` : ''}
                    </span>
                  </div>
                  <span>已派單 {rule.generatedCount} 期（未結 {openSpawnedCount}）</span>
                  {rule.endMode === 'until_date' && rule.endDate && (
                    <span>截止重複日：{rule.endDate}</span>
                  )}
                  {rule.endMode === 'max_occurrences' && rule.maxOccurrences && (
                    <span>總次數上限：{rule.generatedCount}/{rule.maxOccurrences}</span>
                  )}
                  {rule.isActive && nextPreview[0] && (
                    <span style={{ color: 'var(--accent-cyan)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <CalendarDays size={13} />
                      下次派單：{nextPreview[0].releaseDate}
                    </span>
                  )}
                </div>

                <div className="order-actions" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${rule.isActive ? 'btn-amber' : 'btn-success'}`}
                    disabled={isBusy}
                    data-action="toggle-recurring"
                    onClick={() => onToggleActive(rule.id, !rule.isActive)}
                  >
                    {rule.isActive ? (
                      <>
                        <Pause size={13} />
                        暫停排程
                      </>
                    ) : (
                      <>
                        <Play size={13} />
                        恢復啟用
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isBusy}
                    data-action="trigger-recurring-now"
                    onClick={() => onTriggerNow(rule.id)}
                  >
                    <Zap size={13} />
                    立即補開一期
                  </button>

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={isBusy}
                    data-action="edit-recurring"
                    onClick={() => onEditRule(rule)}
                  >
                    <Edit3 size={13} />
                    編輯規則
                  </button>

                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={isBusy}
                    data-action="delete-recurring"
                    onClick={() => onRequestDeleteRule(rule)}
                  >
                    <Trash2 size={13} />
                    刪除規則
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
