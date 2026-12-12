import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CopyPlus,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Play,
  Plus,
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
  SeriesSummary,
  SortDirection,
  SortField,
  Unit,
} from '../types/domain';
import {
  ALL_STATUS_META,
  BOARD_STATUS_ORDER,
  getDifficultyColor,
  STATUS_META,
} from '../lib/constants';
import {
  computeSeriesSummary,
  evaluateBonusLikes,
  sortOrders,
} from '../lib/orderEngine';
import {
  formatCountdownHint,
  formatTaiwanDateTime,
} from '../lib/taiwanTime';
import { HoverImageTrigger } from './ImageZoomPreview';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface OrderBoardViewProps {
  orders: Order[];
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  series?: OrderSeries[];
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
  onMarkAcceptedRead: (orderId: string) => void;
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
  onMarkAcceptedRead,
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
  const [sortBy, setSortBy] = useState<SortField>('createdAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [bootstrapping, setBootstrapping] = useState(false);
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [seriesListOpen, setSeriesListOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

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

  const statusCounts = useMemo(() => {
    const counts: Record<BoardTabStatus, number> = {
      available: 0,
      accepted: 0,
      completed: 0,
      failed: 0,
      expired: 0,
      scheduled: 0,
    };
    for (const order of orders) {
      counts[order.status] += 1;
    }
    return counts;
  }, [orders]);

  const unreadAcceptedCount = useMemo(
    () =>
      orders.filter((order) => order.status === 'accepted' && order.acceptedUnread)
        .length,
    [orders],
  );

  const displayedOrders = useMemo(() => {
    const filtered = orders.filter((order) => {
      if (order.status !== activeStatus) return false;
      if (filterPersonaId !== 'all' && order.personaId !== filterPersonaId) {
        return false;
      }
      if (filterTypeId !== 'all' && order.orderTypeId !== filterTypeId) {
        return false;
      }
      return true;
    });
    return sortOrders(filtered, sortBy, sortDirection);
  }, [orders, activeStatus, filterPersonaId, filterTypeId, sortBy, sortDirection]);

  const selectedOrder = useMemo(
    () => displayedOrders.find((order) => order.id === selectedOrderId) ?? null,
    [displayedOrders, selectedOrderId],
  );

  const activeMeta = ALL_STATUS_META[activeStatus];
  const visibleTabs: BoardTabStatus[] = showFutureOrders
    ? [...BOARD_STATUS_ORDER, 'scheduled']
    : BOARD_STATUS_ORDER;

  function handleToggleFutureOrders() {
    setShowFutureOrders((prev) => {
      const next = !prev;
      if (!next && activeStatus === 'scheduled') {
        setActiveStatus('available');
        setSelectedOrderId(null);
      }
      return next;
    });
  }

  function handleToggleSelectOrder(order: Order) {
    if (order.status === 'accepted' && order.acceptedUnread) {
      onMarkAcceptedRead(order.id);
    }
    setSelectedOrderId((prev) => (prev === order.id ? null : order.id));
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
      order.status === 'expired';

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
        ? order.awardedBonusLikes
        : !isFinalized && bonusPreview
          ? bonusPreview.bonusLikes
          : 0;

    const hasSpecialFlags =
      (order.isTimed && order.autoAccept) ||
      order.releaseNextOnFailOrExpire ||
      Boolean(order.clonedFromOrderId);

    const isEditable =
      order.status === 'scheduled' ||
      order.status === 'available' ||
      order.status === 'accepted';

    const secondTimeLabel =
      order.status === 'scheduled' ? '預定釋出' : activeMeta.endTimeLabel;

    const secondTimeValue = isFinalized
      ? formatTaiwanDateTime(order.endedAt)
      : order.status === 'scheduled'
        ? order.releaseAt
          ? formatTaiwanDateTime(order.releaseAt)
          : '待前單完成解鎖'
        : order.isTimed
          ? formatTaiwanDateTime(order.deadlineAt)
          : '無限時';

    const isUnreadAccepted =
      order.status === 'accepted' && order.acceptedUnread;

    return (
      <article
        key={order.id}
        className={`order-card status-${order.status}${
          isUnreadAccepted ? ' unread-accepted' : ''
        }${inlineMobile ? ' inline-expanded' : ''}`}
        data-order-code={order.orderCode}
        title={
          inlineMobile
            ? '點擊卡片收合'
            : isUnreadAccepted
              ? '點擊卡片標記為已讀'
              : undefined
        }
        onClick={
          inlineMobile
            ? () => setSelectedOrderId(null)
            : isUnreadAccepted
              ? () => onMarkAcceptedRead(order.id)
              : undefined
        }
      >
        {isUnreadAccepted && (
          <span className="order-unread-triangle" aria-hidden="true" />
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
          </div>
          <div
            className="likes-split-badge"
            title={
              displayBonusLikes > 0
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
            {order.isTimed && order.autoAccept && (
              <span className="flag-tag auto">
                <Zap size={11} />
                自動強制接
              </span>
            )}
            {order.releaseNextOnFailOrExpire && (
              <span className="flag-tag">失敗／過期續放下一單</span>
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

              {order.status === 'available' && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isBusy}
                  onClick={() => onAccept(order.id)}
                >
                  承接訂單
                </button>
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
                    className="btn btn-danger btn-sm"
                    disabled={isBusy}
                    onClick={() => onFail(order.id)}
                  >
                    <XCircle size={14} />
                    宣告失敗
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

              {(order.status === 'failed' || order.status === 'expired') && (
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
            <span className="tab-count">{statusCounts.scheduled}</span>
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
            className="btn btn-ghost"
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
          const meta =
            statusKey === 'scheduled'
              ? ALL_STATUS_META.scheduled
              : STATUS_META[statusKey];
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
              <span className="tab-count">{statusCounts[statusKey]}</span>
              {statusKey === 'accepted' && unreadAcceptedCount > 0 && (
                <span
                  id="tab-accepted-unread-badge"
                  className="unread-dot-badge"
                  aria-label={`未讀新訂單 ${unreadAcceptedCount} 筆`}
                >
                  {unreadAcceptedCount}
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
            onChange={(e) => setSortBy(e.target.value as SortField)}
          >
            <option value="createdAt">發出時間</option>
            <option value="endTime">結束時間（截止 / 結算）</option>
            <option value="difficulty">難度等級</option>
          </select>

          <button
            id="sort-direction-btn"
            type="button"
            className="btn btn-sm"
            onClick={() =>
              setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
            }
          >
            {sortDirection === 'desc' ? (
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
        ) : (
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
          <div className="order-master-list" role="list">
            {displayedOrders.map((order) => {
              const orderType = typeById.get(order.orderTypeId);
              const isSelected = selectedOrder?.id === order.id;
              const isUnreadAccepted =
                order.status === 'accepted' && order.acceptedUnread;

              return (
                <div key={order.id} className="order-list-slot" role="listitem">
                  <button
                    type="button"
                    className={`order-compact-row status-${order.status}${
                      isSelected ? ' selected' : ''
                    }${isUnreadAccepted ? ' unread-accepted' : ''}`}
                    data-order-code={order.orderCode}
                    aria-expanded={isSelected}
                    title={
                      order.isTimed && order.deadlineAt
                        ? `${order.title}（截止：${formatTaiwanDateTime(order.deadlineAt)}）`
                        : order.title
                    }
                    onClick={() => handleToggleSelectOrder(order)}
                  >
                    {isUnreadAccepted && (
                      <span className="order-unread-triangle" aria-hidden="true" />
                    )}
                    <span
                      className="compact-type-dot"
                      style={{
                        backgroundColor: orderType?.color ?? 'var(--accent-slate)',
                      }}
                      title={orderType?.name ?? '未分類'}
                    />
                    <span className="compact-order-title">{order.title}</span>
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

                  {isSelected && (
                    <div className="order-inline-detail">
                      {renderFullOrderCard(order, true)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="order-desktop-detail-pane">
            {selectedOrder && renderFullOrderCard(selectedOrder, false)}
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
