import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CalendarClock,
  CopyPlus,
  Edit3,
  Layers,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AttachmentInput,
  BonusMode,
  CreateOrderInput,
  CreateSeriesStepInput,
  Order,
  OrderAttachment,
  OrderSeries,
  OrderType,
  Persona,
  Unit,
  UpdateOrderInput,
} from '../types/domain';
import {
  BONUS_MODE_LABELS,
  DIFFICULTY_LEVELS,
  getDefaultDecayBonus,
} from '../lib/constants';
import { computeDecayZeroDays, evaluateBonusLikes } from '../lib/orderEngine';
import {
  buildTaiwanDeadlineIso,
  buildTaiwanStartOfDayIso,
  extractTaiwanDateInput,
  extractTaiwanTimeInput,
  getTaiwanDateString,
} from '../lib/taiwanTime';
import { HoverImageTrigger } from './ImageZoomPreview';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface CreateOrderModalProps {
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  initialDraft: CreateOrderInput | null;
  editingOrder?: Order | null;
  existingAttachments?: OrderAttachment[];
  targetSeries?: OrderSeries | null;
  clonedSourceCode?: string | null;
  backdropClassName?: string;
  onClose: () => void;
  onSubmit: (input: CreateOrderInput) => Promise<void>;
  onUpdate?: (orderId: string, input: UpdateOrderInput) => Promise<void>;
  onDelete?: (orderId: string) => Promise<void>;
  onAppendSeriesStep?: (
    seriesId: string,
    step: CreateSeriesStepInput,
  ) => Promise<void>;
  onUploadAttachment: (file: File) => Promise<AttachmentInput>;
  onDeleteAttachmentFile: (filePath: string) => Promise<void>;
  onNavigateToPersonas: () => void;
  onBootstrapStarter?: () => Promise<void>;
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
}

export function CreateOrderModal({
  personas,
  units,
  orderTypes,
  initialDraft,
  editingOrder,
  existingAttachments,
  targetSeries,
  clonedSourceCode,
  backdropClassName = 'modal-backdrop-elevated',
  onClose,
  onSubmit,
  onUpdate,
  onDelete,
  onAppendSeriesStep,
  onUploadAttachment,
  onDeleteAttachmentFile,
  onNavigateToPersonas,
  onBootstrapStarter,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
}: CreateOrderModalProps) {
  const unitMap = new Map(units.map((u) => [u.id, u.name]));
  const isEditing = Boolean(editingOrder);
  const isAppendingToSeries = Boolean(targetSeries && !isEditing);
  const isSeriesOrder = Boolean(editingOrder?.seriesId || targetSeries);

  const [personaId, setPersonaId] = useState(
    targetSeries?.personaId ??
      editingOrder?.personaId ??
      initialDraft?.personaId ??
      personas[0]?.id ??
      '',
  );
  const [orderTypeId, setOrderTypeId] = useState(
    editingOrder?.orderTypeId ??
      initialDraft?.orderTypeId ??
      orderTypes[0]?.id ??
      '',
  );
  const [title, setTitle] = useState(
    editingOrder?.title ?? initialDraft?.title ?? '',
  );
  const [description, setDescription] = useState(
    editingOrder?.description ?? initialDraft?.description ?? '',
  );
  const [difficulty, setDifficulty] = useState(
    editingOrder?.difficulty ?? initialDraft?.difficulty ?? 3,
  );
  const [isTimed, setIsTimed] = useState(
    editingOrder?.isTimed ?? initialDraft?.isTimed ?? false,
  );
  const [autoAccept, setAutoAccept] = useState(
    editingOrder?.autoAccept ?? initialDraft?.autoAccept ?? false,
  );
  const [deadlineDate, setDeadlineDate] = useState(
    editingOrder
      ? extractTaiwanDateInput(editingOrder.deadlineAt)
      : (initialDraft?.deadlineDate ?? ''),
  );
  const [deadlineTime, setDeadlineTime] = useState(
    editingOrder
      ? extractTaiwanTimeInput(editingOrder.deadlineAt)
      : (initialDraft?.deadlineTime ?? ''),
  );
  const [useScheduledRelease, setUseScheduledRelease] = useState(
    editingOrder
      ? editingOrder.status === 'scheduled' && Boolean(editingOrder.releaseAt)
      : Boolean(initialDraft?.releaseDate),
  );
  const [releaseDate, setReleaseDate] = useState(() => {
    if (editingOrder?.status === 'scheduled' && editingOrder.releaseAt) {
      return extractTaiwanDateInput(editingOrder.releaseAt);
    }
    if (initialDraft?.releaseDate) {
      return initialDraft.releaseDate;
    }
    return '';
  });
  const initialDecayDefaults = getDefaultDecayBonus(difficulty);
  const [bonusMode, setBonusMode] = useState<BonusMode>(
    editingOrder?.bonusMode ?? initialDraft?.bonusMode ?? 'none',
  );
  const [bonusPerDayInput, setBonusPerDayInput] = useState(
    String(editingOrder?.bonusPerDay ?? initialDraft?.bonusPerDay ?? 5),
  );
  const [bonusInitialInput, setBonusInitialInput] = useState(
    String(
      editingOrder?.bonusInitial ??
        initialDraft?.bonusInitial ??
        initialDecayDefaults.initial,
    ),
  );
  const [bonusDecayInput, setBonusDecayInput] = useState(
    String(
      editingOrder?.bonusDecayPerDay ??
        initialDraft?.bonusDecayPerDay ??
        initialDecayDefaults.decayPerDay,
    ),
  );
  const [releaseNextOnFailOrExpire, setReleaseNextOnFailOrExpire] = useState(
    editingOrder?.releaseNextOnFailOrExpire ??
      initialDraft?.releaseNextOnFailOrExpire ??
      false,
  );
  const [attachments, setAttachments] = useState<AttachmentInput[]>(() => {
    if (editingOrder && existingAttachments) {
      return existingAttachments.map((a) => ({
        id: a.id,
        filePath: a.filePath,
        publicUrl: a.publicUrl,
        fileName: a.fileName,
      }));
    }
    return initialDraft?.attachments ?? [];
  });
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [renderNowIso] = useState(() => new Date().toISOString());

  const [submitting, setSubmitting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [showTypeDrawer, setShowTypeDrawer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDeleteConfirm() {
    if (!editingOrder || !onDelete) return;
    setError(null);
    setDeleting(true);
    try {
      await onDelete(editingOrder.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除訂單失敗');
      setDeleting(false);
    }
  }

  const effectivePersonaId =
    targetSeries?.personaId ?? (personaId || personas[0]?.id || '');
  const effectiveOrderTypeId = orderTypeId || orderTypes[0]?.id || '';
  const selectedPersona = personas.find((p) => p.id === effectivePersonaId) ?? null;

  const selectedLevel =
    DIFFICULTY_LEVELS.find((item) => item.level === difficulty) ??
    DIFFICULTY_LEVELS[0];
  const maxBonusLikes = selectedLevel.likes * 2;

  function handleSelectDifficulty(nextLevel: number) {
    setDifficulty(nextLevel);
    const nextDefaults = getDefaultDecayBonus(nextLevel);
    setBonusInitialInput(String(nextDefaults.initial));
    setBonusDecayInput(String(nextDefaults.decayPerDay));
    const currentPerDay = Math.floor(Number(bonusPerDayInput) || 0);
    if (currentPerDay > nextDefaults.maxBonus) {
      setBonusPerDayInput(String(nextDefaults.maxBonus));
    }
  }

  function handleSelectBonusMode(nextMode: BonusMode) {
    setBonusMode(nextMode);
    if (nextMode === 'decay_from_release' && bonusMode !== 'decay_from_release') {
      const defaults = getDefaultDecayBonus(difficulty);
      setBonusInitialInput(String(defaults.initial));
      setBonusDecayInput(String(defaults.decayPerDay));
    }
  }

  function handleToggleTimed(nextTimed: boolean) {
    setIsTimed(nextTimed);
    if (nextTimed && !deadlineDate && !initialDraft?.clonedFromOrderId) {
      setDeadlineDate(getTaiwanDateString(new Date(Date.now() + 86_400_000)));
    }
    if (!nextTimed) {
      setAutoAccept(false);
      if (bonusMode === 'early_per_day') {
        setBonusMode('none');
      }
    }
  }

  function handleToggleScheduledRelease(scheduled: boolean) {
    setUseScheduledRelease(scheduled);
    if (scheduled && !releaseDate) {
      setReleaseDate(getTaiwanDateString(new Date(Date.now() + 86_400_000)));
    }
  }

  async function handleAttachmentFileChange(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    if (attachments.length + files.length > 6) {
      setError('單筆訂單最多可附加 6 張照片');
      return;
    }

    setError(null);
    setUploadingAttachment(true);
    try {
      const added: AttachmentInput[] = [];
      for (const file of files) {
        const uploaded = await onUploadAttachment(file);
        added.push(uploaded);
      }
      setAttachments((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上傳訂單附件照片失敗');
    } finally {
      setUploadingAttachment(false);
    }
  }

  function handleRemoveAttachment(item: AttachmentInput) {
    if (!item.id) {
      onDeleteAttachmentFile(item.filePath).catch(() => {});
    }
    setAttachments((prev) =>
      prev.filter((a) =>
        item.id ? a.id !== item.id : a.filePath !== item.filePath,
      ),
    );
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!effectivePersonaId) {
      setError('請先選擇委託分身');
      return;
    }
    if (!effectiveOrderTypeId) {
      setError('請先選擇訂單類型');
      return;
    }
    if (!title.trim()) {
      setError('請輸入訂單標題');
      return;
    }
    if (uploadingAttachment) {
      setError('仍有附件照片正在上傳中，請稍候再提交');
      return;
    }

    let resolvedReleaseDate: string | undefined;
    if (useScheduledRelease) {
      if (!releaseDate) {
        setError('請選擇預定釋出日期（台灣時間）');
        return;
      }
      resolvedReleaseDate = releaseDate;
    } else if (
      editingOrder &&
      editingOrder.status !== 'scheduled' &&
      editingOrder.releaseAt
    ) {
      resolvedReleaseDate = extractTaiwanDateInput(editingOrder.releaseAt);
    }

    if (isTimed) {
      if (!deadlineDate) {
        setError('限時訂單請設定截止日期（台灣時間）');
        return;
      }
      try {
        const deadlineIso = buildTaiwanDeadlineIso(deadlineDate, deadlineTime);
        if (new Date(deadlineIso).getTime() <= Date.now()) {
          setError('截止時間不可早於或等於目前時間，請重新選擇未來的日期時間');
          return;
        }
        if (resolvedReleaseDate) {
          const releaseIso = buildTaiwanStartOfDayIso(resolvedReleaseDate);
          if (new Date(deadlineIso).getTime() <= new Date(releaseIso).getTime()) {
            setError('截止時間必須晚於釋出日期');
            return;
          }
        }
      } catch {
        setError('截止日期或時間格式不正確');
        return;
      }
    }

    const parsedPerDay = Math.max(0, Math.floor(Number(bonusPerDayInput) || 0));
    const parsedInitial = Math.max(0, Math.floor(Number(bonusInitialInput) || 0));
    const parsedDecay = Math.max(0, Math.floor(Number(bonusDecayInput) || 0));

    if (bonusMode === 'early_per_day') {
      if (!isTimed) {
        setError('「提早完成加碼」僅適用於限時訂單');
        return;
      }
      if (parsedPerDay <= 0) {
        setError('請輸入大於 0 的每日提早加碼讚數');
        return;
      }
      if (parsedPerDay > maxBonusLikes) {
        setError(
          `每日提早加碼讚數不可超過該等級基本讚的 2 倍（上限 ${maxBonusLikes.toLocaleString()} 讚）`,
        );
        return;
      }
    }

    if (bonusMode === 'decay_from_release') {
      if (parsedInitial <= 0) {
        setError('請輸入大於 0 的首日額外獎勵讚數');
        return;
      }
      if (parsedInitial > maxBonusLikes) {
        setError(
          `首日額外獎勵讚不可超過該等級基本讚的 2 倍（上限 ${maxBonusLikes.toLocaleString()} 讚）`,
        );
        return;
      }
    }

    const payload: CreateOrderInput = {
      personaId: effectivePersonaId,
      orderTypeId: effectiveOrderTypeId,
      title: title.trim(),
      description: description.trim(),
      difficulty,
      isTimed,
      autoAccept: isTimed ? autoAccept : false,
      deadlineDate: isTimed ? deadlineDate : undefined,
      deadlineTime: isTimed ? deadlineTime : undefined,
      releaseDate: resolvedReleaseDate,
      bonusMode,
      bonusPerDay: bonusMode === 'early_per_day' ? parsedPerDay : 0,
      bonusInitial: bonusMode === 'decay_from_release' ? parsedInitial : 0,
      bonusDecayPerDay: bonusMode === 'decay_from_release' ? parsedDecay : 0,
      releaseNextOnFailOrExpire: isSeriesOrder ? releaseNextOnFailOrExpire : false,
      attachments,
      clonedFromOrderId: initialDraft?.clonedFromOrderId ?? null,
    };

    setSubmitting(true);
    try {
      if (targetSeries && onAppendSeriesStep && !editingOrder) {
        await onAppendSeriesStep(targetSeries.id, {
          orderTypeId: payload.orderTypeId,
          title: payload.title,
          description: payload.description,
          difficulty: payload.difficulty,
          isTimed: payload.isTimed,
          autoAccept: payload.autoAccept,
          releaseDate: payload.releaseDate,
          deadlineDate: payload.deadlineDate,
          deadlineTime: payload.deadlineTime,
          bonusMode: payload.bonusMode,
          bonusPerDay: payload.bonusPerDay,
          bonusInitial: payload.bonusInitial,
          bonusDecayPerDay: payload.bonusDecayPerDay,
          releaseNextOnFailOrExpire,
          attachments,
        });
      } else if (editingOrder && onUpdate) {
        await onUpdate(editingOrder.id, payload);
      } else {
        await onSubmit(payload);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : isEditing
            ? '更新訂單失敗'
            : isAppendingToSeries
              ? '追加系列步驟失敗'
              : '開立訂單失敗',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const parsedPreviewPerDay = Math.max(0, Math.floor(Number(bonusPerDayInput) || 0));
  const parsedPreviewInitial = Math.max(0, Math.floor(Number(bonusInitialInput) || 0));
  const parsedPreviewDecay = Math.max(0, Math.floor(Number(bonusDecayInput) || 0));
  const previewEval =
    bonusMode === 'none'
      ? null
      : evaluateBonusLikes(
          {
            bonusMode,
            bonusPerDay: parsedPreviewPerDay,
            bonusInitial: parsedPreviewInitial,
            bonusDecayPerDay: parsedPreviewDecay,
            releaseAt:
              useScheduledRelease && releaseDate
                ? buildTaiwanStartOfDayIso(releaseDate)
                : null,
            createdAt: editingOrder?.createdAt ?? renderNowIso,
            deadlineAt:
              isTimed && deadlineDate
                ? buildTaiwanDeadlineIso(deadlineDate, deadlineTime)
                : null,
            isTimed,
          },
          renderNowIso,
        );

  return (
    <div
      id="create-order-modal"
      className={`modal-backdrop ${backdropClassName}`.trim()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-order-modal-title"
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <div className="page-eyebrow">
              {isEditing
                ? 'EDIT DELIVERY ORDER'
                : isAppendingToSeries
                  ? 'APPEND TO ORDER SERIES'
                  : 'NEW DELIVERY ORDER'}
            </div>
            <h2 id="create-order-modal-title" className="modal-title">
              {isEditing
                ? `編輯配送訂單 ${editingOrder?.orderCode ?? ''}`
                : isAppendingToSeries
                  ? `追加系列步驟 — ${targetSeries?.title ?? ''}`
                  : initialDraft?.clonedFromOrderId
                    ? '複製並重發新訂單'
                    : '開立配送訂單'}
            </h2>
          </div>
          <button
            type="button"
            id="modal-close-btn"
            className="icon-btn"
            aria-label="關閉視窗"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        {isAppendingToSeries && targetSeries && (
          <div className="banner cyan" style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Layers size={16} style={{ flexShrink: 0 }} />
            <span>
              新增的步驟將接在系列「<strong>{targetSeries.title}</strong>」最後方；若前一單尚未結案，本單將先保持在待解鎖狀態。
            </span>
          </div>
        )}

        {isEditing && editingOrder && (
          <div className="banner amber" style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Edit3 size={16} style={{ flexShrink: 0 }} />
            <span>
              正在修改 <strong>{editingOrder.orderCode}</strong>，儲存後將立即同步更新訂單內容與獎勵規則。
            </span>
          </div>
        )}

        {!isEditing && !isAppendingToSeries && initialDraft?.clonedFromOrderId && (
          <div className="banner amber" style={{ marginBottom: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
            <CopyPlus size={16} style={{ flexShrink: 0 }} />
            <span>
              草稿來自 <strong>{clonedSourceCode ?? '歷史訂單'}</strong>
              ：已複製原訂單內容並清空截止日期，請確認或更新時間後再正式發出。
            </span>
          </div>
        )}

        {personas.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: '0 0 12px' }}>
              目前尚未建立任何委託分身，請先前往建立分身與所屬單位。
            </p>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                onClose();
                onNavigateToPersonas();
              }}
            >
              前往建立分身
            </button>
          </div>
        ) : orderTypes.length === 0 ? (
          <div className="stack-lg" style={{ gap: 12 }}>
            <div className="empty-state" style={{ padding: 20 }}>
              <p style={{ margin: '0 0 12px' }}>
                尚未建立任何訂單類型，你可以下方自訂類型，或一鍵建立常用類型：
              </p>
              {onBootstrapStarter && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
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
                  {bootstrapping ? '建立中...' : '一鍵建立常用單位與訂單類型'}
                </button>
              )}
            </div>
            <div className="inline-type-drawer">
              <OrderTypeManager
                orderTypes={orderTypes}
                compact
                onCreateOrderType={onCreateOrderType}
                onUpdateOrderType={onUpdateOrderType}
                onDeleteOrderType={onDeleteOrderType}
                onCreated={(created) => setOrderTypeId(created.id)}
              />
            </div>
          </div>
        ) : (
          <form className="form-grid" onSubmit={handleFormSubmit}>
            <div className="form-row-2">
              <div>
                <label className="field-label" htmlFor="order-persona-select">
                  訂單委託人（分身）
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {selectedPersona && (
                    <PersonaAvatar
                      name={selectedPersona.name}
                      avatarUrl={selectedPersona.avatarUrl}
                      size="md"
                    />
                  )}
                  <select
                    id="order-persona-select"
                    className="select-control"
                    style={{ width: '100%' }}
                    disabled={isAppendingToSeries}
                    value={effectivePersonaId}
                    onChange={(e) => setPersonaId(e.target.value)}
                  >
                    {personas.map((persona) => (
                      <option key={persona.id} value={persona.id}>
                        {persona.name}（{unitMap.get(persona.unitId) ?? '未分類'}
                        {persona.title?.trim() ? ` · ${persona.title.trim()}` : ''}）
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <label
                    className="field-label"
                    htmlFor="order-type-select"
                    style={{ marginBottom: 0 }}
                  >
                    訂單類型
                  </label>
                  <button
                    type="button"
                    id="btn-inline-manage-types"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '2px 8px', fontSize: 12 }}
                    onClick={() => setShowTypeDrawer((prev) => !prev)}
                  >
                    <Tag size={12} />
                    {showTypeDrawer ? '收起管理' : '+ 自訂／修改類型'}
                  </button>
                </div>
                <select
                  id="order-type-select"
                  className="select-control"
                  style={{ width: '100%' }}
                  value={effectiveOrderTypeId}
                  onChange={(e) => setOrderTypeId(e.target.value)}
                >
                  {orderTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {showTypeDrawer && (
              <div className="inline-type-drawer" id="inline-order-type-drawer">
                <OrderTypeManager
                  orderTypes={orderTypes}
                  compact
                  onCreateOrderType={onCreateOrderType}
                  onUpdateOrderType={onUpdateOrderType}
                  onDeleteOrderType={onDeleteOrderType}
                  onCreated={(created) => {
                    setOrderTypeId(created.id);
                    setShowTypeDrawer(false);
                  }}
                />
              </div>
            )}

            <div>
              <label className="field-label" htmlFor="order-title-input">
                訂單標題
              </label>
              <input
                id="order-title-input"
                type="text"
                className="input-control"
                placeholder="例如：完成蝦皮賣場銀行帳號綁定"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="order-desc-input">
                訂單內容描述（選填）
              </label>
              <textarea
                id="order-desc-input"
                className="textarea-control"
                placeholder="填寫任務細節、注意事項或驗收條件..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 6,
                }}
              >
                <span className="field-label" style={{ marginBottom: 0 }}>
                  難度規模（1～10 級）
                </span>
                <span
                  className="mono"
                  style={{ fontSize: 13, color: 'var(--accent-amber)', fontWeight: 700 }}
                >
                  目前選擇：{selectedLevel.label} → 基本獎勵 👍{' '}
                  {selectedLevel.likes.toLocaleString()} 讚
                </span>
              </div>
              <div className="difficulty-grid" role="radiogroup" aria-label="難度等級選擇">
                {DIFFICULTY_LEVELS.map((item) => (
                  <button
                    key={item.level}
                    id={`diff-btn-${item.level}`}
                    type="button"
                    className={`diff-btn ${difficulty === item.level ? 'active' : ''}`}
                    onClick={() => handleSelectDifficulty(item.level)}
                  >
                    <span className="diff-btn-level">{item.label}</span>
                    <span className="diff-btn-likes">
                      👍 {item.likes.toLocaleString()}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="field-label">時限設定</span>
              <div className="segmented">
                <button
                  type="button"
                  id="timed-toggle-off"
                  className={`segment-btn ${!isTimed ? 'active' : ''}`}
                  onClick={() => handleToggleTimed(false)}
                >
                  無限時訂單
                </button>
                <button
                  type="button"
                  id="timed-toggle-on"
                  className={`segment-btn ${isTimed ? 'active' : ''}`}
                  onClick={() => handleToggleTimed(true)}
                >
                  限時完成訂單
                </button>
              </div>
            </div>

            {isTimed && (
              <div
                className="panel"
                style={{ padding: 14, backgroundColor: 'var(--bg-elevated)' }}
              >
                <div className="form-row-2" style={{ marginBottom: 12 }}>
                  <div>
                    <label className="field-label" htmlFor="order-deadline-date">
                      截止日期（台灣時間）
                    </label>
                    <input
                      id="order-deadline-date"
                      type="date"
                      className="input-control"
                      value={deadlineDate}
                      onChange={(e) => setDeadlineDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="order-deadline-time">
                      截止時間（選填，預設 23:59）
                    </label>
                    <input
                      id="order-deadline-time"
                      type="time"
                      className="input-control"
                      value={deadlineTime}
                      onChange={(e) => setDeadlineTime(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <span className="field-label">限時單承接方式</span>
                  <div className="segmented">
                    <button
                      type="button"
                      id="accept-mode-manual"
                      className={`segment-btn ${!autoAccept ? 'active' : ''}`}
                      onClick={() => setAutoAccept(false)}
                    >
                      手動接（先進入待承接）
                    </button>
                    <button
                      type="button"
                      id="accept-mode-auto"
                      className={`segment-btn ${autoAccept ? 'active' : ''}`}
                      onClick={() => setAutoAccept(true)}
                    >
                      自動強制接（發出即承接）
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Release Date Scheduling */}
            <div>
              <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarClock size={14} style={{ color: 'var(--accent-cyan)' }} />
                釋出排程設定
              </span>
              <div className="segmented">
                <button
                  type="button"
                  id="release-mode-now"
                  className={`segment-btn ${!useScheduledRelease ? 'active' : ''}`}
                  onClick={() => handleToggleScheduledRelease(false)}
                >
                  立即釋出
                </button>
                <button
                  type="button"
                  id="release-mode-scheduled"
                  className={`segment-btn ${useScheduledRelease ? 'active' : ''}`}
                  disabled={editingOrder?.status === 'accepted'}
                  onClick={() => handleToggleScheduledRelease(true)}
                >
                  指定未來釋出日
                </button>
              </div>
              {editingOrder?.status === 'accepted' && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                  此訂單目前已承接進行中；若需延後排程請先退回待承接再編輯。
                </div>
              )}
              {useScheduledRelease && (
                <div
                  className="panel"
                  style={{ padding: 14, backgroundColor: 'var(--bg-elevated)', marginTop: 10 }}
                >
                  <label className="field-label" htmlFor="order-release-date">
                    預定釋出日期（台灣時間 00:00 自動釋出）
                  </label>
                  <input
                    id="order-release-date"
                    type="date"
                    className="input-control"
                    value={releaseDate}
                    onChange={(e) => setReleaseDate(e.target.value)}
                  />
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                    未到釋出日期前將隱藏於「未來訂單」，需開啟「顯示未來訂單」才看得到（也可手動提前立即釋出）。
                  </div>
                </div>
              )}
            </div>

            {/* Bonus Likes Rules */}
            <div>
              <span className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={14} style={{ color: 'var(--accent-emerald)' }} />
                額外獎勵讚規則（選填，絕不倒扣基本讚）
              </span>
              <div className="segmented segmented-3">
                {(['none', 'early_per_day', 'decay_from_release'] as const).map((modeKey) => {
                  const disabled = modeKey === 'early_per_day' && !isTimed;
                  return (
                    <button
                      key={modeKey}
                      type="button"
                      id={`bonus-mode-${modeKey}`}
                      className={`segment-btn ${bonusMode === modeKey ? 'active' : ''}`}
                      disabled={disabled}
                      onClick={() => handleSelectBonusMode(modeKey)}
                    >
                      {BONUS_MODE_LABELS[modeKey]}
                    </button>
                  );
                })}
              </div>
              {!isTimed && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6 }}>
                  提示：切換為「限時完成訂單」後可啟用「{BONUS_MODE_LABELS.early_per_day}」。
                </div>
              )}

              {bonusMode === 'early_per_day' && (
                <div
                  className="panel"
                  style={{ padding: 14, backgroundColor: 'var(--bg-elevated)', marginTop: 10 }}
                >
                  <label className="field-label" htmlFor="bonus-per-day-input">
                    每提早 1 個台灣日曆天完成加碼讚數（N，上限 {maxBonusLikes.toLocaleString()}）
                  </label>
                  <input
                    id="bonus-per-day-input"
                    type="number"
                    min={1}
                    max={maxBonusLikes}
                    step={1}
                    className="input-control"
                    value={bonusPerDayInput}
                    onChange={(e) => setBonusPerDayInput(e.target.value)}
                  />
                  {previewEval && (
                    <div style={{ fontSize: 12, color: 'var(--accent-emerald)', marginTop: 8 }}>
                      試算預覽：若今日結案 → +{previewEval.bonusLikes.toLocaleString()} 讚（{previewEval.summary}）
                    </div>
                  )}
                </div>
              )}

              {bonusMode === 'decay_from_release' && (
                <div
                  className="panel"
                  style={{ padding: 14, backgroundColor: 'var(--bg-elevated)', marginTop: 10 }}
                >
                  <div className="form-row-2">
                    <div>
                      <label className="field-label" htmlFor="bonus-initial-input">
                        釋出首日額外獎勵讚（N，上限 {maxBonusLikes.toLocaleString()}）
                      </label>
                      <input
                        id="bonus-initial-input"
                        type="number"
                        min={1}
                        max={maxBonusLikes}
                        step={1}
                        className="input-control"
                        value={bonusInitialInput}
                        onChange={(e) => setBonusInitialInput(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="bonus-decay-input">
                        每經過 1 天遞減讚數（k）
                      </label>
                      <input
                        id="bonus-decay-input"
                        type="number"
                        min={0}
                        step={1}
                        className="input-control"
                        value={bonusDecayInput}
                        onChange={(e) => setBonusDecayInput(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--accent-emerald)', marginTop: 8 }}>
                    {(() => {
                      const zeroDays = computeDecayZeroDays(
                        parsedPreviewInitial,
                        parsedPreviewDecay,
                      );
                      return (
                        <>
                          規則預覽：第 1 天 +{parsedPreviewInitial}、第 2 天 +
                          {Math.max(0, parsedPreviewInitial - parsedPreviewDecay)}、第 3 天 +
                          {Math.max(0, parsedPreviewInitial - parsedPreviewDecay * 2)}
                          {zeroDays !== null
                            ? `｜預計釋出第 ${zeroDays + 1} 天起歸 0（滿 ${zeroDays} 天，不扣基本讚）`
                            : '（不會自動歸 0，不扣基本讚）'}
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>

            {/* Order Photo Attachments */}
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <span className="field-label" style={{ marginBottom: 0 }}>
                  附件照片（選填，支援繳費 QR Code／活動資訊，最多 6 張）
                </span>
                <label
                  htmlFor="order-attachment-input"
                  id="btn-upload-order-attachment"
                  className="btn btn-ghost btn-sm"
                  style={{ cursor: uploadingAttachment ? 'wait' : 'pointer' }}
                >
                  <Upload size={13} />
                  {uploadingAttachment ? '壓縮上傳中...' : '上傳附件照片'}
                </label>
                <input
                  id="order-attachment-input"
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  disabled={uploadingAttachment}
                  onChange={handleAttachmentFileChange}
                />
              </div>
              {attachments.length > 0 && (
                <div className="attachment-editor-grid">
                  {attachments.map((att) => (
                    <div
                      key={att.id ?? att.filePath}
                      className="attachment-editor-item"
                    >
                      <HoverImageTrigger
                        src={att.publicUrl}
                        alt={att.fileName}
                        caption={att.fileName}
                        previewMaxSize={380}
                        enableLightboxOnClick
                        className="attachment-thumb-btn"
                      >
                        <img
                          src={att.publicUrl}
                          alt={att.fileName}
                          className="attachment-thumb-img"
                        />
                      </HoverImageTrigger>
                      <button
                        type="button"
                        className="attachment-remove-btn"
                        aria-label={`移除附件 ${att.fileName}`}
                        onClick={() => handleRemoveAttachment(att)}
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isSeriesOrder && (
              <div
                className="panel"
                style={{ padding: 12, backgroundColor: 'var(--bg-elevated)' }}
              >
                <label className="inline-check">
                  <input
                    id="order-release-next-checkbox"
                    type="checkbox"
                    checked={releaseNextOnFailOrExpire}
                    onChange={(e) =>
                      setReleaseNextOnFailOrExpire(e.target.checked)
                    }
                  />
                  <span>若此單失敗、取消或過期，仍自動釋出系列下一單</span>
                </label>
              </div>
            )}

            {error && <div className="banner error">{error}</div>}

            {isEditing && editingOrder && onDelete && deleteConfirmOpen && (
              <div className="banner error" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <span>
                  確定要永久刪除 <strong>{editingOrder.orderCode}</strong> 嗎？此動作無法復原。
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={deleting}
                    onClick={() => setDeleteConfirmOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    id="btn-confirm-delete-order"
                    className="btn btn-danger btn-sm"
                    disabled={deleting}
                    onClick={handleDeleteConfirm}
                  >
                    <Trash2 size={13} />
                    {deleting ? '刪除中...' : '確認永久刪除'}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
              <div>
                {isEditing && editingOrder && onDelete && !deleteConfirmOpen && (
                  <button
                    type="button"
                    id="btn-delete-order"
                    className="btn btn-danger btn-sm"
                    disabled={submitting || uploadingAttachment}
                    onClick={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 size={14} />
                    刪除訂單
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  取消
                </button>
                <button
                  type="submit"
                  id="submit-create-order-btn"
                  className="btn btn-primary"
                  disabled={submitting || uploadingAttachment}
                >
                  {submitting
                    ? isEditing
                      ? '儲存修改中...'
                      : isAppendingToSeries
                        ? '追加處理中...'
                        : '開單處理中...'
                    : isEditing
                      ? '儲存訂單修改'
                      : isAppendingToSeries
                        ? '追加至系列'
                        : '確認發出訂單'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
