import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  CopyPlus,
  Plus,
  RotateCcw,
  Tag,
  ThumbsUp,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  ActiveBoardStatus,
  Order,
  OrderType,
  Persona,
  SortDirection,
  SortField,
  Unit,
} from '../types/domain';
import { BOARD_STATUS_ORDER, STATUS_META } from '../lib/constants';
import { sortOrders } from '../lib/orderEngine';
import { formatCountdownHint, formatTaiwanDateTime } from '../lib/taiwanTime';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface OrderBoardViewProps {
  orders: Order[];
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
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
  onCloneOrder: (order: Order) => void;
  onOpenNewOrder: () => void;
}

export function OrderBoardView({
  orders,
  personas,
  units,
  orderTypes,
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
  onCloneOrder,
  onOpenNewOrder,
}: OrderBoardViewProps) {
  const [activeStatus, setActiveStatus] = useState<ActiveBoardStatus>('available');
  const [filterPersonaId, setFilterPersonaId] = useState<string>('all');
  const [filterTypeId, setFilterTypeId] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortField>('createdAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [bootstrapping, setBootstrapping] = useState(false);
  const [typeModalOpen, setTypeModalOpen] = useState(false);

  const personaById = useMemo(
    () => new Map(personas.map((p) => [p.id, p])),
    [personas],
  );
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const typeById = useMemo(
    () => new Map(orderTypes.map((t) => [t.id, t])),
    [orderTypes],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<ActiveBoardStatus, number> = {
      available: 0,
      accepted: 0,
      completed: 0,
      failed: 0,
      expired: 0,
    };
    for (const order of orders) {
      if (order.status !== 'scheduled') {
        counts[order.status] += 1;
      }
    }
    return counts;
  }, [orders]);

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

  const activeMeta = STATUS_META[activeStatus];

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
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenNewOrder}
        >
          <Plus size={16} />
          開立新訂單
        </button>
      </div>

      {/* 5 Status Tabs */}
      <div className="status-tabs" role="tablist" aria-label="訂單狀態分類">
        {BOARD_STATUS_ORDER.map((statusKey) => {
          const meta = STATUS_META[statusKey];
          return (
            <button
              key={statusKey}
              id={`tab-${statusKey}`}
              type="button"
              role="tab"
              aria-selected={activeStatus === statusKey}
              className={`status-tab ${activeStatus === statusKey ? 'active' : ''}`}
              onClick={() => setActiveStatus(statusKey)}
            >
              <span>{meta.label}</span>
              <span className="tab-count">{statusCounts[statusKey]}</span>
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
                  {persona.name}（{unit?.name ?? '未分類'}）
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
        <div className="order-list">
          {displayedOrders.map((order) => {
            const persona = personaById.get(order.personaId);
            const unit = persona ? unitById.get(persona.unitId) : undefined;
            const orderType = typeById.get(order.orderTypeId);
            const isBusy = busyOrderId === order.id;

            const countdown =
              order.isTimed &&
              order.deadlineAt &&
              (order.status === 'available' || order.status === 'accepted')
                ? formatCountdownHint(order.deadlineAt)
                : null;

            const secondTimeValue =
              order.status === 'completed' ||
              order.status === 'failed' ||
              order.status === 'expired'
                ? formatTaiwanDateTime(order.endedAt)
                : order.isTimed
                  ? formatTaiwanDateTime(order.deadlineAt)
                  : '無限時';

            return (
              <article
                key={order.id}
                className={`order-card status-${order.status}`}
                data-order-code={order.orderCode}
              >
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
                  <span className="difficulty-badge">
                    Lv.{order.difficulty} · <ThumbsUp size={12} />{' '}
                    {order.baseLikes.toLocaleString()}
                  </span>
                </div>

                <div>
                  <h2 className="order-title">{order.title}</h2>
                  {order.description && (
                    <p className="order-desc" style={{ marginTop: 6 }}>
                      {order.description}
                    </p>
                  )}
                </div>

                <div className="order-flags">
                  {order.isTimed ? (
                    <span className={`flag-tag ${countdown?.isUrgent ? 'urgent' : ''}`}>
                      <Clock size={11} />
                      {countdown ? countdown.label : '限時任務'}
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
                  {order.clonedFromOrderId && (
                    <span className="flag-tag">重發新單</span>
                  )}
                </div>

                <div className="persona-line">
                  <PersonaAvatar
                    name={persona?.name ?? '?'}
                    avatarUrl={persona?.avatarUrl ?? null}
                    size="sm"
                  />
                  <div className="persona-meta">
                    <span className="persona-name">
                      {persona?.name ?? '未知分身'}
                    </span>
                    <span className="persona-unit">
                      所屬單位：{unit?.name ?? '未分類'}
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
                    <span className="time-cell-label">
                      {activeMeta.endTimeLabel}
                    </span>
                    <span className="time-cell-value">{secondTimeValue}</span>
                  </div>
                </div>

                <div className="order-actions">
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
              </article>
            );
          })}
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
