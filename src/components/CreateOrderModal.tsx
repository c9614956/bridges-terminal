import { useState, type FormEvent } from 'react';
import { CopyPlus, Tag, X } from 'lucide-react';
import type { CreateOrderInput, OrderType, Persona, Unit } from '../types/domain';
import { DIFFICULTY_LEVELS } from '../lib/constants';
import { buildTaiwanDeadlineIso, getTaiwanDateString } from '../lib/taiwanTime';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface CreateOrderModalProps {
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  initialDraft: CreateOrderInput | null;
  clonedSourceCode?: string | null;
  onClose: () => void;
  onSubmit: (input: CreateOrderInput) => Promise<void>;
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
  clonedSourceCode,
  onClose,
  onSubmit,
  onNavigateToPersonas,
  onBootstrapStarter,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
}: CreateOrderModalProps) {
  const unitMap = new Map(units.map((u) => [u.id, u.name]));

  const [personaId, setPersonaId] = useState(
    initialDraft?.personaId ?? personas[0]?.id ?? '',
  );
  const [orderTypeId, setOrderTypeId] = useState(
    initialDraft?.orderTypeId ?? orderTypes[0]?.id ?? '',
  );
  const [title, setTitle] = useState(initialDraft?.title ?? '');
  const [description, setDescription] = useState(initialDraft?.description ?? '');
  const [difficulty, setDifficulty] = useState(initialDraft?.difficulty ?? 3);
  const [isTimed, setIsTimed] = useState(initialDraft?.isTimed ?? false);
  const [autoAccept, setAutoAccept] = useState(initialDraft?.autoAccept ?? false);
  const [deadlineDate, setDeadlineDate] = useState(
    initialDraft?.deadlineDate ?? '',
  );
  const [deadlineTime, setDeadlineTime] = useState(
    initialDraft?.deadlineTime ?? '',
  );
  const [submitting, setSubmitting] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [showTypeDrawer, setShowTypeDrawer] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectivePersonaId = personaId || personas[0]?.id || '';
  const effectiveOrderTypeId = orderTypeId || orderTypes[0]?.id || '';
  const selectedPersona = personas.find((p) => p.id === effectivePersonaId) ?? null;

  const selectedLevel =
    DIFFICULTY_LEVELS.find((item) => item.level === difficulty) ??
    DIFFICULTY_LEVELS[0];

  function handleToggleTimed(nextTimed: boolean) {
    setIsTimed(nextTimed);
    if (nextTimed && !deadlineDate && !initialDraft?.clonedFromOrderId) {
      setDeadlineDate(getTaiwanDateString(new Date(Date.now() + 86_400_000)));
    }
    if (!nextTimed) {
      setAutoAccept(false);
    }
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
      } catch {
        setError('截止日期或時間格式不正確');
        return;
      }
    }

    setSubmitting(true);
    try {
      await onSubmit({
        personaId: effectivePersonaId,
        orderTypeId: effectiveOrderTypeId,
        title: title.trim(),
        description: description.trim(),
        difficulty,
        isTimed,
        autoAccept: isTimed ? autoAccept : false,
        deadlineDate: isTimed ? deadlineDate : undefined,
        deadlineTime: isTimed ? deadlineTime : undefined,
        clonedFromOrderId: initialDraft?.clonedFromOrderId ?? null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '開立訂單失敗');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-order-modal-title"
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <div className="page-eyebrow">NEW DELIVERY ORDER</div>
            <h2 id="create-order-modal-title" className="modal-title">
              {initialDraft?.clonedFromOrderId ? '複製並重發新訂單' : '開立配送訂單'}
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

        {initialDraft?.clonedFromOrderId && (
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
                    value={effectivePersonaId}
                    onChange={(e) => setPersonaId(e.target.value)}
                  >
                    {personas.map((persona) => (
                      <option key={persona.id} value={persona.id}>
                        {persona.name}（{unitMap.get(persona.unitId) ?? '未分類'}）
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
                    onClick={() => setDifficulty(item.level)}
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

            {error && <div className="banner error">{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                type="submit"
                id="submit-create-order-btn"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? '開單處理中...' : '確認發出訂單'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
