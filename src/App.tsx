import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { ThumbsUp } from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { CreateOrderModal } from './components/CreateOrderModal';
import { CreateSeriesModal } from './components/CreateSeriesModal';
import { LikesLedgerView } from './components/LikesLedgerView';
import { OrderBoardView } from './components/OrderBoardView';
import { PersonasView } from './components/PersonasView';
import { SeriesDetailModal } from './components/SeriesDetailModal';
import { SettingsView } from './components/SettingsView';
import { SettlementModal } from './components/SettlementModal';
import { SidebarNav } from './components/SidebarNav';
import {
  getSession,
  LocalDataService,
  onAuthStateChange,
  signOut,
  SupabaseDataService,
  type TerminalDataService,
} from './lib/dataService';
import { buildCloneDraft, computeSeriesSummary } from './lib/orderEngine';
import {
  isSoundMuted,
  playAcceptSound,
  setSoundMuted as persistSoundMuted,
} from './lib/soundEffects';
import { isSupabaseConfigured } from './lib/supabaseClient';
import type {
  AppView,
  AttachmentInput,
  CreateOrderInput,
  CreateSeriesInput,
  CreateSeriesStepInput,
  Order,
  OrderAttachment,
  OrderSeries,
  SettlementPayload,
  TerminalSnapshot,
  UpdateOrderInput,
} from './types/domain';

interface ToastState {
  message: string;
}

const EMPTY_SNAPSHOT: TerminalSnapshot = {
  units: [],
  personas: [],
  orderTypes: [],
  series: [],
  orders: [],
  attachments: [],
  ledger: [],
};

export function App() {
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [user, setUser] = useState<User | null>(null);

  const [snapshot, setSnapshot] = useState<TerminalSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<AppView>('board');

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDraft, setModalDraft] = useState<CreateOrderInput | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [appendTargetSeries, setAppendTargetSeries] = useState<OrderSeries | null>(null);
  const [clonedSourceCode, setClonedSourceCode] = useState<string | null>(null);
  const [createSeriesModalOpen, setCreateSeriesModalOpen] = useState(false);
  const [activeSeriesId, setActiveSeriesId] = useState<string | null>(null);
  const [settlement, setSettlement] = useState<SettlementPayload | null>(null);
  const [soundMuted, setSoundMuted] = useState(() => isSoundMuted());

  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }
    let mounted = true;
    getSession().then((session) => {
      if (mounted) {
        setUser(session?.user ?? null);
        setAuthReady(true);
      }
    });
    const unsubscribe = onAuthStateChange((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const service: TerminalDataService | null = useMemo(() => {
    if (isSupabaseConfigured) {
      return user ? new SupabaseDataService(user.id) : null;
    }
    return new LocalDataService();
  }, [user]);

  const showToast = useCallback((message: string) => {
    setToast({ message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    if (!service) {
      Promise.resolve().then(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    service
      .loadSnapshot()
      .then((data) => {
        if (!cancelled) {
          setSnapshot(data);
          setLoadError(null);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '載入資料失敗');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, service]);

  // Automatic 30-second overdue reconciliation tick
  useEffect(() => {
    if (!service) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await service.reconcileAllOverdue();
        if (res.changedIds.length > 0) {
          setSnapshot((prev) => ({ ...prev, orders: res.orders }));
        }
      } catch {
        // Ignore transient interval poll errors
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [service]);

  const totals = useMemo(() => {
    let base = 0;
    let bonus = 0;
    let total = 0;
    for (const entry of snapshot.ledger) {
      base += entry.baseLikes;
      bonus += entry.bonusLikes;
      total += entry.totalLikes;
    }
    return { base, bonus, total };
  }, [snapshot.ledger]);

  const activeAcceptedCount = useMemo(
    () => snapshot.orders.filter((o) => o.status === 'accepted').length,
    [snapshot.orders],
  );

  const unreadAcceptedCount = useMemo(
    () =>
      snapshot.orders.filter(
        (o) => o.status === 'accepted' && o.acceptedUnread,
      ).length,
    [snapshot.orders],
  );

  const attachmentsByOrderId = useMemo(() => {
    const map = new Map<string, OrderAttachment[]>();
    for (const att of snapshot.attachments) {
      const list = map.get(att.orderId) ?? [];
      list.push(att);
      map.set(att.orderId, list);
    }
    return map;
  }, [snapshot.attachments]);

  const activeSeriesSummary = useMemo(() => {
    if (!activeSeriesId) return null;
    const matched = snapshot.series.find((s) => s.id === activeSeriesId);
    if (!matched) return null;
    return computeSeriesSummary(matched, snapshot.orders);
  }, [activeSeriesId, snapshot.series, snapshot.orders]);

  function openFreshOrderModal(defaultPersonaId?: string) {
    setAppendTargetSeries(null);
    setEditingOrder(null);
    setClonedSourceCode(null);
    if (defaultPersonaId) {
      setModalDraft({
        personaId: defaultPersonaId,
        orderTypeId: snapshot.orderTypes[0]?.id ?? '',
        title: '',
        description: '',
        difficulty: 3,
        isTimed: false,
        autoAccept: false,
      });
    } else {
      setModalDraft(null);
    }
    setModalOpen(true);
  }

  function openCloneOrderModal(order: Order) {
    setAppendTargetSeries(null);
    setEditingOrder(null);
    setClonedSourceCode(order.orderCode);
    setModalDraft(
      buildCloneDraft(order, attachmentsByOrderId.get(order.id) ?? []),
    );
    setModalOpen(true);
  }

  function openEditOrderModal(order: Order) {
    setAppendTargetSeries(null);
    setEditingOrder(order);
    setClonedSourceCode(null);
    setModalDraft(null);
    setModalOpen(true);
  }

  function openAppendSeriesModal(series: OrderSeries) {
    setAppendTargetSeries(series);
    setEditingOrder(null);
    setClonedSourceCode(null);
    setModalDraft(null);
    setModalOpen(true);
  }

  function handleToggleMute() {
    setSoundMuted((prev) => {
      const next = !prev;
      persistSoundMuted(next);
      return next;
    });
  }

  async function handleUploadOrderAttachment(file: File): Promise<AttachmentInput> {
    if (!service) throw new Error('資料服務尚未初始化');
    return service.uploadOrderAttachmentFile(file);
  }

  async function handleDeleteOrderAttachmentFile(filePath: string): Promise<void> {
    if (!service) return;
    await service.deleteOrderAttachmentFile(filePath);
  }

  async function handleCreateOrder(input: CreateOrderInput) {
    if (!service) return;
    const { order: created, attachments } = await service.createOrder(input);
    setSnapshot((prev) => ({
      ...prev,
      orders: [created, ...prev.orders],
      attachments: [...prev.attachments, ...attachments],
    }));
    if (created.status === 'accepted') {
      playAcceptSound();
    }
    const statusLabel =
      created.status === 'scheduled'
        ? '排程未來釋出'
        : created.status === 'accepted'
          ? '自動強制接'
          : '進入待承接';
    showToast(`已開立 ${created.orderCode}（${statusLabel}）`);
  }

  async function handleUpdateOrder(orderId: string, input: UpdateOrderInput) {
    if (!service) return;
    const previous = snapshot.orders.find((o) => o.id === orderId);
    const { order: updated, attachments } = await service.updateOrder(orderId, input);
    setSnapshot((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? updated : o)),
      attachments: [
        ...prev.attachments.filter((a) => a.orderId !== orderId),
        ...attachments,
      ],
    }));
    if (previous?.status !== 'accepted' && updated.status === 'accepted') {
      playAcceptSound();
      showToast(`「${updated.orderCode}」已轉為自動強制承接並加入已承接清單`);
    } else {
      showToast(`已更新訂單 ${updated.orderCode}`);
    }
  }

  async function handleMarkAcceptedRead(orderId: string) {
    if (!service) return;
    const target = snapshot.orders.find((o) => o.id === orderId);
    if (!target || !target.acceptedUnread) return;
    setSnapshot((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId ? { ...o, acceptedUnread: false } : o,
      ),
    }));
    try {
      const updated = await service.markAcceptedOrderRead(orderId);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? updated : o)),
      }));
    } catch (err) {
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? target : o)),
      }));
      showToast(err instanceof Error ? err.message : '更新已讀狀態失敗');
    }
  }

  async function handleReleaseOrderNow(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const updated = await service.releaseOrderNow(orderId);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? updated : o)),
      }));
      if (updated.status === 'accepted') {
        playAcceptSound();
      }
      showToast(
        `${updated.orderCode} 已立即釋出（${updated.status === 'accepted' ? '自動強制接' : '進入待承接'}）`,
      );
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleAcceptOrder(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const updated = await service.acceptOrder(orderId);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? updated : o)),
      }));
      if (updated.status === 'expired') {
        showToast(`${updated.orderCode} 已超過截止時間，自動轉入「過期」`);
      } else {
        playAcceptSound();
        showToast(`已承接 ${updated.orderCode}`);
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleReturnOrder(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const updated = await service.returnOrder(orderId);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? updated : o)),
      }));
      showToast(`${updated.orderCode} 已退回待承接清單`);
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleFailOrder(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const { order: updated, unlockedOrders } = await service.failOrder(orderId);
      const patchMap = new Map<string, Order>([
        [updated.id, updated],
        ...unlockedOrders.map((u): [string, Order] => [u.id, u]),
      ]);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => patchMap.get(o.id) ?? o),
      }));
      if (unlockedOrders.some((u) => u.status === 'accepted')) {
        playAcceptSound();
      }
      if (unlockedOrders.length > 0) {
        const codes = unlockedOrders.map((u) => u.orderCode).join('、');
        showToast(`${updated.orderCode} 已宣告失敗；已自動釋出系列下一單 ${codes}`);
      } else {
        showToast(`${updated.orderCode} 已記錄為失敗訂單`);
      }
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCompleteOrder(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const { order, ledgerEntry, bonusSummary, unlockedOrders } =
        await service.completeOrder(orderId);
      const persona = snapshot.personas.find((p) => p.id === order.personaId);
      const unit = persona
        ? snapshot.units.find((u) => u.id === persona.unitId)
        : undefined;
      const previousTotalLikes = totals.total;
      const newTotalLikes = previousTotalLikes + ledgerEntry.totalLikes;

      const patchMap = new Map<string, Order>([
        [order.id, order],
        ...unlockedOrders.map((u): [string, Order] => [u.id, u]),
      ]);

      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => patchMap.get(o.id) ?? o),
        ledger: [ledgerEntry, ...prev.ledger],
      }));

      setSettlement({
        order,
        personaName: persona?.name ?? '委託分身',
        personaUnitName: unit?.name ?? '未分類單位',
        personaTitle: persona?.title || undefined,
        personaAvatarUrl: persona?.avatarUrl ?? null,
        baseLikes: ledgerEntry.baseLikes,
        bonusLikes: ledgerEntry.bonusLikes,
        totalLikes: ledgerEntry.totalLikes,
        bonusSummary,
        previousTotalLikes,
        newTotalLikes,
        unlockedOrders,
      });
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleReopenOrder(orderId: string) {
    if (!service) return;
    setBusyOrderId(orderId);
    try {
      const reopened = await service.reopenOrder(orderId);
      setSnapshot((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => (o.id === orderId ? reopened : o)),
        ledger: prev.ledger.filter((entry) => entry.orderId !== orderId),
      }));
      playAcceptSound();
      showToast(`${reopened.orderCode} 已退回「已承接」，並已撤回該筆結算讚數`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '退回已承接失敗');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleCreateSeries(input: CreateSeriesInput) {
    if (!service) return;
    const { series, orders, attachments } = await service.createSeries(input);
    setSnapshot((prev) => ({
      ...prev,
      series: [series, ...prev.series],
      orders: [...orders, ...prev.orders],
      attachments: [...prev.attachments, ...attachments],
    }));
    if (orders[0]?.status === 'accepted') {
      playAcceptSound();
    }
    showToast(`已開立系列「${series.title}」（共 ${orders.length} 單）`);
  }

  async function handleUpdateSeries(
    seriesId: string,
    input: { title: string; description: string },
  ) {
    if (!service) return;
    const updated = await service.updateSeries(seriesId, input);
    setSnapshot((prev) => ({
      ...prev,
      series: prev.series.map((s) => (s.id === seriesId ? updated : s)),
    }));
    showToast(`已更新系列「${updated.title}」`);
  }

  async function handleAppendSeriesStep(
    seriesId: string,
    step: CreateSeriesStepInput,
  ) {
    if (!service) return;
    const { order: appended, attachments } = await service.appendSeriesStep(
      seriesId,
      step,
    );
    setSnapshot((prev) => ({
      ...prev,
      orders: [appended, ...prev.orders],
      attachments: [...prev.attachments, ...attachments],
    }));
    if (appended.status === 'accepted') {
      playAcceptSound();
    }
    showToast(`已追加 ${appended.orderCode} 至系列尾端`);
  }

  async function handleReorderSeriesSteps(
    seriesId: string,
    orderedOrderIds: string[],
  ) {
    if (!service) return;
    const updatedSeriesOrders = await service.reorderSeriesSteps(
      seriesId,
      orderedOrderIds,
    );
    const patchMap = new Map(updatedSeriesOrders.map((o) => [o.id, o]));
    setSnapshot((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => patchMap.get(o.id) ?? o),
    }));
  }

  async function handleDeleteSeriesStep(orderId: string) {
    if (!service) return;
    const { deletedOrderId, updatedSeriesOrders, unlockedOrders } =
      await service.deleteSeriesStep(orderId);
    const patchMap = new Map<string, Order>([
      ...updatedSeriesOrders.map((o): [string, Order] => [o.id, o]),
      ...unlockedOrders.map((o): [string, Order] => [o.id, o]),
    ]);
    setSnapshot((prev) => ({
      ...prev,
      orders: prev.orders
        .filter((o) => o.id !== deletedOrderId)
        .map((o) => patchMap.get(o.id) ?? o),
      attachments: prev.attachments.filter((a) => a.orderId !== deletedOrderId),
    }));
    showToast('已移除未釋出系列步驟並自動重整編號');
  }

  // Unit & Persona mutations
  async function handleCreateUnit(name: string) {
    if (!service) return;
    const unit = await service.createUnit(name);
    setSnapshot((prev) => ({ ...prev, units: [...prev.units, unit] }));
  }

  async function handleRenameUnit(id: string, name: string) {
    if (!service) return;
    const unit = await service.renameUnit(id, name);
    setSnapshot((prev) => ({
      ...prev,
      units: prev.units.map((u) => (u.id === id ? unit : u)),
    }));
  }

  async function handleDeleteUnit(id: string) {
    if (!service) return;
    await service.deleteUnit(id);
    setSnapshot((prev) => ({
      ...prev,
      units: prev.units.filter((u) => u.id !== id),
    }));
  }

  async function handleCreatePersona(input: {
    unitId: string;
    name: string;
    title?: string;
    description: string;
    avatarUrl?: string | null;
  }) {
    if (!service) throw new Error('資料服務尚未初始化');
    const created = await service.createPersona(input);
    setSnapshot((prev) => ({ ...prev, personas: [...prev.personas, created] }));
    return created;
  }

  async function handleUpdatePersona(
    id: string,
    input: {
      unitId: string;
      name: string;
      title?: string;
      description: string;
      avatarUrl?: string | null;
    },
  ) {
    if (!service) return;
    const prevAvatar =
      snapshot.personas.find((p) => p.id === id)?.avatarUrl ?? null;
    const updated = await service.updatePersona(id, input);
    setSnapshot((prev) => ({
      ...prev,
      personas: prev.personas.map((p) => (p.id === id ? updated : p)),
    }));
    if (
      input.avatarUrl !== undefined &&
      prevAvatar &&
      prevAvatar !== updated.avatarUrl
    ) {
      await service.deletePersonaAvatar(prevAvatar);
    }
  }

  async function handleUploadPersonaAvatar(file: File): Promise<string> {
    if (!service) throw new Error('資料服務尚未初始化');
    return service.uploadPersonaAvatar(file);
  }

  async function handleQuickUpdatePersonaAvatar(
    personaId: string,
    file: File | null,
  ) {
    if (!service) throw new Error('資料服務尚未初始化');
    const target = snapshot.personas.find((p) => p.id === personaId);
    if (!target) throw new Error('找不到指定分身');
    const nextAvatarUrl = file ? await service.uploadPersonaAvatar(file) : null;
    await handleUpdatePersona(personaId, {
      unitId: target.unitId,
      name: target.name,
      description: target.description,
      avatarUrl: nextAvatarUrl,
    });
    showToast(
      file ? `已更新「${target.name}」頭像照片` : `已移除「${target.name}」頭像照片`,
    );
  }

  async function handleDeletePersona(id: string) {
    if (!service) return;
    const prevAvatar =
      snapshot.personas.find((p) => p.id === id)?.avatarUrl ?? null;
    await service.deletePersona(id);
    setSnapshot((prev) => ({
      ...prev,
      personas: prev.personas.filter((p) => p.id !== id),
    }));
    if (prevAvatar) {
      await service.deletePersonaAvatar(prevAvatar);
    }
  }

  // Order Type mutations
  async function handleCreateOrderType(input: { name: string; color: string }) {
    if (!service) throw new Error('資料服務尚未初始化');
    const created = await service.createOrderType(input);
    setSnapshot((prev) => ({
      ...prev,
      orderTypes: [...prev.orderTypes, created],
    }));
    return created;
  }

  async function handleUpdateOrderType(
    id: string,
    input: { name: string; color: string },
  ) {
    if (!service) return;
    const updated = await service.updateOrderType(id, input);
    setSnapshot((prev) => ({
      ...prev,
      orderTypes: prev.orderTypes.map((t) => (t.id === id ? updated : t)),
    }));
  }

  async function handleDeleteOrderType(id: string) {
    if (!service) return;
    await service.deleteOrderType(id);
    setSnapshot((prev) => ({
      ...prev,
      orderTypes: prev.orderTypes.filter((t) => t.id !== id),
    }));
  }

  async function handleResetDemo() {
    if (!service?.resetDemoData) return;
    const fresh = await service.resetDemoData();
    setSnapshot(fresh);
    showToast('已重置本機示範資料');
  }

  async function handleBootstrapStarterSetup(navigateToPersonas = true) {
    if (!service) return;
    const starterUnits = [
      '蝦皮經營團隊',
      '家人',
      'CBG 研發團隊',
      'CBG 行銷團隊',
    ];
    const starterTypes = [
      { name: '工作類訂單', color: '#38d9f5' },
      { name: '生活類訂單', color: '#f0a531' },
      { name: '學習類訂單', color: '#34d399' },
    ];

    const createdUnits = [...snapshot.units];
    for (const unitName of starterUnits) {
      if (!createdUnits.some((u) => u.name === unitName)) {
        const unit = await service.createUnit(unitName);
        createdUnits.push(unit);
      }
    }

    const createdTypes = [...snapshot.orderTypes];
    for (const typeInput of starterTypes) {
      if (!createdTypes.some((t) => t.name === typeInput.name)) {
        const orderType = await service.createOrderType(typeInput);
        createdTypes.push(orderType);
      }
    }

    setSnapshot((prev) => ({
      ...prev,
      units: createdUnits,
      orderTypes: createdTypes,
    }));
    showToast('已建立常用單位與訂單類型，請建立你的第一個分身！');
    if (navigateToPersonas) {
      setActiveView('personas');
    }
  }

  if (!authReady) {
    return (
      <div className="auth-page">
        <div className="auth-card">正在連線 Bridges 終端機...</div>
      </div>
    );
  }

  if (isSupabaseConfigured && !user) {
    return <AuthScreen />;
  }

  const isEmptyWorkspace =
    snapshot.units.length === 0 &&
    snapshot.personas.length === 0 &&
    snapshot.orderTypes.length === 0;

  return (
    <div className="app-shell">
      <SidebarNav
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenNewOrder={() => openFreshOrderModal()}
        onOpenNewSeries={() => setCreateSeriesModalOpen(true)}
        totalLikes={totals.total}
        unreadAcceptedCount={unreadAcceptedCount}
        baseLikes={totals.base}
        bonusLikes={totals.bonus}
        mode={service?.mode ?? 'local'}
        activeAcceptedCount={activeAcceptedCount}
        soundMuted={soundMuted}
        onToggleMute={handleToggleMute}
      />

      <main className="main-workspace">
        {loadError && (
          <div className="banner error" style={{ marginBottom: 16 }}>
            {loadError}
          </div>
        )}

        {loading ? (
          <div className="panel">正在同步配送任務資料...</div>
        ) : (
          <>
            {activeView === 'board' && (
              <OrderBoardView
                orders={snapshot.orders}
                personas={snapshot.personas}
                units={snapshot.units}
                orderTypes={snapshot.orderTypes}
                series={snapshot.series}
                attachments={snapshot.attachments}
                busyOrderId={busyOrderId}
                isEmptyWorkspace={isEmptyWorkspace}
                onBootstrapStarter={() => handleBootstrapStarterSetup(true)}
                onNavigateToPersonas={() => setActiveView('personas')}
                onCreateOrderType={handleCreateOrderType}
                onUpdateOrderType={handleUpdateOrderType}
                onDeleteOrderType={handleDeleteOrderType}
                onAccept={handleAcceptOrder}
                onReturn={handleReturnOrder}
                onFail={handleFailOrder}
                onComplete={handleCompleteOrder}
                onReopen={handleReopenOrder}
                onMarkAcceptedRead={handleMarkAcceptedRead}
                onReleaseNow={handleReleaseOrderNow}
                onEditOrder={openEditOrderModal}
                onCloneOrder={openCloneOrderModal}
                onOpenNewOrder={() => openFreshOrderModal()}
                onOpenNewSeries={() => setCreateSeriesModalOpen(true)}
                onOpenSeriesDetail={(sid) => setActiveSeriesId(sid)}
              />
            )}

            {activeView === 'personas' && (
              <PersonasView
                units={snapshot.units}
                personas={snapshot.personas}
                orders={snapshot.orders}
                orderTypes={snapshot.orderTypes}
                series={snapshot.series}
                ledger={snapshot.ledger}
                onCreateUnit={handleCreateUnit}
                onRenameUnit={handleRenameUnit}
                onDeleteUnit={handleDeleteUnit}
                onCreatePersona={handleCreatePersona}
                onUpdatePersona={handleUpdatePersona}
                onDeletePersona={handleDeletePersona}
                onUploadAvatar={handleUploadPersonaAvatar}
                onQuickUpdateAvatar={handleQuickUpdatePersonaAvatar}
                onOpenOrderForPersona={(pid) => openFreshOrderModal(pid)}
                onOpenSeriesDetail={(sid) => setActiveSeriesId(sid)}
              />
            )}

            {activeView === 'ledger' && (
              <LikesLedgerView
                personas={snapshot.personas}
                units={snapshot.units}
                orders={snapshot.orders}
                ledger={snapshot.ledger}
              />
            )}

            {activeView === 'settings' && (
              <SettingsView
                mode={service?.mode ?? 'local'}
                userEmail={user?.email ?? null}
                orderTypes={snapshot.orderTypes}
                onCreateOrderType={handleCreateOrderType}
                onUpdateOrderType={handleUpdateOrderType}
                onDeleteOrderType={handleDeleteOrderType}
                onSignOut={signOut}
                onResetDemoData={
                  service?.resetDemoData ? handleResetDemo : undefined
                }
              />
            )}
          </>
        )}
      </main>

      {activeSeriesSummary && (
        <SeriesDetailModal
          summary={activeSeriesSummary}
          personas={snapshot.personas}
          units={snapshot.units}
          orderTypes={snapshot.orderTypes}
          attachmentsByOrderId={attachmentsByOrderId}
          busyOrderId={busyOrderId}
          onClose={() => setActiveSeriesId(null)}
          onUpdateSeries={handleUpdateSeries}
          onOpenAppendStep={openAppendSeriesModal}
          onReorderSteps={handleReorderSeriesSteps}
          onDeleteStep={handleDeleteSeriesStep}
          onReleaseNow={handleReleaseOrderNow}
          onAccept={handleAcceptOrder}
          onComplete={handleCompleteOrder}
          onReopen={handleReopenOrder}
          onEditOrder={openEditOrderModal}
        />
      )}

      {modalOpen && (
        <CreateOrderModal
          personas={snapshot.personas}
          units={snapshot.units}
          orderTypes={snapshot.orderTypes}
          initialDraft={modalDraft}
          editingOrder={editingOrder}
          existingAttachments={
            editingOrder ? (attachmentsByOrderId.get(editingOrder.id) ?? []) : undefined
          }
          targetSeries={appendTargetSeries}
          clonedSourceCode={clonedSourceCode}
          backdropClassName="modal-backdrop-elevated"
          onClose={() => {
            setModalOpen(false);
            setEditingOrder(null);
            setAppendTargetSeries(null);
          }}
          onSubmit={handleCreateOrder}
          onUpdate={handleUpdateOrder}
          onAppendSeriesStep={handleAppendSeriesStep}
          onUploadAttachment={handleUploadOrderAttachment}
          onDeleteAttachmentFile={handleDeleteOrderAttachmentFile}
          onNavigateToPersonas={() => setActiveView('personas')}
          onBootstrapStarter={() => handleBootstrapStarterSetup(false)}
          onCreateOrderType={handleCreateOrderType}
          onUpdateOrderType={handleUpdateOrderType}
          onDeleteOrderType={handleDeleteOrderType}
        />
      )}

      {createSeriesModalOpen && (
        <CreateSeriesModal
          personas={snapshot.personas}
          units={snapshot.units}
          orderTypes={snapshot.orderTypes}
          onClose={() => setCreateSeriesModalOpen(false)}
          onSubmit={handleCreateSeries}
          onNavigateToPersonas={() => setActiveView('personas')}
          onBootstrapStarter={() => handleBootstrapStarterSetup(false)}
          onCreateOrderType={handleCreateOrderType}
          onUpdateOrderType={handleUpdateOrderType}
          onDeleteOrderType={handleDeleteOrderType}
          onUploadAttachment={handleUploadOrderAttachment}
          onDeleteAttachmentFile={handleDeleteOrderAttachmentFile}
        />
      )}

      {settlement && (
        <SettlementModal
          settlement={settlement}
          backdropClassName="modal-backdrop-top"
          onClose={() => {
            showToast(
              `${settlement.personaName} 送出 +${settlement.totalLikes.toLocaleString()} 👍 讚！`,
            );
            setSettlement(null);
          }}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <ThumbsUp size={17} style={{ color: 'var(--accent-amber)' }} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export default App;
