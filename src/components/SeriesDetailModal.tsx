import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Edit2,
  Edit3,
  Layers,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  SeriesSummary,
  TerminalMode,
  Unit,
} from '../types/domain';
import { ALL_STATUS_META, MAX_SERIES_STEPS } from '../lib/constants';
import {
  computeSeriesCompletionBonus,
  isSeriesPredecessorSatisfied,
} from '../lib/orderEngine';
import { formatTaiwanDate, formatTaiwanDateTime } from '../lib/taiwanTime';
import { HoverImageTrigger } from './ImageZoomPreview';
import { PersonaAvatar } from './PersonaAvatar';

interface SeriesDetailModalProps {
  terminalMode?: TerminalMode;
  summary: SeriesSummary;
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  attachmentsByOrderId: Map<string, OrderAttachment[]>;
  busyOrderId: string | null;
  onClose: () => void;
  onUpdateSeries: (
    seriesId: string,
    input: {
      title: string;
      description: string;
      personaId?: string;
      completionBonusBase?: number;
      completionBonusScaled?: number;
    },
  ) => Promise<void>;
  onOpenAppendStep: (series: OrderSeries) => void;
  onReorderSteps: (seriesId: string, orderedIds: string[]) => Promise<void>;
  onDeleteStep: (orderId: string) => Promise<void>;
  onReleaseNow: (orderId: string) => void;
  onAccept: (orderId: string) => void;
  onComplete: (orderId: string) => void;
  onReopen: (orderId: string) => void;
  onEditOrder: (order: Order) => void;
}

export function SeriesDetailModal({
  terminalMode = 'admin',
  summary,
  personas,
  units,
  orderTypes,
  attachmentsByOrderId,
  busyOrderId,
  onClose,
  onUpdateSeries,
  onOpenAppendStep,
  onReorderSteps,
  onDeleteStep,
  onReleaseNow,
  onAccept,
  onComplete,
  onReopen,
  onEditOrder,
}: SeriesDetailModalProps) {
  const isAdmin = terminalMode === 'admin';
  const persona = personas.find((p) => p.id === summary.series.personaId) ?? null;
  const unit = persona ? units.find((u) => u.id === persona.unitId) ?? null : null;
  const typeById = new Map(orderTypes.map((t) => [t.id, t]));

  const [editingMeta, setEditingMeta] = useState(false);
  const [titleDraft, setTitleDraft] = useState(summary.series.title);
  const [descDraft, setDescDraft] = useState(summary.series.description);
  const [personaIdDraft, setPersonaIdDraft] = useState(summary.series.personaId);
  const [bonusBaseDraft, setBonusBaseDraft] = useState(
    String(summary.series.completionBonusBase),
  );
  const [bonusScaledDraft, setBonusScaledDraft] = useState(
    String(summary.series.completionBonusScaled),
  );
  const [savingMeta, setSavingMeta] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const seriesBonusPreview = computeSeriesCompletionBonus(
    summary.series,
    summary.orders,
  );

  const progressPercent =
    summary.totalCount > 0
      ? Math.round((summary.completedCount / summary.totalCount) * 100)
      : 0;

  async function handleSaveSeriesMeta(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setSavingMeta(true);
    try {
      await onUpdateSeries(summary.series.id, {
        title: titleDraft,
        description: descDraft,
        personaId: personaIdDraft,
        completionBonusBase: Math.max(0, Math.floor(Number(bonusBaseDraft) || 0)),
        completionBonusScaled: Math.max(
          0,
          Math.floor(Number(bonusScaledDraft) || 0),
        ),
      });
      setEditingMeta(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '更新系列資訊失敗');
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSwapSteps(idxA: number, idxB: number) {
    setActionError(null);
    const ids = summary.orders.map((o) => o.id);
    const copy = [...ids];
    const tmp = copy[idxA];
    copy[idxA] = copy[idxB];
    copy[idxB] = tmp;
    try {
      await onReorderSteps(summary.series.id, copy);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '調整順序失敗');
    }
  }

  async function handleRemoveStep(orderId: string) {
    setActionError(null);
    try {
      await onDeleteStep(orderId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '移除步驟失敗');
    }
  }

  return (
    <div
      id="series-detail-modal"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="series-detail-title"
    >
      <div className="modal-dialog series-modal">
        <div className="modal-header" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="page-eyebrow">
              ORDER SERIES OVERVIEW // {summary.completedCount} OF {summary.totalCount} COMPLETED
            </div>
            <h2 id="series-detail-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={20} style={{ color: 'var(--accent-cyan)', flexShrink: 0 }} />
              <span>{summary.series.title}</span>
            </h2>
            {summary.series.description && !editingMeta && (
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                {summary.series.description}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {isAdmin && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setTitleDraft(summary.series.title);
                  setDescDraft(summary.series.description);
                  setPersonaIdDraft(summary.series.personaId);
                  setBonusBaseDraft(String(summary.series.completionBonusBase));
                  setBonusScaledDraft(String(summary.series.completionBonusScaled));
                  setEditingMeta((prev) => !prev);
                }}
              >
                <Edit2 size={13} />
                {editingMeta ? '取消編輯' : '編輯系列設定'}
              </button>
            )}
            <button
              type="button"
              id="series-detail-close"
              className="icon-btn"
              aria-label="關閉系列詳情"
              onClick={onClose}
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {editingMeta && (
          <form
            className="panel"
            style={{ padding: 14, marginBottom: 14, backgroundColor: 'var(--bg-elevated)' }}
            onSubmit={handleSaveSeriesMeta}
          >
            <div className="form-grid" style={{ gap: 10 }}>
              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="edit-series-title-input">
                    系列名稱
                  </label>
                  <input
                    id="edit-series-title-input"
                    type="text"
                    className="input-control"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="edit-series-persona-select">
                    發起人（委託分身）
                  </label>
                  <select
                    id="edit-series-persona-select"
                    className="select-control"
                    style={{ width: '100%' }}
                    value={personaIdDraft}
                    onChange={(e) => setPersonaIdDraft(e.target.value)}
                  >
                    {personas.map((p) => {
                      const u = units.find((item) => item.id === p.unitId);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name}（{u?.name ?? '未分類'}
                          {p.title?.trim() ? ` · ${p.title.trim()}` : ''}）
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>
              <div>
                <label className="field-label" htmlFor="edit-series-desc-input">
                  系列說明
                </label>
                <input
                  id="edit-series-desc-input"
                  type="text"
                  className="input-control"
                  value={descDraft}
                  onChange={(e) => setDescDraft(e.target.value)}
                />
              </div>
              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="edit-series-bonus-base-input">
                    全系列固定完工讚（X）
                  </label>
                  <input
                    id="edit-series-bonus-base-input"
                    type="number"
                    min={0}
                    className="input-control"
                    value={bonusBaseDraft}
                    onChange={(e) => setBonusBaseDraft(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="edit-series-bonus-scaled-input">
                    加權浮動滿額（Y）
                  </label>
                  <input
                    id="edit-series-bonus-scaled-input"
                    type="number"
                    min={0}
                    className="input-control"
                    value={bonusScaledDraft}
                    onChange={(e) => setBonusScaledDraft(e.target.value)}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={savingMeta}
                >
                  <Check size={14} />
                  {savingMeta ? '儲存中...' : '儲存系列資訊'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Persona & Progress Summary */}
        <div className="panel" style={{ padding: 14, marginBottom: 14, backgroundColor: 'var(--bg-elevated)' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <PersonaAvatar
                name={persona?.name ?? '?'}
                avatarUrl={persona?.avatarUrl ?? null}
                size="md"
                enableLightbox
              />
              <div>
                <div style={{ fontWeight: 600 }}>{persona?.name ?? '未知分身'}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  所屬單位：{unit?.name ?? '未分類'}
                  {persona?.title?.trim() ? ` · ${persona.title.trim()}` : ''}
                </div>
              </div>
            </div>

            <div className="mono" style={{ display: 'flex', gap: 16, fontSize: 13 }}>
              <span>
                進度 <strong>{summary.completedCount}/{summary.totalCount}</strong> ({progressPercent}%)
              </span>
              <span style={{ color: 'var(--accent-amber)' }}>
                基本總讚 👍 {summary.totalBaseLikes.toLocaleString()}
              </span>
            </div>
          </div>

          <div className="progress-track" style={{ marginTop: 10 }}>
            <div className="progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>

          {(summary.series.completionBonusBase > 0 ||
            summary.series.completionBonusScaled > 0) && (
            <div
              className="mono"
              id="series-weighted-bonus-preview"
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTop: '1px solid var(--border-subtle)',
                fontSize: 12,
                color: 'var(--accent-cyan)',
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>
                全系列完工獎勵：{summary.series.completionBonusBase} + {summary.series.completionBonusScaled} × 加權取得率
              </span>
              <span>
                {seriesBonusPreview.hasBonusSteps
                  ? `目前加權達成率 ${Math.round(seriesBonusPreview.weightedRatio * 100)}% → 預估 +${seriesBonusPreview.totalSeriesBonus.toLocaleString()} 讚`
                  : `無額外讚步驟（完工固定 +${summary.series.completionBonusBase} 讚）`}
              </span>
            </div>
          )}
        </div>

        {/* Timed Series Alert */}
        {summary.isTimedSeries && summary.finalDeadlineAt && (
          <div className="series-timed-banner" id="series-timed-warning">
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <div>
              <strong>限時系列訂單</strong>：此系列包含限時任務，最終關鍵截止時間為{' '}
              <span className="mono">{formatTaiwanDateTime(summary.finalDeadlineAt)}</span>
              {summary.finalDeadlineStepPosition
                ? `（第 ${summary.finalDeadlineStepPosition} 單）`
                : ''}
            </div>
          </div>
        )}

        {actionError && (
          <div className="banner error" style={{ marginBottom: 12 }}>
            {actionError}
          </div>
        )}

        {/* Ordered Timeline */}
        <div className="series-timeline">
          {summary.orders.map((order, idx) => {
            const type = typeById.get(order.orderTypeId);
            const atts = attachmentsByOrderId.get(order.id) ?? [];
            const isBusy = busyOrderId === order.id;
            const predecessorSatisfied = isSeriesPredecessorSatisfied(summary.orders, idx);
            const statusLabel =
              order.status === 'scheduled'
                ? predecessorSatisfied
                  ? '預定釋出'
                  : '待前置解鎖'
                : ALL_STATUS_META[order.status].label;

            const prevStep = idx > 0 ? summary.orders[idx - 1] : null;
            const nextStep =
              idx < summary.orders.length - 1 ? summary.orders[idx + 1] : null;
            const isMovable = (o: Order | null) =>
              o !== null && (o.status === 'scheduled' || o.status === 'available');
            const canMoveUp = isMovable(order) && isMovable(prevStep);
            const canMoveDown = isMovable(order) && isMovable(nextStep);
            const canDelete =
              order.status === 'scheduled' && summary.totalCount > 1;
            const isEditable =
              order.status === 'scheduled' ||
              order.status === 'available' ||
              order.status === 'accepted';

            return (
              <div
                key={order.id}
                className={`series-step-card status-${order.status}`}
                data-series-order-code={order.orderCode}
              >
                <div className="series-step-card-top">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    <span className="series-step-num">#{idx + 1}</span>
                    <span className="order-code">{order.orderCode}</span>
                    <span className={`flag-tag ${order.status === 'scheduled' ? 'scheduled' : ''}`}>
                      {order.status === 'scheduled' && !predecessorSatisfied && <Lock size={11} />}
                      {statusLabel}
                    </span>
                    {type && (
                      <span className="type-pill">
                        <span className="type-dot" style={{ backgroundColor: type.color }} />
                        {type.name}
                      </span>
                    )}
                  </div>
                  <span className="difficulty-badge">
                    Lv.{order.difficulty} · <ThumbsUp size={11} />{' '}
                    {order.baseLikes.toLocaleString()}
                  </span>
                </div>

                <div style={{ fontWeight: 700, fontSize: 15 }}>{order.title}</div>
                {order.description && (
                  <p className="order-desc" style={{ margin: 0 }}>
                    {order.description}
                  </p>
                )}

                <div className="order-flags">
                  {order.isTimed && order.deadlineAt ? (
                    <span className="flag-tag urgent">
                      <Clock size={11} />
                      截止：{formatTaiwanDateTime(order.deadlineAt)}
                    </span>
                  ) : (
                    <span className="flag-tag">無限時</span>
                  )}
                  {order.isTimed && order.autoAccept && (
                    <span className="flag-tag auto">
                      <Zap size={11} />
                      自動強制接
                    </span>
                  )}
                  {order.releaseAt && (
                    <span className="flag-tag scheduled">
                      <CalendarClock size={11} />
                      釋出日：{formatTaiwanDate(order.releaseAt)}
                    </span>
                  )}
                  {order.bonusMode !== 'none' && (
                    <span className="flag-tag bonus">
                      <Sparkles size={11} />
                      {order.bonusMode === 'early_per_day'
                        ? `提早每天 +${order.bonusPerDay}`
                        : `首日 +${order.bonusInitial} / 日減 ${order.bonusDecayPerDay}`}
                    </span>
                  )}
                  {order.releaseNextOnFailOrExpire && (
                    <span className="flag-tag">失敗／過期仍續放下一單</span>
                  )}
                </div>

                {atts.length > 0 && (
                  <div className="order-attachments-strip">
                    {atts.map((att) => (
                      <HoverImageTrigger
                        key={att.id}
                        src={att.publicUrl}
                        alt={att.fileName}
                        caption={att.fileName}
                        previewMaxSize={360}
                        enableLightboxOnClick
                      >
                        <img
                          src={att.publicUrl}
                          alt={att.fileName}
                          className="attachment-thumb-img"
                        />
                      </HoverImageTrigger>
                    ))}
                  </div>
                )}

                <div className="order-actions" style={{ marginTop: 4 }}>
                  {isAdmin && order.status === 'scheduled' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => onReleaseNow(order.id)}
                    >
                      <Play size={13} />
                      立即釋出
                    </button>
                  )}
                  {!isAdmin && order.status === 'available' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => onAccept(order.id)}
                    >
                      承接
                    </button>
                  )}
                  {!isAdmin && order.status === 'accepted' && (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={isBusy}
                      onClick={() => onComplete(order.id)}
                    >
                      <CheckCircle2 size={14} />
                      交付結案
                    </button>
                  )}
                  {!isAdmin && order.status === 'completed' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={isBusy}
                      onClick={() => onReopen(order.id)}
                    >
                      <RotateCcw size={13} />
                      退回已承接
                    </button>
                  )}
                  {isAdmin && isEditable && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={isBusy}
                      onClick={() => onEditOrder(order)}
                    >
                      <Edit3 size={13} />
                      編輯
                    </button>
                  )}

                  {isAdmin && (canMoveUp || canMoveDown || canDelete) && (
                    <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
                      {canMoveUp && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="上移步驟"
                          onClick={() => handleSwapSteps(idx, idx - 1)}
                        >
                          <ArrowUp size={13} />
                        </button>
                      )}
                      {canMoveDown && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="下移步驟"
                          onClick={() => handleSwapSteps(idx, idx + 1)}
                        >
                          <ArrowDown size={13} />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          title="移除未釋出步驟"
                          onClick={() => handleRemoveStep(order.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: isAdmin ? 'space-between' : 'flex-end',
            alignItems: 'center',
            gap: 10,
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid var(--border-subtle)',
            flexWrap: 'wrap',
          }}
        >
          {isAdmin && (
            <button
              type="button"
              id="btn-append-series-step"
              className="btn btn-primary"
              disabled={summary.totalCount >= MAX_SERIES_STEPS}
              onClick={() => onOpenAppendStep(summary.series)}
            >
              <Plus size={16} />
              {summary.totalCount >= MAX_SERIES_STEPS
                ? `已達系列上限 ${MAX_SERIES_STEPS} 單`
                : `在尾端追加新步驟（目前 ${summary.totalCount} / ${MAX_SERIES_STEPS}）`}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
