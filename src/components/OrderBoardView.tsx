import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CopyPlus,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Pause,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Tag,
  ThumbsUp,
  Timer,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  BoardTabStatus,
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  RecurringRule,
  SeriesSummary,
  SortDirection,
  SortField,
  Unit,
} from '../types/domain';
import {
  ALL_STATUS_META,
  BOARD_TAB_META,
  BOARD_TAB_ORDER,
  CLOSED_STATUSES,
  getDifficultyColor,
} from '../lib/constants';
import {
  computeSeriesSummary,
  evaluateBonusLikes,
  groupOrdersByUnit,
  sortOrders,
} from '../lib/orderEngine';
import { formatRecurrenceSummary } from '../lib/recurringEngine';
import {
  formatCountdownHint,
  formatTaiwanDateTime,
} from '../lib/taiwanTime';
import {
  playOrderCollapseSound,
  playOrderExpandSound,
} from '../lib/soundEffects';
import { HoverImageTrigger } from './ImageZoomPreview';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

const SORT_PREF_STORAGE_KEY = 'bridges_terminal_sort_pref_v1';
const VALID_SORT_FIELDS: readonly SortField[] = [
  'createdAt',
  'endTime',
  'difficulty',
  'unit',
];
const VALID_SORT_DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];

function loadSavedSortPreference(): {
  sortBy: SortField;
  sortDirection: SortDirection;
} {
  try {
    const raw = window.localStorage.getItem(SORT_PREF_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{
        sortBy: string;
        sortDirection: string;
      }>;
      if (
        parsed.sortBy &&
        VALID_SORT_FIELDS.includes(parsed.sortBy as SortField) &&
        parsed.sortDirection &&
        VALID_SORT_DIRECTIONS.includes(parsed.sortDirection as SortDirection)
      ) {
        return {
          sortBy: parsed.sortBy as SortField,
          sortDirection: parsed.sortDirection as SortDirection,
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { sortBy: 'createdAt', sortDirection: 'desc' };
}

interface OrderBoardViewProps {
  orders: Order[];
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  series?: OrderSeries[];
  recurringRules?: RecurringRule[];
  attachments?: OrderAttachment[];
  busyOrderId: string | null;
  isEmptyWorkspace?: boolean;
  onBootstrapStarter?: () => Promise<void>;
  onNavigateToPersonas?: () => void;
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
  onAccept: (orderId: string) => void;
  onReturn: (orderId: string) => void;
  onFail: (orderId: string) => void;
  onComplete: (orderId: string) => void;
  onReopen: (orderId: string) => void;
  onPause: (orderId: string) => void;
  onResume: (orderId: string) => void;
  onCancel: (orderId: string) => void;
  onRestore: (orderId: string) => void;
  onToggleRecurringRuleActive?: (ruleId: string, isActive: boolean) => void;
  onMarkOrderRead: (orderId: string) => void;
  onReleaseNow: (orderId: string) => void;
  onEditOrder: (order: Order) => void;
  onCloneOrder: (order: Order) => void;
  onOpenNewOrder: () => void;
  onOpenNewSeries: () => void;
  onOpenSeriesDetail: (seriesId: string) => void;
}

export function OrderBoardView({
  orders,
  personas,
  units,
  orderTypes,
  series = [],
  recurringRules = [],
  attachments = [],
  busyOrderId,
  isEmptyWorkspace = false,
  onBootstrapStarter,
  onNavigateToPersonas,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
  onAccept,
  onReturn,
  onFail,
  onComplete,
  onReopen,
  onPause,
  onResume,
  onCancel,
  onRestore,
  onToggleRecurringRuleActive,
  onMarkOrderRead,
  onReleaseNow,
  onEditOrder,
  onCloneOrder,
  onOpenNewOrder,
  onOpenNewSeries,
  onOpenSeriesDetail,
}: OrderBoardViewProps) {
  const [activeStatus, setActiveStatus] = useState<BoardTabStatus>('available');
  const [showFutureOrders, setShowFutureOrders] = useState(false);
  const [filterPersonaId, setFilterPersonaId] = useState<string>('all');
  const [filterTypeId, setFilterTypeId] = useState<string>('all');
  const [sortPref, setSortPref] = useState(loadSavedSortPreference);
  const { sortBy, sortDirection } = sortPref;
  const [collapsedUnits, setCollapsedUnits] = useState<Record<string, boolean>>({});
  const [bootstrapping, setBootstrapping] = useState(false);
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [seriesListOpen, setSeriesListOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [closingOrderId, setClosingOrderId] = useState<string | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(SORT_PREF_STORAGE_KEY, JSON.stringify(sortPref));
    } catch {
      // Ignore storage write errors
    }
  }, [sortPref]);

  const personaById = useMemo(
    () => new Map(personas.map((p) => [p.id, p])),
    [personas],
  );
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const typeById = useMemo(
    () => new Map(orderTypes.map((t) => [t.id, t])),
    [orderTypes],
  );
  const seriesSummaries = useMemo(
    () => series.map((s) => computeSeriesSummary(s, orders)),
    [series, orders],
  );
  const seriesSummaryById = useMemo(
    () => new Map<string, SeriesSummary>(seriesSummaries.map((sum) => [sum.series.id, sum])),
    [seriesSummaries],
  );
  const attachmentsByOrderId = useMemo(() => {
    const map = new Map<string, OrderAttachment[]>();
    for (const att of attachments) {
      const list = map.get(att.orderId) ?? [];
      list.push(att);
      map.set(att.orderId, list);
    }
    return map;
  }, [attachments]);

  const pausedRecurringRules = useMemo(
    () => recurringRules.filter((r) => !r.isActive),
    [recurringRules],
  );

  const tabCounts = useMemo(() => {
    const counts: Record<BoardTabStatus, number> = {
      available: 0,
      accepted: 0,
      completed: 0,
      closed: 0,
      paused: 0,
      scheduled: 0,
    };
    for (const order of orders) {
      if (CLOSED_STATUSES.includes(order.status)) {
        counts.closed += 1;
      } else if (
        order.status === 'available' ||
        order.status === 'accepted' ||
        order.status === 'completed' ||
        order.status === 'paused' ||
        order.status === 'scheduled'
      ) {
        counts[order.status] += 1;
      }
    }
    return counts;
  }, [orders]);

  const unreadAvailableCount = useMemo(
    () =>
      orders.filter((order) => order.status === 'available' && order.availableUnread)
        .length,
    [orders],
  );

  const unreadAcceptedCount = useMemo(
    () =>
      orders.filter((order) => order.status === 'accepted' && order.acceptedUnread)
        .length,
    [orders],
  );

  const pausedReminderCount = tabCounts.paused + pausedRecurringRules.length;

  const displayedOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      if (activeStatus === 'closed') {
        if (!CLOSED_STATUSES.includes(order.status)) return false;
      } else if (order.status !== activeStatus) {
        return false;
      }
      if (filterPersonaId !== 'all' && order.personaId !== filterPersonaId) {
        return false;
      }
      if (filterTypeId !== 'all' && order.orderTypeId !== filterTypeId) {
        return false;
      }
      return true;
    });
    return sortOrders(filtered, sortBy, sortDirection, { personas, units });
  }, [
    orders,
    activeStatus,
    filterPersonaId,
    filterTypeId,
    sortBy,
    sortDirection,
    personas,
    units,
  ]);

  const unitGroups = useMemo(
    () =>
      sortBy === 'unit'
        ? groupOrdersByUnit(displayedOrders, personas, units, sortDirection)
        : [],
    [sortBy, displayedOrders, personas, units, sortDirection],
  );

  const selectedOrder = useMemo(
    () => displayedOrders.find((order) => order.id === selectedOrderId) ?? null,
    [displayedOrders, selectedOrderId],
  );

  const closingOrder = useMemo(
    () =>
      !selectedOrder && closingOrderId
        ? (displayedOrders.find((order) => order.id === closingOrderId) ?? null)
        : null,
    [displayedOrders, selectedOrder, closingOrderId],
  );

  const desktopDetailOrder = selectedOrder ?? closingOrder;

  const activeMeta = BOARD_TAB_META[activeStatus];
  const visibleTabs: BoardTabStatus[] = showFutureOrders
    ? [...BOARD_TAB_ORDER, 'scheduled']
    : BOARD_TAB_ORDER;

  function clearCloseTimer() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function triggerCloseOrder(orderId: string) {
    clearCloseTimer();
    playOrderCollapseSound();
    setClosingOrderId(orderId);
    setSelectedOrderId(null);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setClosingOrderId(null);
    }, 240);
  }

  function handleToggleFutureOrders() {
    setShowFutureOrders((prev) => {
      const next = !prev;
      if (!next && activeStatus === 'scheduled') {
        clearCloseTimer();
        setActiveStatus('available');
        setSelectedOrderId(null);
        setClosingOrderId(null);
      }
      return next;
    });
  }

  function handleToggleSelectOrder(order: Order) {
    if (
      (order.status === 'available' && order.availableUnread) ||
      (order.status === 'accepted' && order.acceptedUnread)
    ) {
      onMarkOrderRead(order.id);
    }
    if (selectedOrderId === order.id) {
      triggerCloseOrder(order.id);
      return;
    }
    clearCloseTimer();
    setClosingOrderId(null);
    playOrderExpandSound();
    setSelectedOrderId(order.id);
  }

  function handleToggleUnitGroup(unitKey: string, groupOrders: Order[]) {
    const willCollapse = !collapsedUnits[unitKey];
    setCollapsedUnits((prev) => ({
      ...prev,
      [unitKey]: willCollapse,
    }));
    if (
      willCollapse &&
      selectedOrderId &&
      groupOrders.some((o) => o.id === selectedOrderId)
    ) {
      clearCloseTimer();
      setSelectedOrderId(null);
      setClosingOrderId(null);
    }
  }

  function renderFullOrderCard(order: Order, inlineMobile: boolean) {
    const persona = personaById.get(order.personaId);
    const unit = persona ? unitById.get(persona.unitId) : undefined;
    const orderType = typeById.get(order.orderTypeId);
    const orderSeriesSummary = order.seriesId
      ? seriesSummaryById.get(order.seriesId)
      : undefined;
    const orderAttachments = attachmentsByOrderId.get(order.id) ?? [];
    const isBusy = busyOrderId === order.id;

    const countdown =
      order.isTimed &&
      order.deadlineAt &&
      (order.status === 'available' || order.status === 'accepted')
        ? formatCountdownHint(order.deadlineAt)
        : null;

    const isFinalized =
      order.status === 'completed' ||
      order.status === 'failed' ||
      order.status === 'expired' ||
      order.status === 'cancelled';

    const bonusPreview =
      !isFinalized && order.bonusMode !== 'none'
        ? evaluateBonusLikes(order)
        : null;

    const displayBaseLikes =
      order.status === 'completed'
        ? order.awardedBaseLikes || order.baseLikes
        : order.baseLikes;

    const displayBonusLikes =
      order.status === 'completed'
        ? order.awardedBonusLikes + order.seriesBonusLikes
        : !isFinalized && bonusPreview
          ? bonusPreview.bonusLikes
          : 0;

    const hasSpecialFlags =
      (order.isTimed && order.autoAccept) ||
      order.releaseNextOnFailOrExpire ||
      Boolean(order.recurringRuleId) ||
      Boolean(order.clonedFromOrderId);

    const isEditable =
      order.status === 'scheduled' ||
      order.status === 'available' ||
      order.status === 'accepted' ||
      order.status === 'paused';

    const orderStatusMeta = ALL_STATUS_META[order.status];
    const secondTimeLabel = orderStatusMeta.endTimeLabel;

    const secondTimeValue = isFinalized
      ? formatTaiwanDateTime(order.endedAt)
      : order.status === 'scheduled'
        ? order.releaseAt
          ? formatTaiwanDateTime(order.releaseAt)
          : '待前單完成解鎖'
        : order.isTimed
          ? formatTaiwanDateTime(order.deadlineAt)
          : '無限時';

    const isUnread =
      (order.status === 'available' && order.availableUnread) ||
      (order.status === 'accepted' && order.acceptedUnread);

    return (
      <article
        key={order.id}
        className={`order-card status-${order.status}${
          isUnread ? ' unread-order' : ''
        }${inlineMobile ? ' inline-expanded' : ''}`}
        data-order-code={order.orderCode}
        title={
          inlineMobile
            ? '點擊卡片收合'
            : isUnread
              ? '點擊卡片標記為已讀'
              : undefined
        }
        onClick={
          inlineMobile
            ? () => triggerCloseOrder(order.id)
            : isUnread
              ? () => onMarkOrderRead(order.id)
              : undefined
        }
      >
        {isUnread && (
          <span className="order-new-badge" aria-label="未讀新訂單">
            NEW
          </span>
        )}
        <div className="order-card-top">
          <div className="order-code-group">
            <span className="order-code">{order.orderCode}</span>
            {orderType && (
              <span className="type-pill">
                <span
                  className="type-dot"
                  style={{ backgroundColor: orderType.color }}
                />
                {orderType.name}
              </span>
            )}
            {(CLOSED_STATUSES.includes(order.status) || order.status === 'paused') && (
              <span className={`flag-tag closed-pill-${order.status}`}>
                {orderStatusMeta.label}
              </span>
            )}
          </div>
          <div
            className="likes-split-badge"
            title={
              order.seriesBonusLikes > 0
                ? `基礎 ${displayBaseLikes.toLocaleString()} + 訂單獎勵 ${order.awardedBonusLikes.toLocaleString()} + 系列完工獎勵 ${order.seriesBonusLikes.toLocaleString()} 讚`
                : displayBonusLikes > 0
                  ? `基礎 ${displayBaseLikes.toLocaleString()} + 獎勵 ${displayBonusLikes.toLocaleString()} 讚`
                  : `基礎 ${displayBaseLikes.toLocaleString()} 讚`
            }
          >
            <span
              className={`likes-base-part${displayBonusLikes > 0 ? ' has-bonus' : ''}`}
            >
              <ThumbsUp size={13} />
              <span>{displayBaseLikes.toLocaleString()}</span>
            </span>
            {displayBonusLikes > 0 && (
              <span className="likes-bonus-part">
                +{displayBonusLikes.toLocaleString()}
              </span>
            )}
          </div>
        </div>

        {orderSeriesSummary && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
              alignItems: 'center',
            }}
          >
            <button
              type="button"
              className="series-pill"
              data-series-id={order.seriesId ?? undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (order.seriesId) onOpenSeriesDetail(order.seriesId);
              }}
            >
              <Layers size={12} />
              <span>
                系列 {order.seriesPosition}/{orderSeriesSummary.totalCount} ·{' '}
                {orderSeriesSummary.series.title}
              </span>
            </button>
            {orderSeriesSummary.isTimedSeries &&
              !isFinalized &&
              orderSeriesSummary.finalDeadlineAt && (
                <span className="flag-tag timed-series">
                  限時系列 · 最終截止{' '}
                  {formatTaiwanDateTime(orderSeriesSummary.finalDeadlineAt)}
                </span>
              )}
          </div>
        )}

        <div className="order-header-block">
          <h2 className="order-title">{order.title}</h2>
          {order.description && (
            <div className="order-desc-box">
              <p className="order-desc">{order.description}</p>
            </div>
          )}
        </div>

        {orderAttachments.length > 0 && (
          <div
            className="order-attachments-strip"
            onClick={(e) => e.stopPropagation()}
          >
            {orderAttachments.map((att) => (
              <HoverImageTrigger
                key={att.id}
                src={att.publicUrl}
                alt={att.fileName}
                caption={`${order.orderCode} 附件：${att.fileName}`}
                previewMaxSize={400}
                enableLightboxOnClick
                className="attachment-thumb-btn"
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

        {hasSpecialFlags && (
          <div className="order-flags">
            {order.recurringRuleId && (
              <span className="flag-tag">
                <Repeat size={11} />
                週期例行
                {order.recurringOccurrenceDate ? ` (${order.recurringOccurrenceDate})` : ''}
              </span>
            )}
            {order.isTimed && order.autoAccept && (
              <span className="flag-tag auto">
                <Zap size={11} />
                自動強制接
              </span>
            )}
            {order.releaseNextOnFailOrExpire && (
              <span className="flag-tag">失敗／取消／過期續放下一單</span>
            )}
            {order.clonedFromOrderId && (
              <span className="flag-tag">重發新單</span>
            )}
          </div>
        )}

        <div className="order-card-lower">
          <div className="persona-line">
            <PersonaAvatar
              name={persona?.name ?? '?'}
              avatarUrl={persona?.avatarUrl ?? null}
              size="card"
            />
            <div className="persona-meta persona-meta-stacked">
              <span className="persona-name">
                {persona?.name ?? '未知分身'}
              </span>
              <span className="persona-unit">
                {unit?.name ?? '未分類'}
                {persona?.title?.trim() ? ` · ${persona.title.trim()}` : ''}
              </span>
            </div>
          </div>

          <div className="order-times">
            <div>
              <span className="time-cell-label">發出時間</span>
              <span className="time-cell-value">
                {formatTaiwanDateTime(order.createdAt)}
              </span>
            </div>
            <div>
              <span className="time-cell-label">{secondTimeLabel}</span>
              <span
                className={`time-cell-value${countdown?.isUrgent ? ' urgent' : ''}`}
              >
                {secondTimeValue}
              </span>
            </div>
          </div>

          <div className="order-card-footer">
            <div
              className="order-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {order.status === 'scheduled' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isBusy}
                    onClick={() => onReleaseNow(order.id)}
                  >
                    <Play size={13} />
                    立即釋出
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="cancel-order"
                    disabled={isBusy}
                    onClick={() => onCancel(order.id)}
                  >
                    <XCircle size={13} />
                    取消訂單
                  </button>
                </>
              )}

              {order.status === 'available' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isBusy}
                    onClick={() => onAccept(order.id)}
                  >
                    承接訂單
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="pause-order"
                    disabled={isBusy}
                    onClick={() => onPause(order.id)}
                  >
                    <Pause size={13} />
                    暫停
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="cancel-order"
                    disabled={isBusy}
                    onClick={() => onCancel(order.id)}
                  >
                    <XCircle size={13} />
                    取消訂單
                  </button>
                </>
              )}

              {order.status === 'accepted' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={isBusy}
                    onClick={() => onComplete(order.id)}
                  >
                    <CheckCircle2 size={14} />
                    交付結案
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={isBusy}
                    onClick={() => onReturn(order.id)}
                  >
                    <RotateCcw size={14} />
                    退回待承接
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="pause-order"
                    disabled={isBusy}
                    onClick={() => onPause(order.id)}
                  >
                    <Pause size={13} />
                    暫停
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={isBusy}
                    onClick={() => onFail(order.id)}
                  >
                    <XCircle size={14} />
                    宣告失敗
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="cancel-order"
                    disabled={isBusy}
                    onClick={() => onCancel(order.id)}
                  >
                    取消訂單
                  </button>
                </>
              )}

              {order.status === 'paused' && (
                <>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    data-action="resume-order"
                    disabled={isBusy}
                    onClick={() => onResume(order.id)}
                  >
                    <Play size={13} />
                    恢復至待承接
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    data-action="cancel-order"
                    disabled={isBusy}
                    onClick={() => onCancel(order.id)}
                  >
                    <XCircle size={13} />
                    取消訂單
                  </button>
                </>
              )}

              {order.status === 'completed' && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-action="reopen-order"
                  disabled={isBusy}
                  onClick={() => onReopen(order.id)}
                >
                  <RotateCcw size={14} />
                  退回已承接
                </button>
              )}

              {(order.status === 'failed' || order.status === 'cancelled') && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  data-action="restore-order"
                  disabled={isBusy}
                  onClick={() => onRestore(order.id)}
                >
                  <RotateCcw size={14} />
                  {order.status === 'failed' ? '退回已承接' : '恢復至待承接'}
                </button>
              )}

              {isEditable && (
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

              {CLOSED_STATUSES.includes(order.status) && (
                <button
                  type="button"
                  className="btn btn-amber btn-sm"
                  disabled={isBusy}
                  onClick={() => onCloneOrder(order)}
                >
                  <CopyPlus size={14} />
                  複製重發
                </button>
              )}
            </div>

            <div
              className="order-level-display"
              data-level={order.difficulty}
              style={{ color: getDifficultyColor(order.difficulty) }}
              aria-label={`難度等級 LV.${order.difficulty}`}
            >
              LV.{order.difficulty}
            </div>
          </div>
        </div>
      </article>
    );
  }

  function renderCompactOrderSlot(order: Order) {
    const orderType = typeById.get(order.orderTypeId);
    const isSelected = selectedOrder?.id === order.id;
    const isClosingInline = closingOrder?.id === order.id;
    const showInlineDetail = isSelected || isClosingInline;
    const isUnread =
      (order.status === 'available' && order.availableUnread) ||
      (order.status === 'accepted' && order.acceptedUnread);
    const closedBandClass =
      activeStatus === 'closed' ? ` closed-band-${order.status}` : '';

    return (
      <div key={order.id} className="order-list-slot" role="listitem">
        <button
          type="button"
          className={`order-compact-row status-${order.status}${closedBandClass}${
            showInlineDetail ? ' selected' : ''
          }${isUnread ? ' unread-order' : ''}`}
          data-order-code={order.orderCode}
          aria-expanded={isSelected}
          title={
            order.isTimed && order.deadlineAt
              ? `${order.title}（截止：${formatTaiwanDateTime(order.deadlineAt)}）`
              : order.title
          }
          onClick={() => handleToggleSelectOrder(order)}
        >
          {isUnread && (
            <span className="order-new-badge" aria-label="未讀新訂單">
              NEW
            </span>
          )}
          <span
            className="compact-type-dot"
            style={{
              backgroundColor: orderType?.color ?? 'var(--accent-slate)',
            }}
            title={orderType?.name ?? '未分類'}
          />
          <span className="compact-order-title">{order.title}</span>
          {(order.seriesId || order.recurringRuleId) && (
            <span className="compact-origin-icons" aria-hidden="true">
              {order.seriesId && <Layers size={13} />}
              {order.recurringRuleId && <Repeat size={13} />}
            </span>
          )}
          <span className="compact-timer-slot" aria-hidden={!order.isTimed}>
            {order.isTimed && (
              <Timer
                size={20}
                strokeWidth={2.2}
                className="compact-timer-icon"
                aria-label="限時任務"
              />
            )}
          </span>
          <span
            className="compact-level-display"
            data-level={order.difficulty}
            style={{ color: getDifficultyColor(order.difficulty) }}
          >
            LV.{order.difficulty}
          </span>
        </button>

        {showInlineDetail && (
          <div className="order-inline-detail">
            <div
              key={`${order.id}-${isClosingInline ? 'closing' : 'opening'}`}
              className={`order-detail-curtain ${
                isClosingInline ? 'is-closing' : 'is-opening'
              }`}
            >
              {renderFullOrderCard(order, true)}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <section aria-labelledby="board-heading">
      <div className="page-header">
        <div>
          <div className="page-eyebrow">DELIVERY TERMINAL // ORDERS</div>
          <h1 id="board-heading" className="page-title">
            任務終端機 // 配送訂單清單
          </h1>
          <p className="page-subtitle">{activeMeta.description}</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            id="toggle-show-future-orders"
            className={`future-toggle-btn ${showFutureOrders ? 'active' : ''}`}
            aria-pressed={showFutureOrders}
            onClick={handleToggleFutureOrders}
          >
            {showFutureOrders ? <Eye size={15} /> : <EyeOff size={15} />}
            <span>顯示未來訂單</span>
            <span className="tab-count">{tabCounts.scheduled}</span>
          </button>
          <button
            type="button"
            id="btn-open-series-list"
            className="btn btn-ghost btn-sm"
            onClick={() => setSeriesListOpen(true)}
          >
            <Layers size={15} />
            <span>系列總覽</span>
            <span className="tab-count">{series.length}</span>
          </button>
          <button
            type="button"
            id="btn-new-series-order"
            className="btn btn-primary"
            onClick={onOpenNewSeries}
          >
            <Layers size={15} />
            開立系列訂單
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenNewOrder}
          >
            <Plus size={16} />
            開立新訂單
          </button>
        </div>
      </div>

      {/* Status Tabs (5 Core + Conditional Scheduled Tab) */}
      <div className="status-tabs" role="tablist" aria-label="訂單狀態分類">
        {visibleTabs.map((statusKey) => {
          const meta = BOARD_TAB_META[statusKey];
          const tabCount =
            statusKey === 'paused'
              ? tabCounts.paused + pausedRecurringRules.length
              : tabCounts[statusKey];
          return (
            <button
              key={statusKey}
              id={`tab-${statusKey}`}
              type="button"
              role="tab"
              aria-selected={activeStatus === statusKey}
              className={`status-tab ${activeStatus === statusKey ? 'active' : ''}`}
              onClick={() => {
                setActiveStatus(statusKey);
                setSelectedOrderId(null);
              }}
            >
              <span>{meta.label}</span>
              <span className="tab-count">{tabCount}</span>
              {statusKey === 'available' && unreadAvailableCount > 0 && (
                <span
                  id="tab-available-unread-badge"
                  className="unread-dot-badge"
                  aria-label={`待承接未讀新訂單 ${unreadAvailableCount} 筆`}
                >
                  {unreadAvailableCount}
                </span>
              )}
              {statusKey === 'accepted' && unreadAcceptedCount > 0 && (
                <span
                  id="tab-accepted-unread-badge"
                  className="unread-dot-badge"
                  aria-label={`已承接未讀新訂單 ${unreadAcceptedCount} 筆`}
                >
                  {unreadAcceptedCount}
                </span>
              )}
              {statusKey === 'paused' && pausedReminderCount > 0 && (
                <span
                  id="tab-paused-reminder-badge"
                  className="unread-dot-badge"
                  aria-label={`尚有已暫停項目 ${pausedReminderCount} 筆待恢復`}
                >
                  {pausedReminderCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Filter & Sort Toolbar */}
      <div className="toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">篩選</span>
          <select
            id="filter-persona-select"
            aria-label="依分身篩選"
            className="select-control"
            value={filterPersonaId}
            onChange={(e) => setFilterPersonaId(e.target.value)}
          >
            <option value="all">全部委託分身</option>
            {personas.map((persona) => {
              const unit = unitById.get(persona.unitId);
              return (
                <option key={persona.id} value={persona.id}>
                  {persona.name}（{unit?.name ?? '未分類'}
                  {persona.title?.trim() ? ` · ${persona.title.trim()}` : ''}）
                </option>
              );
            })}
          </select>

          <select
            id="filter-type-select"
            aria-label="依訂單類型篩選"
            className="select-control"
            value={filterTypeId}
            onChange={(e) => setFilterTypeId(e.target.value)}
          >
            <option value="all">全部訂單類型</option>
            {orderTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            id="btn-manage-order-types"
            className="btn btn-ghost btn-sm"
            onClick={() => setTypeModalOpen(true)}
          >
            <Tag size={14} />
            自訂訂單類型
          </button>
        </div>

        <div className="toolbar-group">
          <span className="toolbar-label">排序</span>
          <select
            id="sort-field-select"
            aria-label="排序欄位"
            className="select-control"
            value={sortBy}
            onChange={(e) => {
              const nextField = e.target.value as SortField;
              setSortPref((prev) => ({
                sortBy: nextField,
                sortDirection: nextField === 'unit' ? 'asc' : prev.sortDirection,
              }));
            }}
          >
            <option value="createdAt">發出時間</option>
            <option value="endTime">結束時間（截止 / 結算）</option>
            <option value="difficulty">難度等級</option>
            <option value="unit">所屬單位</option>
          </select>

          <button
            id="sort-direction-btn"
            type="button"
            className="btn btn-sm"
            onClick={() =>
              setSortPref((prev) => ({
                ...prev,
                sortDirection: prev.sortDirection === 'desc' ? 'asc' : 'desc',
              }))
            }
          >
            {sortBy === 'unit' ? (
              sortDirection === 'asc' ? (
                <>
                  <ArrowUp size={14} />
                  A → Z（正向）
                </>
              ) : (
                <>
                  <ArrowDown size={14} />
                  Z → A（反向）
                </>
              )
            ) : sortDirection === 'desc' ? (
              <>
                <ArrowDown size={14} />
                反向（高 / 新優先）
              </>
            ) : (
              <>
                <ArrowUp size={14} />
                正向（低 / 舊優先）
              </>
            )}
          </button>
        </div>
      </div>

      {/* Paused Recurring Rules Quick Resume Panel */}
      {activeStatus === 'paused' && pausedRecurringRules.length > 0 && (
        <div className="panel paused-rules-panel" id="paused-recurring-panel">
          <div className="paused-rules-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Repeat size={16} style={{ color: 'var(--accent-amber)' }} />
              <strong>已暫停的週期排程（{pausedRecurringRules.length} 項）</strong>
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              恢復啟用後紅點提醒才會消除
            </span>
          </div>
          <div className="paused-rules-list">
            {pausedRecurringRules.map((rule) => {
              const p = personaById.get(rule.personaId);
              return (
                <div
                  key={rule.id}
                  className="paused-rule-row"
                  data-paused-rule-id={rule.id}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{rule.title}</div>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {p?.name ?? '未知分身'} · {formatRecurrenceSummary(rule)}
                    </div>
                  </div>
                  {onToggleRecurringRuleActive && (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      data-action="resume-paused-rule"
                      onClick={() => onToggleRecurringRuleActive(rule.id, true)}
                    >
                      <Play size={13} />
                      恢復啟用
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Orders Grid */}
      {displayedOrders.length === 0 ? (
        isEmptyWorkspace && activeStatus === 'available' && onBootstrapStarter ? (
          <div className="empty-state" style={{ textAlign: 'left', maxWidth: 640 }}>
            <div className="page-eyebrow">INITIAL TERMINAL SETUP</div>
            <h2 className="panel-title" style={{ marginTop: 2 }}>
              歡迎來到 Bridges Terminal 雲端工作區！
            </h2>
            <p style={{ margin: '0 0 16px', color: 'var(--text-secondary)' }}>
              目前這個帳號是全新的空白空間。建議先一鍵建立常用單位（家人、蝦皮經營團隊、CBG 研發／行銷團隊）與訂單類型（工作、生活、學習），接著建立第一個委託分身即可開始接單！
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                id="btn-bootstrap-starter"
                className="btn btn-primary"
                disabled={bootstrapping}
                onClick={async () => {
                  setBootstrapping(true);
                  try {
                    await onBootstrapStarter();
                  } finally {
                    setBootstrapping(false);
                  }
                }}
              >
                <Zap size={16} />
                {bootstrapping ? '建立中...' : '一鍵建立常用單位與訂單類型'}
              </button>
              {onNavigateToPersonas && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={onNavigateToPersonas}
                >
                  自行前往「分身與單位」設定
                </button>
              )}
            </div>
          </div>
        ) : activeStatus === 'paused' && pausedRecurringRules.length > 0 ? null : (
          <div className="empty-state">
            <p style={{ margin: '0 0 12px', fontSize: 16 }}>
              「{activeMeta.label}」目前沒有符合條件的訂單。
            </p>
            {activeStatus === 'available' && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onOpenNewOrder}
              >
                <Plus size={15} />
                立即建立一張新訂單
              </button>
            )}
          </div>
        )
      ) : (
        <div className="order-board-workspace">
          <div
            className="order-master-list"
            role={sortBy === 'unit' ? undefined : 'list'}
          >
            {sortBy === 'unit'
              ? unitGroups.map((group) => {
                  const isCollapsed = Boolean(collapsedUnits[group.unitKey]);
                  return (
                    <div
                      key={group.unitKey}
                      className="unit-order-group"
                      data-unit-group={group.unitName}
                    >
                      <button
                        type="button"
                        className={`unit-group-header${isCollapsed ? ' collapsed' : ''}`}
                        aria-expanded={!isCollapsed}
                        onClick={() => handleToggleUnitGroup(group.unitKey, group.orders)}
                      >
                        <span className="unit-group-title-wrap">
                          {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                          <span className="unit-group-name">{group.unitName}</span>
                        </span>
                        <span className="unit-group-meta">
                          <span className="unit-group-sub">LV 低→高</span>
                          <span className="unit-group-count">{group.orders.length}</span>
                        </span>
                      </button>
                      {!isCollapsed && (
                        <div className="unit-group-items" role="list">
                          {group.orders.map((order) => renderCompactOrderSlot(order))}
                        </div>
                      )}
                    </div>
                  );
                })
              : displayedOrders.map((order) => renderCompactOrderSlot(order))}
          </div>

          <div className="order-desktop-detail-pane">
            {desktopDetailOrder && (
              <div
                key={`${desktopDetailOrder.id}-${closingOrder ? 'closing' : 'opening'}`}
                className={`order-detail-curtain ${
                  closingOrder ? 'is-closing' : 'is-opening'
                }`}
              >
                {renderFullOrderCard(desktopDetailOrder, false)}
              </div>
            )}
          </div>
        </div>
      )}

      {seriesListOpen && (
        <div
          id="series-directory-modal"
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="series-directory-title"
        >
          <div className="modal-dialog">
            <div className="modal-header">
              <div>
                <div className="page-eyebrow">ORDER SERIES DIRECTORY</div>
                <h2 id="series-directory-title" className="modal-title">
                  系列訂單總覽
                </h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="關閉系列總覽"
                onClick={() => setSeriesListOpen(false)}
              >
                <X size={20} />
              </button>
            </div>

            {seriesSummaries.length === 0 ? (
              <div className="empty-state">
                <p style={{ margin: '0 0 12px' }}>目前尚未開立任何系列訂單。</p>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setSeriesListOpen(false);
                    onOpenNewSeries();
                  }}
                >
                  <Plus size={14} />
                  開立第一個系列訂單
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {seriesSummaries.map((sum) => {
                  const p = personaById.get(sum.series.personaId);
                  const u = p ? unitById.get(p.unitId) : undefined;
                  return (
                    <div
                      key={sum.series.id}
                      className="panel"
                      style={{
                        padding: 14,
                        backgroundColor: 'var(--bg-elevated)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <PersonaAvatar
                            name={p?.name ?? '?'}
                            avatarUrl={p?.avatarUrl ?? null}
                            size="sm"
                          />
                          <div>
                            <div style={{ fontWeight: 700 }}>{sum.series.title}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              {p?.name ?? '未知分身'}
                              {u || p?.title?.trim()
                                ? `（${u?.name ?? '未分類'}${p?.title?.trim() ? ` · ${p.title.trim()}` : ''}）`
                                : ''}{' '}
                              · {sum.completedCount}/{sum.totalCount} 單完成
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setSeriesListOpen(false);
                            onOpenSeriesDetail(sum.series.id);
                          }}
                        >
                          進入系列細節
                        </button>
                      </div>
                      {sum.isTimedSeries && sum.finalDeadlineAt && (
                        <div className="flag-tag timed-series" style={{ alignSelf: 'flex-start' }}>
                          限時系列 · 最終截止 {formatTaiwanDateTime(sum.finalDeadlineAt)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {typeModalOpen && (
        <div
          id="order-types-modal"
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-types-modal-title"
        >
          <div className="modal-dialog">
            <div className="modal-header">
              <div>
                <div className="page-eyebrow">CUSTOM ORDER TYPES</div>
                <h2 id="order-types-modal-title" className="modal-title">
                  自訂訂單類型管理
                </h2>
              </div>
              <button
                type="button"
                id="order-types-modal-close"
                className="icon-btn"
                aria-label="關閉視窗"
                onClick={() => setTypeModalOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            <OrderTypeManager
              orderTypes={orderTypes}
              onCreateOrderType={onCreateOrderType}
              onUpdateOrderType={onUpdateOrderType}
              onDeleteOrderType={onDeleteOrderType}
            />
          </div>
        </div>
      )}
    </section>
  );
}
