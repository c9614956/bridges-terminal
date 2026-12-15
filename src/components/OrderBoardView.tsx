import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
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
  Search,
  Tag,
  ThumbsUp,
  Timer,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  BoardTabStatus,
  LikesLedgerEntry,
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  RecurringRule,
  SeriesSummary,
  SortDirection,
  SortField,
  TerminalMode,
  Unit,
  UnitInnerSortMode,
} from '../types/domain';
import {
  ALL_STATUS_META,
  BOARD_TAB_META,
  BOARD_TAB_ORDER,
  CLOSED_STATUSES,
  getDifficultyColor,
  PORTER_TAB_ORDER,
} from '../lib/constants';
import {
  computeSeriesSummary,
  evaluateBonusLikes,
  getSoftDeleteRemainingLabel,
  groupOrdersByUnit,
  sortOrders,
} from '../lib/orderEngine';
import { formatRecurrenceSummary } from '../lib/recurringEngine';
import {
  formatCountdownHint,
  formatTaiwanDateTime,
  getTaiwanDateString,
} from '../lib/taiwanTime';
import {
  playOrderCollapseSound,
  playOrderExpandSound,
} from '../lib/soundEffects';
import { AuroraBackdrop } from './AuroraBackdrop';
import { CircuitBackdrop } from './CircuitBackdrop';
import { HoverImageTrigger } from './ImageZoomPreview';
import { LikesLedgerView } from './LikesLedgerView';
import { OrderFireflyCanvas } from './OrderFireflyCanvas';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';
import { SeriesWaveCanvas } from './SeriesWaveCanvas';

const SORT_PREF_STORAGE_KEY = 'bridges_terminal_sort_pref_v1';
const UNIT_INNER_SORT_STORAGE_KEY = 'bridges_terminal_unit_inner_sort_v1';
const ADMIN_READ_STORAGE_KEY = 'bridges_terminal_admin_read_v1';

const UNIT_INNER_SORT_CYCLE: readonly UnitInnerSortMode[] = [
  'lv_desc',
  'lv_asc',
  'date_desc',
  'date_asc',
];

function loadSavedUnitInnerSort(): UnitInnerSortMode {
  try {
    const raw = window.localStorage.getItem(UNIT_INNER_SORT_STORAGE_KEY);
    if (raw && UNIT_INNER_SORT_CYCLE.includes(raw as UnitInnerSortMode)) {
      return raw as UnitInnerSortMode;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'lv_desc';
}

interface FlyingCardState {
  id: number;
  orderCode: string;
  title: string;
  difficulty: number;
  targetTab: BoardTabStatus;
  fromLeft: number;
  fromTop: number;
  fromWidth: number;
  fromHeight: number;
  dx: number;
  dy: number;
}

function loadAdminReadMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(ADMIN_READ_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return {};
}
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
  terminalMode: TerminalMode;
  orders: Order[];
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  series?: OrderSeries[];
  recurringRules?: RecurringRule[];
  attachments?: OrderAttachment[];
  ledger?: LikesLedgerEntry[];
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
  onSoftDeleteOrder: (orderId: string) => void;
  onRestoreDeletedOrder: (orderId: string) => void;
  onPermanentDeleteOrder: (orderId: string) => void;
  onToggleRecurringRuleActive?: (ruleId: string, isActive: boolean) => void;
  onMarkOrderRead: (orderId: string) => void;
  onReleaseNow: (orderId: string) => void;
  onEditOrder: (order: Order) => void;
  onCloneOrder: (order: Order) => void;
  onOpenNewOrder: () => void;
  onOpenNewSeries: () => void;
  onOpenRecurringModal: () => void;
  onOpenSeriesDetail: (seriesId: string) => void;
}

export function OrderBoardView({
  terminalMode,
  orders,
  personas,
  units,
  orderTypes,
  series = [],
  recurringRules = [],
  attachments = [],
  ledger = [],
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
  onSoftDeleteOrder,
  onRestoreDeletedOrder,
  onPermanentDeleteOrder,
  onToggleRecurringRuleActive,
  onMarkOrderRead,
  onReleaseNow,
  onEditOrder,
  onCloneOrder,
  onOpenNewOrder,
  onOpenNewSeries,
  onOpenRecurringModal,
  onOpenSeriesDetail,
}: OrderBoardViewProps) {
  const isAdmin = terminalMode === 'admin';
  const [activeStatus, setActiveStatus] = useState<BoardTabStatus>('available');
  const [showFutureOrders, setShowFutureOrders] = useState(isAdmin);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterUnitId, setFilterUnitId] = useState<string>('all');
  const [filterPersonaId, setFilterPersonaId] = useState<string>('all');
  const [filterTypeId, setFilterTypeId] = useState<string>('all');
  const [sortPref, setSortPref] = useState(loadSavedSortPreference);
  const { sortBy, sortDirection } = sortPref;
  const [unitInnerSort, setUnitInnerSort] = useState<UnitInnerSortMode>(
    loadSavedUnitInnerSort,
  );
  const [collapsedUnits, setCollapsedUnits] = useState<Record<string, boolean>>({});
  const [bootstrapping, setBootstrapping] = useState(false);
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [seriesListOpen, setSeriesListOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [closingOrderId, setClosingOrderId] = useState<string | null>(null);
  const [adminReadMap, setAdminReadMap] = useState<Record<string, string>>(loadAdminReadMap);
  const [flyingCard, setFlyingCard] = useState<FlyingCardState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const closeTimerRef = useRef<number | null>(null);
  const flyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(UNIT_INNER_SORT_STORAGE_KEY, unitInnerSort);
    } catch {
      // Ignore storage write errors
    }
  }, [unitInnerSort]);

  function cycleUnitInnerSort() {
    setUnitInnerSort((prev) => {
      const idx = UNIT_INNER_SORT_CYCLE.indexOf(prev);
      return UNIT_INNER_SORT_CYCLE[(idx + 1) % UNIT_INNER_SORT_CYCLE.length];
    });
  }

  function triggerFlyToTab(order: Order, targetTab: BoardTabStatus) {
    const cardEl =
      document.querySelector(
        `.order-desktop-detail-pane .order-card[data-order-code="${order.orderCode}"]`,
      ) ??
      document.querySelector(
        `.order-card[data-order-code="${order.orderCode}"]`,
      );
    const tabEl = document.getElementById(`tab-${targetTab}`);
    if (!cardEl || !tabEl) return;

    const cardRect = cardEl.getBoundingClientRect();
    const tabRect = tabEl.getBoundingClientRect();
    if (cardRect.width <= 0 || cardRect.height <= 0) return;

    const fromCenterX = cardRect.left + cardRect.width / 2;
    const fromCenterY = cardRect.top + cardRect.height / 2;
    const toCenterX = tabRect.left + tabRect.width / 2;
    const toCenterY = tabRect.top + tabRect.height / 2;

    if (flyTimerRef.current !== null) {
      window.clearTimeout(flyTimerRef.current);
    }
    setFlyingCard({
      id: Date.now(),
      orderCode: order.orderCode,
      title: order.title,
      difficulty: order.difficulty,
      targetTab,
      fromLeft: cardRect.left,
      fromTop: cardRect.top,
      fromWidth: cardRect.width,
      fromHeight: cardRect.height,
      dx: toCenterX - fromCenterX,
      dy: toCenterY - fromCenterY,
    });

    flyTimerRef.current = window.setTimeout(() => {
      flyTimerRef.current = null;
      setFlyingCard(null);
      tabEl.classList.remove('tab-arrival-pulse');
      void tabEl.offsetWidth;
      tabEl.classList.add('tab-arrival-pulse');
      window.setTimeout(() => {
        tabEl.classList.remove('tab-arrival-pulse');
      }, 420);
    }, 430);
  }

  useEffect(() => {
    try {
      window.localStorage.setItem(ADMIN_READ_STORAGE_KEY, JSON.stringify(adminReadMap));
    } catch {
      // Ignore storage write errors
    }
  }, [adminReadMap]);

  function isOrderUnreadForMode(order: Order): boolean {
    if (order.deletedAt) return false;
    if (isAdmin) {
      if (order.status !== 'available' && order.status !== 'accepted') return false;
      return adminReadMap[order.id] !== order.status;
    }
    return (
      (order.status === 'available' && order.availableUnread) ||
      (order.status === 'accepted' && order.acceptedUnread)
    );
  }

  function markOrderReadForMode(order: Order): void {
    if (!isOrderUnreadForMode(order)) return;
    if (isAdmin) {
      setAdminReadMap((prev) => ({
        ...prev,
        [order.id]: order.status,
      }));
    } else {
      onMarkOrderRead(order.id);
    }
  }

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
      settlement: 0,
      completed: 0,
      closed: 0,
      paused: 0,
      scheduled: 0,
      deleted: 0,
    };
    for (const order of orders) {
      if (order.deletedAt) {
        counts.deleted += 1;
        continue;
      }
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

  const settlementDwmCounts = useMemo(() => {
    const todayYmd = getTaiwanDateString(new Date(nowMs));
    const [y, m, d] = todayYmd.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const offsetFromMonday = dow === 0 ? -6 : 1 - dow;
    const mondayDt = new Date(Date.UTC(y, m - 1, d + offsetFromMonday));
    const sundayDt = new Date(Date.UTC(y, m - 1, d + offsetFromMonday + 6));
    const fmt = (dt: Date) =>
      `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    const weekMonday = fmt(mondayDt);
    const weekSunday = fmt(sundayDt);
    const monthPrefix = todayYmd.slice(0, 7);

    let day = 0;
    let week = 0;
    let month = 0;
    for (const order of orders) {
      if (order.deletedAt || order.status !== 'completed') continue;
      const ymd = getTaiwanDateString(new Date(order.endedAt ?? order.createdAt));
      if (ymd === todayYmd) day += 1;
      if (ymd >= weekMonday && ymd <= weekSunday) week += 1;
      if (ymd.startsWith(monthPrefix)) month += 1;
    }
    return { day, week, month };
  }, [orders, nowMs]);

  const unreadAvailableCount = useMemo(
    () =>
      orders.filter((order) => {
        if (order.deletedAt || order.status !== 'available') return false;
        return isAdmin
          ? adminReadMap[order.id] !== 'available'
          : order.availableUnread;
      }).length,
    [orders, isAdmin, adminReadMap],
  );

  const unreadAcceptedCount = useMemo(
    () =>
      orders.filter((order) => {
        if (order.deletedAt || order.status !== 'accepted') return false;
        return isAdmin
          ? adminReadMap[order.id] !== 'accepted'
          : order.acceptedUnread;
      }).length,
    [orders, isAdmin, adminReadMap],
  );

  const pausedReminderCount = tabCounts.paused + pausedRecurringRules.length;

  const filteredPersonasForUnit = useMemo(() => {
    if (filterUnitId === 'all') return personas;
    return personas.filter((p) => p.unitId === filterUnitId);
  }, [personas, filterUnitId]);

  const displayedOrders = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const filtered = orders.filter((order) => {
      if (activeStatus === 'deleted') {
        if (!order.deletedAt) return false;
      } else {
        if (order.deletedAt) return false;
        if (activeStatus === 'closed') {
          if (!CLOSED_STATUSES.includes(order.status)) return false;
        } else if (order.status !== activeStatus) {
          return false;
        }
      }
      if (filterUnitId !== 'all') {
        const persona = personaById.get(order.personaId);
        if (!persona || persona.unitId !== filterUnitId) return false;
      }
      if (filterPersonaId !== 'all' && order.personaId !== filterPersonaId) {
        return false;
      }
      if (filterTypeId !== 'all' && order.orderTypeId !== filterTypeId) {
        return false;
      }
      if (normalizedQuery) {
        const matchTitle = order.title.toLowerCase().includes(normalizedQuery);
        const matchCode = order.orderCode.toLowerCase().includes(normalizedQuery);
        const matchDesc = order.description.toLowerCase().includes(normalizedQuery);
        if (!matchTitle && !matchCode && !matchDesc) return false;
      }
      return true;
    });
    return sortOrders(filtered, sortBy, sortDirection, { personas, units });
  }, [
    orders,
    activeStatus,
    filterUnitId,
    filterPersonaId,
    filterTypeId,
    searchQuery,
    sortBy,
    sortDirection,
    personas,
    personaById,
    units,
  ]);

  const unitGroups = useMemo(
    () =>
      sortBy === 'unit'
        ? groupOrdersByUnit(
            displayedOrders,
            personas,
            units,
            sortDirection,
            unitInnerSort,
          )
        : [],
    [sortBy, displayedOrders, personas, units, sortDirection, unitInnerSort],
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
  const visibleTabs: BoardTabStatus[] = isAdmin
    ? [
        ...BOARD_TAB_ORDER,
        ...(showFutureOrders ? (['scheduled'] as BoardTabStatus[]) : []),
        'deleted',
      ]
    : PORTER_TAB_ORDER;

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
    markOrderReadForMode(order);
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

    const isUnread = isOrderUnreadForMode(order);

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
              ? () => markOrderReadForMode(order)
              : undefined
        }
      >
        {isUnread && (
          <span className="order-new-badge" aria-label="未讀新訂單">
            <span className="new-char">N</span>
            <span className="new-char">E</span>
            <span className="new-char">W</span>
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

          {order.deletedAt && (
            <div className="trash-retention-banner">
              <Trash2 size={14} />
              <span>
                已移至已刪除（{formatTaiwanDateTime(order.deletedAt)}）·{' '}
                <strong>{getSoftDeleteRemainingLabel(order.deletedAt)}</strong> ·
                原狀態：{orderStatusMeta.label}
              </span>
            </div>
          )}

          <div className="order-card-footer">
            <div
              className="order-actions"
              onClick={(e) => e.stopPropagation()}
            >
              {order.deletedAt ? (
                <>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    data-action="restore-deleted-order"
                    disabled={isBusy}
                    onClick={() => onRestoreDeletedOrder(order.id)}
                  >
                    <RotateCcw size={14} />
                    恢復訂單
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    data-action="permanent-delete-order"
                    disabled={isBusy}
                    onClick={() => onPermanentDeleteOrder(order.id)}
                  >
                    <Trash2 size={14} />
                    立即永久刪除
                  </button>
                </>
              ) : !isAdmin ? (
                <>
                  {/* Blue Porter Mode: Pure task execution + rollback only (NO pause/cancel/edit/delete) */}
                  {order.status === 'available' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'accepted');
                        onAccept(order.id);
                      }}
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
                        onClick={() => {
                          triggerFlyToTab(order, 'completed');
                          onComplete(order.id);
                        }}
                      >
                        <CheckCircle2 size={14} />
                        交付結案
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={isBusy}
                        onClick={() => {
                          triggerFlyToTab(order, 'available');
                          onReturn(order.id);
                        }}
                      >
                        <RotateCcw size={14} />
                        退回待承接
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        disabled={isBusy}
                        onClick={() => {
                          triggerFlyToTab(order, 'closed');
                          onFail(order.id);
                        }}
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
                      onClick={() => {
                        triggerFlyToTab(order, 'accepted');
                        onReopen(order.id);
                      }}
                    >
                      <RotateCcw size={14} />
                      退回已承接
                    </button>
                  )}

                  {order.status === 'failed' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-action="restore-order"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'accepted');
                        onRestore(order.id);
                      }}
                    >
                      <RotateCcw size={14} />
                      退回已承接
                    </button>
                  )}
                </>
              ) : (
                <>
                  {/* Orange Admin Mode: Management only (NO accept/complete; CAN edit/pause/cancel/clone/delete) */}
                  {order.status === 'scheduled' && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, order.autoAccept ? 'accepted' : 'available');
                        onReleaseNow(order.id);
                      }}
                    >
                      <Play size={13} />
                      立即釋出
                    </button>
                  )}

                  {order.status === 'paused' && (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      data-action="resume-order"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'available');
                        onResume(order.id);
                      }}
                    >
                      <Play size={13} />
                      恢復至待承接
                    </button>
                  )}

                  {order.status === 'cancelled' && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-action="restore-order"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'available');
                        onRestore(order.id);
                      }}
                    >
                      <RotateCcw size={14} />
                      恢復至待承接
                    </button>
                  )}

                  {isEditable && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-action="edit-order"
                      disabled={isBusy}
                      onClick={() => onEditOrder(order)}
                    >
                      <Edit3 size={13} />
                      編輯
                    </button>
                  )}

                  {(order.status === 'available' || order.status === 'accepted') && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-action="pause-order"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'paused');
                        onPause(order.id);
                      }}
                    >
                      <Pause size={13} />
                      暫停
                    </button>
                  )}

                  {(order.status === 'scheduled' ||
                    order.status === 'available' ||
                    order.status === 'accepted' ||
                    order.status === 'paused') && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      data-action="cancel-order"
                      disabled={isBusy}
                      onClick={() => {
                        triggerFlyToTab(order, 'closed');
                        onCancel(order.id);
                      }}
                    >
                      <XCircle size={13} />
                      取消訂單
                    </button>
                  )}

                  {(CLOSED_STATUSES.includes(order.status) ||
                    order.status === 'completed') && (
                    <button
                      type="button"
                      className="btn btn-amber btn-sm"
                      data-action="clone-order"
                      disabled={isBusy}
                      onClick={() => onCloneOrder(order)}
                    >
                      <CopyPlus size={14} />
                      複製重發
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    data-action="soft-delete-order"
                    disabled={isBusy}
                    onClick={() => {
                      triggerFlyToTab(order, 'deleted');
                      onSoftDeleteOrder(order.id);
                    }}
                  >
                    <Trash2 size={13} />
                    刪除
                  </button>
                </>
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

  function getSeriesWaveCount(totalCount: number): 1 | 2 | 3 | 4 {
    if (totalCount <= 2) return 1;
    if (totalCount <= 4) return 2;
    if (totalCount <= 6) return 3;
    return 4;
  }

  function getTimedBreathDurationSec(deadlineAt: string | null | undefined): string {
    if (!deadlineAt) return '2.5s';
    const remainingMs = new Date(deadlineAt).getTime() - nowMs;
    const remainingHours = remainingMs / (1000 * 60 * 60);
    if (remainingHours <= 24) return '1s';
    if (remainingHours <= 48) return '1.5s';
    if (remainingHours <= 72) return '2s';
    return '2.5s';
  }

  function renderCompactOrderSlot(order: Order) {
    const orderType = typeById.get(order.orderTypeId);
    const orderSeriesSummary = order.seriesId
      ? seriesSummaryById.get(order.seriesId)
      : undefined;
    const seriesWaveCount = orderSeriesSummary
      ? getSeriesWaveCount(orderSeriesSummary.totalCount)
      : null;
    const isSelected = selectedOrder?.id === order.id;
    const isClosingInline = closingOrder?.id === order.id;
    const showInlineDetail = isSelected || isClosingInline;
    const isUnread = isOrderUnreadForMode(order);
    const closedBandClass =
      activeStatus === 'closed' ? ` closed-band-${order.status}` : '';

    return (
      <div key={order.id} className="order-list-slot" role="listitem">
        <button
          type="button"
          className={`order-compact-row status-${order.status}${closedBandClass}${
            showInlineDetail ? ' selected' : ''
          }${isUnread ? ' unread-order' : ''}${
            orderSeriesSummary ? ' has-series-subtitle' : ''
          }`}
          data-order-code={order.orderCode}
          aria-expanded={isSelected}
          title={
            order.isTimed && order.deadlineAt
              ? `${order.title}（截止：${formatTaiwanDateTime(order.deadlineAt)}）`
              : order.title
          }
          onClick={() => handleToggleSelectOrder(order)}
        >
          {orderSeriesSummary && seriesWaveCount ? (
            <SeriesWaveCanvas
              totalDifficulty={orderSeriesSummary.totalDifficulty}
              waveCount={seriesWaveCount}
            />
          ) : (
            <>
              {order.isTimed && (
                <span
                  className="compact-timed-red-glow"
                  style={
                    {
                      '--timed-breath-duration': getTimedBreathDurationSec(
                        order.deadlineAt,
                      ),
                    } as React.CSSProperties
                  }
                  aria-hidden="true"
                />
              )}
              <OrderFireflyCanvas
                difficulty={order.difficulty}
                color={getDifficultyColor(order.difficulty)}
                seedKey={order.id}
              />
            </>
          )}
          {isUnread && (
            <span className="order-new-badge" aria-label="未讀新訂單">
              <span className="new-char">N</span>
              <span className="new-char">E</span>
              <span className="new-char">W</span>
            </span>
          )}
          <span
            className="compact-type-dot"
            style={{
              backgroundColor: orderType?.color ?? 'var(--accent-slate)',
            }}
            title={orderType?.name ?? '未分類'}
          />
          <span className="compact-order-title-stack">
            {orderSeriesSummary && (
              <span className="compact-series-subtitle">
                <Layers size={11} aria-hidden="true" />
                <span className="compact-series-subtitle-text">
                  系列 {order.seriesPosition}/{orderSeriesSummary.totalCount} ·{' '}
                  {orderSeriesSummary.series.title}
                </span>
              </span>
            )}
            <span className="compact-order-title">{order.title}</span>
          </span>
          {order.recurringRuleId && (
            <span
              className="compact-origin-icons"
              title="週期訂單"
              aria-label="週期訂單"
            >
              <Calendar size={13} aria-hidden="true" />
              <Repeat size={13} aria-hidden="true" />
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
    <section
      aria-labelledby="board-heading"
      data-active-status={activeStatus}
      style={{ position: 'relative', zIndex: 1 }}
    >
      <AuroraBackdrop activeStatus={activeStatus} />
      <CircuitBackdrop terminalMode={terminalMode} />
      {!isAdmin ? (
        <div className="page-header">
          <div>
            <div className="page-eyebrow">DELIVERY TERMINAL // PORTER OPS</div>
            <h1 id="board-heading" className="page-title">
              訂單終端機
            </h1>
            <p className="page-subtitle">{activeMeta.description}</p>
          </div>
        </div>
      ) : (
        <div className="admin-command-deck" id="admin-order-command-deck">
          <div className="admin-deck-header">
            <div>
              <div className="page-eyebrow">ORDER MANAGEMENT // DISPATCH CONSOLE</div>
              <h1 id="board-heading" className="page-title">
                訂單管理
              </h1>
              <p className="page-subtitle">{activeMeta.description}</p>
            </div>
          </div>

          {/* Primary Hero Buttons (Largest & Most Prominent) */}
          <div className="admin-hero-actions">
            <button
              type="button"
              id="admin-btn-new-order"
              className="admin-hero-btn"
              onClick={onOpenNewOrder}
            >
              <span className="admin-hero-icon">
                <Plus size={24} />
              </span>
              <span className="admin-hero-copy">
                <span className="admin-hero-title">開立新訂單</span>
                <span className="admin-hero-sub">建立單筆委託任務與獎懲規則</span>
              </span>
            </button>
            <button
              type="button"
              id="admin-btn-new-series"
              className="admin-hero-btn"
              onClick={onOpenNewSeries}
            >
              <span className="admin-hero-icon">
                <Layers size={24} />
              </span>
              <span className="admin-hero-copy">
                <span className="admin-hero-title">開立系列訂單</span>
                <span className="admin-hero-sub">一次規劃多步驟連動任務鏈與完工加碼</span>
              </span>
            </button>
          </div>

          {/* Secondary Action Buttons */}
          <div className="admin-secondary-actions">
            <button
              type="button"
              id="btn-open-series-list"
              className="admin-secondary-btn"
              onClick={() => setSeriesListOpen(true)}
            >
              <Layers size={16} />
              <span>系列編輯</span>
              <span className="tab-count">{series.length}</span>
            </button>
            <button
              type="button"
              id="btn-open-recurring-modal"
              className="admin-secondary-btn"
              onClick={onOpenRecurringModal}
            >
              <Repeat size={16} />
              <span>週期訂單</span>
              <span className="tab-count">{recurringRules.length}</span>
              {pausedRecurringRules.length > 0 && (
                <span
                  className="unread-dot-badge"
                  aria-label={`已暫停週期排程 ${pausedRecurringRules.length} 筆`}
                >
                  {pausedRecurringRules.length}
                </span>
              )}
            </button>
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
          </div>
        </div>
      )}

      {/* Status Tabs */}
      <div className="status-tabs" role="tablist" aria-label="訂單狀態分類">
        {visibleTabs.map((statusKey) => {
          const meta = BOARD_TAB_META[statusKey];
          const tabCount =
            statusKey === 'paused'
              ? tabCounts.paused + pausedRecurringRules.length
              : tabCounts[statusKey];
          const pushRight = !isAdmin && statusKey === 'completed';
          return (
            <button
              key={statusKey}
              id={`tab-${statusKey}`}
              type="button"
              role="tab"
              aria-selected={activeStatus === statusKey}
              className={`status-tab status-tab-${statusKey} ${
                activeStatus === statusKey ? 'active' : ''
              }${statusKey === 'deleted' ? ' status-tab-trash' : ''}${
                pushRight ? ' status-tab-push-right' : ''
              }`}
              onClick={() => {
                setActiveStatus(statusKey);
                setSelectedOrderId(null);
              }}
            >
              {statusKey === 'deleted' && <Trash2 size={14} />}
              <span>{meta.label}</span>
              {statusKey === 'settlement' ? (
                <span
                  className="settlement-tab-dwm mono"
                  aria-label={`今日 ${settlementDwmCounts.day} 單、本週 ${settlementDwmCounts.week} 單、本月 ${settlementDwmCounts.month} 單`}
                >
                  <span className="dwm-item" title={`今日完成 ${settlementDwmCounts.day} 單`}>
                    <span className="dwm-label">D</span>
                    <span className="dwm-val">{settlementDwmCounts.day}</span>
                  </span>
                  <span className="dwm-item" title={`本週完成 ${settlementDwmCounts.week} 單`}>
                    <span className="dwm-label">W</span>
                    <span className="dwm-val">{settlementDwmCounts.week}</span>
                  </span>
                  <span className="dwm-item" title={`本月完成 ${settlementDwmCounts.month} 單`}>
                    <span className="dwm-label">M</span>
                    <span className="dwm-val">{settlementDwmCounts.month}</span>
                  </span>
                </span>
              ) : (
                <span className="tab-count">{tabCount}</span>
              )}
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

      {activeStatus === 'settlement' ? (
        <LikesLedgerView
          embedded
          personas={personas}
          units={units}
          orders={orders}
          ledger={ledger}
        />
      ) : (
        <>
          {/* Filter & Sort Toolbar (Borderless, Left-aligned with Center Divider) */}
          <div className="toolbar toolbar-minimal">
        <div className="toolbar-group">
          {isAdmin && (
            <div className="toolbar-search-wrap">
              <Search size={13} className="toolbar-search-icon" />
              <input
                id="admin-order-search-input"
                type="search"
                className="input-control toolbar-search-input"
                placeholder="搜尋..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          )}

          <span className="toolbar-label">篩選</span>
          <select
            id="filter-unit-select"
            aria-label="依單位篩選"
            className="select-control toolbar-compact-select"
            value={filterUnitId}
            onChange={(e) => {
              const nextUnitId = e.target.value;
              setFilterUnitId(nextUnitId);
              if (nextUnitId !== 'all' && filterPersonaId !== 'all') {
                const currentPersona = personaById.get(filterPersonaId);
                if (!currentPersona || currentPersona.unitId !== nextUnitId) {
                  setFilterPersonaId('all');
                }
              }
            }}
          >
            <option value="all">全部單位</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.name}
              </option>
            ))}
          </select>

          <select
            id="filter-persona-select"
            aria-label="依角色篩選"
            className="select-control toolbar-compact-select"
            value={filterPersonaId}
            onChange={(e) => setFilterPersonaId(e.target.value)}
          >
            <option value="all">
              {filterUnitId === 'all' ? '全部角色' : '該單位全部角色'}
            </option>
            {filteredPersonasForUnit.map((persona) => (
              <option key={persona.id} value={persona.id}>
                {persona.name}
              </option>
            ))}
          </select>

          <select
            id="filter-type-select"
            aria-label="依訂單類型篩選"
            className="select-control toolbar-compact-select"
            value={filterTypeId}
            onChange={(e) => setFilterTypeId(e.target.value)}
          >
            <option value="all">全部類型</option>
            {orderTypes.map((type) => (
              <option key={type.id} value={type.id}>
                {type.name}
              </option>
            ))}
          </select>

          {isAdmin && (
            <button
              type="button"
              id="btn-manage-order-types"
              className="btn btn-ghost btn-sm toolbar-compact-btn"
              onClick={() => setTypeModalOpen(true)}
            >
              <Tag size={12} />
              自訂類型
            </button>
          )}
        </div>

        <span className="toolbar-divider" aria-hidden="true" />

        <div className="toolbar-group">
          <span className="toolbar-label">排序</span>
          <select
            id="sort-field-select"
            aria-label="排序欄位"
            className="select-control toolbar-compact-select"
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
            <option value="endTime">結束時間</option>
            <option value="difficulty">難度等級</option>
            <option value="unit">所屬單位</option>
          </select>

          <button
            id="sort-direction-btn"
            type="button"
            className="btn btn-sm toolbar-compact-btn"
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
                  <ArrowUp size={12} />
                  A → Z
                </>
              ) : (
                <>
                  <ArrowDown size={12} />
                  Z → A
                </>
              )
            ) : sortDirection === 'desc' ? (
              <>
                <ArrowDown size={12} />
                降序
              </>
            ) : (
              <>
                <ArrowUp size={12} />
                升序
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
            {isAdmin && activeStatus === 'available' && (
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
                  const sortLabel =
                    unitInnerSort === 'lv_desc' || unitInnerSort === 'lv_asc'
                      ? 'LV'
                      : 'DATE';
                  const sortIsAsc =
                    unitInnerSort === 'lv_asc' || unitInnerSort === 'date_asc';
                  const sortTitle =
                    unitInnerSort === 'lv_desc'
                      ? '目前：LV 降序（點擊切換 LV 升序）'
                      : unitInnerSort === 'lv_asc'
                        ? '目前：LV 升序（點擊切換接案日期降序）'
                        : unitInnerSort === 'date_desc'
                          ? '目前：接案日期降序（點擊切換接案日期升序）'
                          : '目前：接案日期升序（點擊切換 LV 降序）';
                  return (
                    <div
                      key={group.unitKey}
                      className="unit-order-group"
                      data-unit-group={group.unitName}
                    >
                      <div className="unit-group-header-row">
                        <button
                          type="button"
                          className={`unit-group-header${isCollapsed ? ' collapsed' : ''}`}
                          aria-expanded={!isCollapsed}
                          onClick={() => handleToggleUnitGroup(group.unitKey, group.orders)}
                        >
                          <span className="unit-group-chevron" aria-hidden="true">
                            {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                          </span>
                          <span className="unit-group-center-wrap">
                            {group.unitLogoUrl && (
                              <img
                                src={group.unitLogoUrl}
                                alt=""
                                className="unit-group-logo"
                              />
                            )}
                            <span className="unit-group-name">{group.unitName}</span>
                          </span>
                          <span className="unit-group-count">{group.orders.length}</span>
                        </button>
                        <button
                          type="button"
                          className="unit-inner-sort-btn"
                          title={sortTitle}
                          aria-label={sortTitle}
                          onClick={cycleUnitInnerSort}
                        >
                          <span>{sortLabel}</span>
                          {sortIsAsc ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                        </button>
                      </div>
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
        </>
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
                <div className="page-eyebrow">ORDER SERIES EDITOR</div>
                <h2 id="series-directory-title" className="modal-title">
                  系列編輯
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
      {flyingCard && (
        <div
          key={flyingCard.id}
          className={`flying-order-ghost flying-to-${flyingCard.targetTab}`}
          style={
            {
              left: `${flyingCard.fromLeft}px`,
              top: `${flyingCard.fromTop}px`,
              width: `${flyingCard.fromWidth}px`,
              height: `${flyingCard.fromHeight}px`,
              '--fly-dx': `${flyingCard.dx}px`,
              '--fly-dy': `${flyingCard.dy}px`,
            } as React.CSSProperties
          }
          aria-hidden="true"
        >
          <div className="flying-order-ghost-code">{flyingCard.orderCode}</div>
          <div className="flying-order-ghost-title">{flyingCard.title}</div>
          <div
            className="flying-order-ghost-lv"
            style={{ color: getDifficultyColor(flyingCard.difficulty) }}
          >
            LV.{flyingCard.difficulty}
          </div>
        </div>
      )}
    </section>
  );
}
