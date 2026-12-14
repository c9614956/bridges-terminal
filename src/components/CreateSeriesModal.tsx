import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Layers,
  Plus,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AttachmentInput,
  BonusMode,
  CreateSeriesInput,
  CreateSeriesStepInput,
  OrderType,
  Persona,
  Unit,
} from '../types/domain';
import {
  BONUS_MODE_LABELS,
  DIFFICULTY_LEVELS,
  getDefaultDecayBonus,
  MAX_SERIES_STEPS,
} from '../lib/constants';
import { computeDecayZeroDays } from '../lib/orderEngine';
import { buildTaiwanDeadlineIso, buildTaiwanStartOfDayIso, formatTaiwanDateTime } from '../lib/taiwanTime';
import { HoverImageTrigger } from './ImageZoomPreview';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface StepDraft {
  clientKey: string;
  orderTypeId: string;
  title: string;
  description: string;
  difficulty: number;
  isTimed: boolean;
  autoAccept: boolean;
  releaseDate: string;
  deadlineDate: string;
  deadlineTime: string;
  bonusMode: BonusMode;
  bonusPerDayInput: string;
  bonusInitialInput: string;
  bonusDecayInput: string;
  releaseNextOnFailOrExpire: boolean;
  attachments: AttachmentInput[];
  uploading: boolean;
}

interface CreateSeriesModalProps {
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  onClose: () => void;
  onSubmit: (input: CreateSeriesInput) => Promise<void>;
  onNavigateToPersonas: () => void;
  onBootstrapStarter?: () => Promise<void>;
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
  onUploadAttachment: (file: File) => Promise<AttachmentInput>;
  onDeleteAttachmentFile: (filePath: string) => Promise<void>;
}

let stepKeyCounter = 1;
function makeStepDraft(defaultOrderTypeId: string): StepDraft {
  return {
    clientKey: `step-${stepKeyCounter++}`,
    orderTypeId: defaultOrderTypeId,
    title: '',
    description: '',
    difficulty: 3,
    isTimed: false,
    autoAccept: false,
    releaseDate: '',
    deadlineDate: '',
    deadlineTime: '',
    bonusMode: 'none',
    bonusPerDayInput: '10',
    bonusInitialInput: '30',
    bonusDecayInput: '5',
    releaseNextOnFailOrExpire: false,
    attachments: [],
    uploading: false,
  };
}

export function CreateSeriesModal({
  personas,
  units,
  orderTypes,
  onClose,
  onSubmit,
  onNavigateToPersonas,
  onBootstrapStarter,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
  onUploadAttachment,
  onDeleteAttachmentFile,
}: CreateSeriesModalProps) {
  const unitMap = new Map(units.map((u) => [u.id, u.name]));
  const defaultTypeId = orderTypes[0]?.id ?? '';

  const [personaId, setPersonaId] = useState(personas[0]?.id ?? '');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [seriesDescription, setSeriesDescription] = useState('');
  const [completionBonusBaseInput, setCompletionBonusBaseInput] = useState('0');
  const [completionBonusScaledInput, setCompletionBonusScaledInput] = useState('0');
  const [steps, setSteps] = useState<StepDraft[]>(() => [
    makeStepDraft(defaultTypeId),
    makeStepDraft(defaultTypeId),
  ]);
  const [showTypeDrawer, setShowTypeDrawer] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectivePersonaId = personaId || personas[0]?.id || '';
  const selectedPersona = personas.find((p) => p.id === effectivePersonaId) ?? null;

  function updateStep(index: number, patch: Partial<StepDraft>) {
    setSteps((prev) =>
      prev.map((step, idx) => (idx === index ? { ...step, ...patch } : step)),
    );
  }

  function handleAddStep() {
    setSteps((prev) =>
      prev.length >= MAX_SERIES_STEPS
        ? prev
        : [...prev, makeStepDraft(defaultTypeId)],
    );
  }

  function handleMoveStep(index: number, delta: -1 | 1) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  }

  function handleRemoveStep(index: number) {
    if (steps.length <= 1) return;
    const removed = steps[index];
    if (removed && removed.attachments.length > 0) {
      for (const att of removed.attachments) {
        onDeleteAttachmentFile(att.filePath).catch(() => {});
      }
    }
    setSteps((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleUploadStepFiles(
    index: number,
    e: ChangeEvent<HTMLInputElement>,
  ) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const current = steps[index];
    if (!current) return;
    if (current.attachments.length + files.length > 6) {
      setError(`第 ${index + 1} 單最多僅支援 6 張附件照片`);
      return;
    }

    setError(null);
    updateStep(index, { uploading: true });
    try {
      const uploaded: AttachmentInput[] = [];
      for (const file of files) {
        const res = await onUploadAttachment(file);
        uploaded.push(res);
      }
      setSteps((prev) =>
        prev.map((s, idx) =>
          idx === index
            ? { ...s, attachments: [...s.attachments, ...uploaded], uploading: false }
            : s,
        ),
      );
    } catch (err) {
      updateStep(index, { uploading: false });
      setError(err instanceof Error ? err.message : '附件上傳失敗');
    }
  }

  function handleRemoveStepAttachment(stepIndex: number, filePath: string) {
    onDeleteAttachmentFile(filePath).catch(() => {});
    setSteps((prev) =>
      prev.map((s, idx) =>
        idx === stepIndex
          ? {
              ...s,
              attachments: s.attachments.filter((a) => a.filePath !== filePath),
            }
          : s,
      ),
    );
  }

  // Compute live Timed Series status & final deadline preview
  let timedStepCount = 0;
  let finalDeadlineIso: string | null = null;
  let finalDeadlineStepNum: number | null = null;
  let maxDeadlineMs = -1;
  let totalBaseLikes = 0;

  steps.forEach((step, idx) => {
    const diffLikes =
      DIFFICULTY_LEVELS.find((d) => d.level === step.difficulty)?.likes ?? 20;
    totalBaseLikes += diffLikes;
    if (step.isTimed) {
      timedStepCount += 1;
      if (step.deadlineDate) {
        try {
          const iso = buildTaiwanDeadlineIso(step.deadlineDate, step.deadlineTime);
          const ms = new Date(iso).getTime();
          if (ms > maxDeadlineMs) {
            maxDeadlineMs = ms;
            finalDeadlineIso = iso;
            finalDeadlineStepNum = idx + 1;
          }
        } catch {
          // Ignore partial/invalid date during typing
        }
      }
    }
  });

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (!effectivePersonaId) {
      setError('請先選擇委託分身');
      return;
    }
    if (!seriesTitle.trim()) {
      setError('請輸入系列訂單名稱');
      return;
    }
    if (steps.some((s) => s.uploading)) {
      setError('仍有照片正在上傳中，請稍候再提交');
      return;
    }

    const builtSteps: CreateSeriesStepInput[] = [];
    for (let i = 0; i < steps.length; i += 1) {
      const s = steps[i];
      const stepOrderTypeId = s.orderTypeId || orderTypes[0]?.id || '';
      if (!stepOrderTypeId) {
        setError(`第 ${i + 1} 單缺少訂單類型`);
        return;
      }
      if (!s.title.trim()) {
        setError(`請填寫第 ${i + 1} 單的訂單標題`);
        return;
      }
      if (s.isTimed) {
        if (!s.deadlineDate) {
          setError(`第 ${i + 1} 單已設為限時，請選擇截止日期`);
          return;
        }
        try {
          const deadlineIso = buildTaiwanDeadlineIso(s.deadlineDate, s.deadlineTime);
          if (new Date(deadlineIso).getTime() <= Date.now()) {
            setError(`第 ${i + 1} 單的截止時間不可早於或等於目前時間`);
            return;
          }
          if (s.releaseDate) {
            const releaseIso = buildTaiwanStartOfDayIso(s.releaseDate);
            if (new Date(deadlineIso).getTime() <= new Date(releaseIso).getTime()) {
              setError(`第 ${i + 1} 單的截止時間必須晚於釋出日期`);
              return;
            }
          }
        } catch {
          setError(`第 ${i + 1} 單的日期或時間格式不正確`);
          return;
        }
      }

      const perDay = Math.max(0, Math.floor(Number(s.bonusPerDayInput) || 0));
      const initial = Math.max(0, Math.floor(Number(s.bonusInitialInput) || 0));
      const decay = Math.max(0, Math.floor(Number(s.bonusDecayInput) || 0));

      const { maxBonus } = getDefaultDecayBonus(s.difficulty);
      if (s.bonusMode === 'early_per_day') {
        if (perDay <= 0) {
          setError(`第 ${i + 1} 單請輸入大於 0 的每日提早加碼讚數`);
          return;
        }
        if (perDay > maxBonus) {
          setError(
            `第 ${i + 1} 單的每日提早加碼讚數不可超過該等級基本讚的 2 倍（上限 ${maxBonus.toLocaleString()} 讚）`,
          );
          return;
        }
      }
      if (s.bonusMode === 'decay_from_release') {
        if (initial <= 0) {
          setError(`第 ${i + 1} 單請輸入大於 0 的首日額外獎勵讚數`);
          return;
        }
        if (initial > maxBonus) {
          setError(
            `第 ${i + 1} 單的首日額外獎勵讚不可超過該等級基本讚的 2 倍（上限 ${maxBonus.toLocaleString()} 讚）`,
          );
          return;
        }
      }

      builtSteps.push({
        orderTypeId: stepOrderTypeId,
        title: s.title.trim(),
        description: s.description.trim(),
        difficulty: s.difficulty,
        isTimed: s.isTimed,
        autoAccept: s.isTimed ? s.autoAccept : false,
        releaseDate: s.releaseDate || undefined,
        deadlineDate: s.isTimed ? s.deadlineDate : undefined,
        deadlineTime: isTimedOrUndefined(s.isTimed, s.deadlineTime),
        bonusMode: s.bonusMode,
        bonusPerDay: s.bonusMode === 'early_per_day' ? perDay : 0,
        bonusInitial: s.bonusMode === 'decay_from_release' ? initial : 0,
        bonusDecayPerDay: s.bonusMode === 'decay_from_release' ? decay : 0,
        releaseNextOnFailOrExpire: s.releaseNextOnFailOrExpire,
        attachments: s.attachments,
      });
    }

    setSubmitting(true);
    try {
      await onSubmit({
        personaId: effectivePersonaId,
        title: seriesTitle.trim(),
        description: seriesDescription.trim(),
        completionBonusBase: Math.max(
          0,
          Math.floor(Number(completionBonusBaseInput) || 0),
        ),
        completionBonusScaled: Math.max(
          0,
          Math.floor(Number(completionBonusScaledInput) || 0),
        ),
        steps: builtSteps,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立系列訂單失敗');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      id="create-series-modal"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-series-title"
    >
      <div className="modal-dialog series-modal">
        <div className="modal-header">
          <div>
            <div className="page-eyebrow">NEW ORDER SERIES // SEQUENCE CREATOR</div>
            <h2 id="create-series-title" className="modal-title">
              開立系列訂單（動態多步驟任務）
            </h2>
          </div>
          <button
            type="button"
            id="series-modal-close"
            className="icon-btn"
            aria-label="關閉視窗"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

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
          <div className="empty-state">
            <p style={{ margin: '0 0 14px' }}>
              尚未設定「訂單類型」，請先一鍵建立或自訂訂單類型。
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
                {bootstrapping ? '建立中...' : '一鍵建立常用類型'}
              </button>
            )}
          </div>
        ) : (
          <form className="form-grid" onSubmit={handleFormSubmit}>
            {/* Series Metadata */}
            <div className="form-row-2">
              <div>
                <label className="field-label" htmlFor="series-persona-select">
                  系列委託分身
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {selectedPersona && (
                    <PersonaAvatar
                      name={selectedPersona.name}
                      avatarUrl={selectedPersona.avatarUrl}
                      size="md"
                    />
                  )}
                  <select
                    id="series-persona-select"
                    className="select-control"
                    style={{ width: '100%' }}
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
                    htmlFor="series-title-input"
                    style={{ marginBottom: 0 }}
                  >
                    系列總名稱
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '2px 8px', fontSize: 12 }}
                    onClick={() => setShowTypeDrawer((prev) => !prev)}
                  >
                    <Tag size={12} />
                    {showTypeDrawer ? '收起類型管理' : '管理訂單類型'}
                  </button>
                </div>
                <input
                  id="series-title-input"
                  type="text"
                  className="input-control"
                  placeholder="例如：日本旅遊行前採買與預約系列"
                  value={seriesTitle}
                  onChange={(e) => setSeriesTitle(e.target.value)}
                />
              </div>
            </div>

            {showTypeDrawer && (
              <div className="inline-type-drawer">
                <OrderTypeManager
                  orderTypes={orderTypes}
                  compact
                  onCreateOrderType={onCreateOrderType}
                  onUpdateOrderType={onUpdateOrderType}
                  onDeleteOrderType={onDeleteOrderType}
                />
              </div>
            )}

            <div>
              <label className="field-label" htmlFor="series-desc-input">
                系列說明（選填）
              </label>
              <input
                id="series-desc-input"
                type="text"
                className="input-control"
                placeholder="說明整體流程目標，建立後仍可隨時修改未完成步驟或於尾端追加新單。"
                value={seriesDescription}
                onChange={(e) => setSeriesDescription(e.target.value)}
              />
            </div>

            {/* Optional Series Completion Weighted Bonus */}
            <div className="panel" style={{ padding: 12, backgroundColor: 'var(--bg-elevated)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
                <span className="field-label" style={{ marginBottom: 0 }}>
                  全系列完工額外獎勵（選填）：X + Y × [依難度加權之額外讚取得率]
                </span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--accent-cyan)' }}>
                  僅計算含額外讚之步驟並按 LV 加權
                </span>
              </div>
              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="series-bonus-base-input">
                    固定完工讚數（X）
                  </label>
                  <input
                    id="series-bonus-base-input"
                    type="number"
                    min={0}
                    step={1}
                    className="input-control"
                    value={completionBonusBaseInput}
                    onChange={(e) => setCompletionBonusBaseInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="series-bonus-scaled-input">
                    加權浮動滿額（Y）
                  </label>
                  <input
                    id="series-bonus-scaled-input"
                    type="number"
                    min={0}
                    step={1}
                    className="input-control"
                    value={completionBonusScaledInput}
                    onChange={(e) => setCompletionBonusScaledInput(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Live Timed Series Detection & Total Likes Summary */}
            <div
              className={`banner ${timedStepCount > 0 ? 'amber' : ''}`}
              id="series-live-summary-banner"
              style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Layers size={16} style={{ color: timedStepCount > 0 ? 'var(--accent-amber)' : 'var(--accent-cyan)' }} />
                <span>
                  共 <strong>{steps.length}</strong> / {MAX_SERIES_STEPS} 個步驟 · 基本總讚{' '}
                  <strong>{totalBaseLikes.toLocaleString()}</strong>
                </span>
              </div>
              <div className="mono" style={{ fontSize: 12 }}>
                {timedStepCount > 0
                  ? finalDeadlineIso
                    ? `⚠ 限時系列訂單 · 最終關鍵截止：${formatTaiwanDateTime(finalDeadlineIso)}（第 ${finalDeadlineStepNum} 單）`
                    : '⚠ 限時系列訂單（部分步驟已設限時，請填妥截止日）'
                  : '一般順序系列（完成前一單後自動釋出下一單）'}
              </div>
            </div>

            {/* Dynamic Steps Editor */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {steps.map((step, idx) => (
                <div
                  key={step.clientKey}
                  className="series-step-editor"
                  data-series-step-index={idx}
                >
                  <div className="series-step-editor-head">
                    <span className="series-step-num">步驟 #{idx + 1}</span>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', flex: 1 }}>
                      {idx === 0
                        ? '發單後立即生效（或依釋出日）'
                        : '前單結案後自動解鎖釋出'}
                    </span>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={idx === 0}
                        title="上移"
                        onClick={() => handleMoveStep(idx, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        disabled={idx === steps.length - 1}
                        title="下移"
                        onClick={() => handleMoveStep(idx, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                      {steps.length > 1 && (
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="刪除此步驟"
                          onClick={() => handleRemoveStep(idx)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="form-row-2">
                    <div>
                      <label className="field-label" htmlFor={`series-step-title-${idx}`}>
                        步驟標題
                      </label>
                      <input
                        id={`series-step-title-${idx}`}
                        type="text"
                        className="input-control"
                        placeholder={`第 ${idx + 1} 步要做什麼？`}
                        value={step.title}
                        onChange={(e) => updateStep(idx, { title: e.target.value })}
                      />
                    </div>
                    <div className="form-row-2">
                      <div>
                        <label className="field-label" htmlFor={`series-step-type-${idx}`}>
                          訂單類型
                        </label>
                        <select
                          id={`series-step-type-${idx}`}
                          className="select-control"
                          style={{ width: '100%' }}
                          value={step.orderTypeId || defaultTypeId}
                          onChange={(e) => updateStep(idx, { orderTypeId: e.target.value })}
                        >
                          {orderTypes.map((type) => (
                            <option key={type.id} value={type.id}>
                              {type.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`series-step-diff-${idx}`}>
                          難度／基本讚
                        </label>
                        <select
                          id={`series-step-diff-${idx}`}
                          className="select-control"
                          style={{ width: '100%' }}
                          value={step.difficulty}
                          onChange={(e) => {
                            const nextLevel = Number(e.target.value);
                            const nextDefaults = getDefaultDecayBonus(nextLevel);
                            const curPerDay = Math.floor(Number(step.bonusPerDayInput) || 0);
                            updateStep(idx, {
                              difficulty: nextLevel,
                              bonusInitialInput: String(nextDefaults.initial),
                              bonusDecayInput: String(nextDefaults.decayPerDay),
                              ...(curPerDay > nextDefaults.maxBonus
                                ? { bonusPerDayInput: String(nextDefaults.maxBonus) }
                                : {}),
                            });
                          }}
                        >
                          {DIFFICULTY_LEVELS.map((lvl) => (
                            <option key={lvl.level} value={lvl.level}>
                              {lvl.label} (👍 {lvl.likes.toLocaleString()})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  <div>
                    <textarea
                      className="textarea-control"
                      style={{ minHeight: 58 }}
                      placeholder="步驟補充說明（選填）"
                      value={step.description}
                      onChange={(e) => updateStep(idx, { description: e.target.value })}
                    />
                  </div>

                  {/* Step Timing + Release + Bonus Row */}
                  <div className="form-row-2">
                    <div>
                      <label className="field-label" htmlFor={`series-step-release-${idx}`}>
                        指定最早釋出日（選填）
                      </label>
                      <input
                        id={`series-step-release-${idx}`}
                        type="date"
                        className="input-control"
                        value={step.releaseDate}
                        onChange={(e) => updateStep(idx, { releaseDate: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor={`series-step-bonus-${idx}`}>
                        額外獎勵讚規則（選填）
                      </label>
                      <select
                        id={`series-step-bonus-${idx}`}
                        className="select-control"
                        style={{ width: '100%' }}
                        value={step.bonusMode}
                        onChange={(e) => {
                          const mode = e.target.value as BonusMode;
                          updateStep(idx, {
                            bonusMode: mode === 'early_per_day' && !step.isTimed ? 'none' : mode,
                          });
                        }}
                      >
                        <option value="none">{BONUS_MODE_LABELS.none}</option>
                        <option value="early_per_day" disabled={!step.isTimed}>
                          {BONUS_MODE_LABELS.early_per_day}
                        </option>
                        <option value="decay_from_release">
                          {BONUS_MODE_LABELS.decay_from_release}
                        </option>
                      </select>
                    </div>
                  </div>

                  {step.bonusMode === 'early_per_day' && step.isTimed && (
                    <div>
                      <label className="field-label">每提早 1 天完成加碼（+N 讚）</label>
                      <input
                        type="number"
                        min={1}
                        className="input-control"
                        value={step.bonusPerDayInput}
                        onChange={(e) =>
                          updateStep(idx, { bonusPerDayInput: e.target.value })
                        }
                      />
                    </div>
                  )}

                  {step.bonusMode === 'decay_from_release' && (
                    <div>
                      <div className="form-row-2">
                        <div>
                          <label className="field-label">首日獎勵（N）</label>
                          <input
                            type="number"
                            min={1}
                            className="input-control"
                            value={step.bonusInitialInput}
                            onChange={(e) =>
                              updateStep(idx, { bonusInitialInput: e.target.value })
                            }
                          />
                        </div>
                        <div>
                          <label className="field-label">每天遞減（k）</label>
                          <input
                            type="number"
                            min={0}
                            className="input-control"
                            value={step.bonusDecayInput}
                            onChange={(e) =>
                              updateStep(idx, { bonusDecayInput: e.target.value })
                            }
                          />
                        </div>
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--accent-emerald)', marginTop: 6 }}>
                        {(() => {
                          const initVal = Math.max(0, Math.floor(Number(step.bonusInitialInput) || 0));
                          const decVal = Math.max(0, Math.floor(Number(step.bonusDecayInput) || 0));
                          const zeroDays = computeDecayZeroDays(initVal, decVal);
                          return zeroDays !== null
                            ? `預計釋出第 ${zeroDays + 1} 天起歸 0（滿 ${zeroDays} 天，不扣基本讚）`
                            : '不會自動歸 0（不扣基本讚）';
                        })()}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
                    <label className="inline-check">
                      <input
                        id={`series-step-timed-${idx}`}
                        type="checkbox"
                        checked={step.isTimed}
                        onChange={(e) => {
                          const nextTimed = e.target.checked;
                          updateStep(idx, {
                            isTimed: nextTimed,
                            autoAccept: nextTimed ? step.autoAccept : false,
                            bonusMode:
                              !nextTimed && step.bonusMode === 'early_per_day'
                                ? 'none'
                                : step.bonusMode,
                          });
                        }}
                      />
                      <span>設為限時訂單</span>
                    </label>

                    {step.isTimed && (
                      <label className="inline-check">
                        <input
                          id={`series-step-auto-${idx}`}
                          type="checkbox"
                          checked={step.autoAccept}
                          onChange={(e) =>
                            updateStep(idx, { autoAccept: e.target.checked })
                          }
                        />
                        <span>釋出即自動強制接</span>
                      </label>
                    )}

                    <label className="inline-check">
                      <input
                        id={`series-step-release-next-${idx}`}
                        type="checkbox"
                        checked={step.releaseNextOnFailOrExpire}
                        onChange={(e) =>
                          updateStep(idx, {
                            releaseNextOnFailOrExpire: e.target.checked,
                          })
                        }
                      />
                      <span>若此單失敗、取消或過期，仍自動釋出下一單</span>
                    </label>
                  </div>

                  {step.isTimed && (
                    <div className="form-row-2">
                      <div>
                        <label className="field-label" htmlFor={`series-step-deadline-${idx}`}>
                          截止日期（台灣時間）
                        </label>
                        <input
                          id={`series-step-deadline-${idx}`}
                          type="date"
                          className="input-control"
                          value={step.deadlineDate}
                          onChange={(e) =>
                            updateStep(idx, { deadlineDate: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`series-step-time-${idx}`}>
                          截止時間（預設 23:59）
                        </label>
                        <input
                          id={`series-step-time-${idx}`}
                          type="time"
                          className="input-control"
                          value={step.deadlineTime}
                          onChange={(e) =>
                            updateStep(idx, { deadlineTime: e.target.value })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {/* Step Attachments */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                    <label className="btn btn-ghost btn-sm" style={{ cursor: 'pointer' }}>
                      <Upload size={13} />
                      {step.uploading ? '上傳中...' : '附加圖片'}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        style={{ display: 'none' }}
                        disabled={step.uploading}
                        onChange={(e) => handleUploadStepFiles(idx, e)}
                      />
                    </label>

                    {step.attachments.map((att) => (
                      <div key={att.filePath} className="attachment-editor-item">
                        <HoverImageTrigger
                          src={att.publicUrl}
                          alt={att.fileName}
                          caption={att.fileName}
                          previewMaxSize={320}
                          enableLightboxOnClick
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
                          title="移除照片"
                          onClick={() => handleRemoveStepAttachment(idx, att.filePath)}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              id="btn-add-series-step"
              className="btn btn-ghost btn-full"
              disabled={steps.length >= MAX_SERIES_STEPS}
              onClick={handleAddStep}
            >
              <Plus size={15} />
              {steps.length >= MAX_SERIES_STEPS
                ? `已達系列上限 ${MAX_SERIES_STEPS} 單`
                : `+ 新增下一個步驟（目前共 ${steps.length} / ${MAX_SERIES_STEPS} 單）`}
            </button>

            {error && <div className="banner error">{error}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                取消
              </button>
              <button
                type="submit"
                id="submit-create-series-btn"
                className="btn btn-primary"
                disabled={submitting}
              >
                {submitting ? '系列建單中...' : `建立系列訂單（共 ${steps.length} 單）`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function isTimedOrUndefined(isTimed: boolean, value: string): string | undefined {
  return isTimed && value ? value : undefined;
}
