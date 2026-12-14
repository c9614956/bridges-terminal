import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { CalendarDays, Plus, Repeat, Tag, Trash2, Upload, X } from 'lucide-react';
import type {
  AttachmentInput,
  BonusMode,
  CreateRecurringRuleInput,
  OrderType,
  OverlapPolicy,
  Persona,
  RecurrenceConfig,
  RecurrenceEndMode,
  RecurrenceType,
  RecurringDeadlineMode,
  RecurringRule,
  Unit,
  UpdateRecurringRuleInput,
  YearMonthDay,
} from '../types/domain';
import {
  BONUS_MODE_LABELS,
  DIFFICULTY_LEVELS,
  getDefaultDecayBonus,
  RECURRENCE_TYPE_LABELS,
  WEEKDAY_LABELS,
} from '../lib/constants';
import { computeDecayZeroDays } from '../lib/orderEngine';
import { previewNextOccurrences } from '../lib/recurringEngine';
import { formatTaiwanDateTime, getTaiwanDateString } from '../lib/taiwanTime';
import { HoverImageTrigger } from './ImageZoomPreview';
import { OrderTypeManager } from './OrderTypeManager';
import { PersonaAvatar } from './PersonaAvatar';

interface RecurringRuleModalProps {
  personas: Persona[];
  units: Unit[];
  orderTypes: OrderType[];
  editingRule?: RecurringRule | null;
  onClose: () => void;
  onSubmit: (input: CreateRecurringRuleInput) => Promise<void>;
  onUpdate?: (ruleId: string, input: UpdateRecurringRuleInput) => Promise<void>;
  onUploadAttachment: (file: File) => Promise<AttachmentInput>;
  onDeleteAttachmentFile: (filePath: string) => Promise<void>;
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
}

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

export function RecurringRuleModal({
  personas,
  units,
  orderTypes,
  editingRule,
  onClose,
  onSubmit,
  onUpdate,
  onUploadAttachment,
  onDeleteAttachmentFile,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
}: RecurringRuleModalProps) {
  const isEditing = Boolean(editingRule);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u.name])), [units]);
  const [renderNow] = useState(() => new Date());
  const todayDate = getTaiwanDateString(renderNow);

  const [personaId, setPersonaId] = useState(
    editingRule?.personaId ?? personas[0]?.id ?? '',
  );
  const [orderTypeId, setOrderTypeId] = useState(
    editingRule?.orderTypeId ?? orderTypes[0]?.id ?? '',
  );
  const [title, setTitle] = useState(editingRule?.title ?? '');
  const [description, setDescription] = useState(editingRule?.description ?? '');
  const [difficulty, setDifficulty] = useState(editingRule?.difficulty ?? 3);

  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>(
    editingRule?.recurrenceType ?? 'monthly_days',
  );
  const cfg = editingRule?.recurrenceConfig ?? {};

  const [intervalDays, setIntervalDays] = useState(
    String(cfg.intervalDays ?? 1),
  );
  const [intervalWeeks, setIntervalWeeks] = useState(
    String(cfg.intervalWeeks ?? 1),
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    cfg.weekdays && cfg.weekdays.length > 0 ? cfg.weekdays : [1, 3, 5],
  );
  const [intervalMonths, setIntervalMonths] = useState(
    String(cfg.intervalMonths ?? 1),
  );
  const [monthDays, setMonthDays] = useState<number[]>(
    cfg.monthDays && cfg.monthDays.length > 0 ? cfg.monthDays : [21],
  );
  const [includeLastDay, setIncludeLastDay] = useState(
    Boolean(cfg.includeLastDay),
  );
  const [intervalYears, setIntervalYears] = useState(
    String(cfg.intervalYears ?? 1),
  );
  const [yearDates, setYearDates] = useState<YearMonthDay[]>(
    cfg.yearDates && cfg.yearDates.length > 0
      ? cfg.yearDates
      : [{ month: 5, day: 1 }],
  );
  const [newYearMonth, setNewYearMonth] = useState('5');
  const [newYearDay, setNewYearDay] = useState('15');

  const [specificDates, setSpecificDates] = useState<string[]>(
    cfg.specificDates ?? [todayDate],
  );
  const [newSpecificDate, setNewSpecificDate] = useState(todayDate);

  const [afterCompletionDays, setAfterCompletionDays] = useState(
    String(cfg.afterCompletionDays ?? 7),
  );

  const [isTimed, setIsTimed] = useState(editingRule?.isTimed ?? false);
  const [autoAccept, setAutoAccept] = useState(editingRule?.autoAccept ?? false);
  const [deadlineMode, setDeadlineMode] = useState<RecurringDeadlineMode>(
    cfg.deadlineMode ?? 'relative_days',
  );
  const [deadlineOffsetDays, setDeadlineOffsetDays] = useState(
    String(cfg.deadlineOffsetDays ?? 3),
  );
  const [deadlineMonthOffset, setDeadlineMonthOffset] = useState(
    String(cfg.deadlineMonthOffset ?? 1),
  );
  const [deadlineDayOfMonth, setDeadlineDayOfMonth] = useState(
    String(cfg.deadlineDayOfMonth ?? 8),
  );
  const [deadlineTime, setDeadlineTime] = useState(cfg.deadlineTime ?? '23:59');

  const initialDecayDefaults = getDefaultDecayBonus(difficulty);
  const [bonusMode, setBonusMode] = useState<BonusMode>(
    editingRule?.bonusMode ?? 'none',
  );
  const [bonusPerDayInput, setBonusPerDayInput] = useState(
    String(editingRule?.bonusPerDay ?? 10),
  );
  const [bonusInitialInput, setBonusInitialInput] = useState(
    String(editingRule?.bonusInitial ?? initialDecayDefaults.initial),
  );
  const [bonusDecayInput, setBonusDecayInput] = useState(
    String(editingRule?.bonusDecayPerDay ?? initialDecayDefaults.decayPerDay),
  );

  const [anchorDate, setAnchorDate] = useState(
    editingRule?.anchorDate ?? todayDate,
  );
  const [overlapPolicy, setOverlapPolicy] = useState<OverlapPolicy>(
    editingRule?.overlapPolicy ?? 'stack',
  );
  const [endMode, setEndMode] = useState<RecurrenceEndMode>(
    editingRule?.endMode ?? 'never',
  );
  const [endDate, setEndDate] = useState(editingRule?.endDate ?? '');
  const [maxOccurrences, setMaxOccurrences] = useState(
    String(editingRule?.maxOccurrences ?? 12),
  );
  const [isActive, setIsActive] = useState(editingRule?.isActive ?? true);

  const [attachments, setAttachments] = useState<AttachmentInput[]>(
    editingRule?.templateAttachments ?? [],
  );
  const [uploading, setUploading] = useState(false);
  const [showTypeDrawer, setShowTypeDrawer] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectivePersonaId = personaId || personas[0]?.id || '';
  const effectiveOrderTypeId = orderTypeId || orderTypes[0]?.id || '';
  const selectedPersona = personas.find((p) => p.id === effectivePersonaId) ?? null;

  function buildConfig(): RecurrenceConfig {
    return {
      intervalDays: Math.max(1, Math.floor(Number(intervalDays) || 1)),
      intervalWeeks: Math.max(1, Math.floor(Number(intervalWeeks) || 1)),
      weekdays: [...weekdays].sort((a, b) => a - b),
      intervalMonths: Math.max(1, Math.floor(Number(intervalMonths) || 1)),
      monthDays: [...monthDays].sort((a, b) => a - b),
      includeLastDay,
      intervalYears: Math.max(1, Math.floor(Number(intervalYears) || 1)),
      yearDates: [...yearDates],
      specificDates: [...specificDates].sort(),
      afterCompletionDays: Math.max(
        1,
        Math.floor(Number(afterCompletionDays) || 1),
      ),
      deadlineMode: isTimed ? deadlineMode : undefined,
      deadlineOffsetDays: Math.max(0, Math.floor(Number(deadlineOffsetDays) || 0)),
      deadlineMonthOffset: Math.max(
        0,
        Math.floor(Number(deadlineMonthOffset) || 0),
      ),
      deadlineDayOfMonth: Math.min(
        31,
        Math.max(1, Math.floor(Number(deadlineDayOfMonth) || 1)),
      ),
      deadlineTime: deadlineTime.trim() || '23:59',
    };
  }

  const previewItems = previewNextOccurrences(
    {
      recurrenceType,
      recurrenceConfig: buildConfig(),
      anchorDate: anchorDate || todayDate,
      nextRunDate:
        editingRule?.nextRunDate ?? (anchorDate || todayDate),
      endMode,
      endDate: endMode === 'until_date' && endDate ? endDate : null,
      maxOccurrences:
        endMode === 'max_occurrences'
          ? Math.max(1, Math.floor(Number(maxOccurrences) || 1))
          : null,
      generatedCount: editingRule?.generatedCount ?? 0,
      isTimed,
      lastGeneratedDate: editingRule?.lastGeneratedDate ?? null,
    },
    5,
    renderNow,
  );

  function toggleWeekday(wd: number) {
    setWeekdays((prev) =>
      prev.includes(wd)
        ? prev.length > 1
          ? prev.filter((x) => x !== wd)
          : prev
        : [...prev, wd],
    );
  }

  function toggleMonthDay(d: number) {
    setMonthDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d],
    );
  }

  function handleAddYearDate() {
    const m = Math.min(12, Math.max(1, Math.floor(Number(newYearMonth) || 1)));
    const d = Math.min(31, Math.max(1, Math.floor(Number(newYearDay) || 1)));
    if (yearDates.some((x) => x.month === m && x.day === d)) return;
    setYearDates((prev) => [...prev, { month: m, day: d }]);
  }

  function handleAddSpecificDate() {
    const clean = newSpecificDate.trim();
    if (!clean || specificDates.includes(clean)) return;
    setSpecificDates((prev) => [...prev, clean].sort());
  }

  async function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    if (attachments.length + files.length > 6) {
      setError('範本附件最多支援 6 張照片');
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const added: AttachmentInput[] = [];
      for (const file of files) {
        added.push(await onUploadAttachment(file));
      }
      setAttachments((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '附件上傳失敗');
    } finally {
      setUploading(false);
    }
  }

  function handleRemoveAtt(item: AttachmentInput) {
    if (!item.id) {
      onDeleteAttachmentFile(item.filePath).catch(() => {});
    }
    setAttachments((prev) =>
      prev.filter((a) => a.filePath !== item.filePath),
    );
  }

  async function handleSubmit(e: FormEvent) {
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
      setError('請填寫週期訂單標題');
      return;
    }
    if (recurrenceType === 'weekly' && weekdays.length === 0) {
      setError('每週重複至少需選擇一天星期');
      return;
    }
    if (
      recurrenceType === 'monthly_days' &&
      monthDays.length === 0 &&
      !includeLastDay
    ) {
      setError('每月重複至少需選擇一天日期或勾選「含每月最後一天」');
      return;
    }
    if (recurrenceType === 'yearly_dates' && yearDates.length === 0) {
      setError('每年重複至少需設定一個月／日');
      return;
    }
    if (recurrenceType === 'specific_dates' && specificDates.length === 0) {
      setError('指定日期清單至少需包含一個日期');
      return;
    }
    if (endMode === 'until_date' && !endDate) {
      setError('請設定結束日期');
      return;
    }

    const perDay = Math.max(0, Math.floor(Number(bonusPerDayInput) || 0));
    const initial = Math.max(0, Math.floor(Number(bonusInitialInput) || 0));
    const decay = Math.max(0, Math.floor(Number(bonusDecayInput) || 0));

    const { maxBonus } = getDefaultDecayBonus(difficulty);
    if (bonusMode === 'early_per_day' && isTimed) {
      if (perDay <= 0) {
        setError('提早加碼讚數必須大於 0');
        return;
      }
      if (perDay > maxBonus) {
        setError(
          `提早加碼讚數不可超過該等級基本讚的 2 倍（上限 ${maxBonus.toLocaleString()} 讚）`,
        );
        return;
      }
    }
    if (bonusMode === 'decay_from_release') {
      if (initial <= 0) {
        setError('首日遞減獎勵必須大於 0');
        return;
      }
      if (initial > maxBonus) {
        setError(
          `首日遞減獎勵不可超過該等級基本讚的 2 倍（上限 ${maxBonus.toLocaleString()} 讚）`,
        );
        return;
      }
    }

    const payload: CreateRecurringRuleInput = {
      personaId: effectivePersonaId,
      orderTypeId: effectiveOrderTypeId,
      title: title.trim(),
      description: description.trim(),
      difficulty,
      isTimed,
      autoAccept: isTimed ? autoAccept : false,
      bonusMode: !isTimed && bonusMode === 'early_per_day' ? 'none' : bonusMode,
      bonusPerDay: bonusMode === 'early_per_day' && isTimed ? perDay : 0,
      bonusInitial: bonusMode === 'decay_from_release' ? initial : 0,
      bonusDecayPerDay: bonusMode === 'decay_from_release' ? decay : 0,
      recurrenceType,
      recurrenceConfig: buildConfig(),
      overlapPolicy,
      endMode,
      endDate: endMode === 'until_date' ? endDate : null,
      maxOccurrences:
        endMode === 'max_occurrences'
          ? Math.max(1, Math.floor(Number(maxOccurrences) || 1))
          : null,
      anchorDate: anchorDate || todayDate,
      templateAttachments: attachments,
      isActive,
    };

    setSubmitting(true);
    try {
      if (isEditing && editingRule && onUpdate) {
        await onUpdate(editingRule.id, payload);
      } else {
        await onSubmit(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存週期排程失敗');
    } finally {
      setSubmitting(false);
    }
  }

  const decayZeroDays = computeDecayZeroDays(
    Math.max(0, Math.floor(Number(bonusInitialInput) || 0)),
    Math.max(0, Math.floor(Number(bonusDecayInput) || 0)),
  );

  return (
    <div
      id="recurring-rule-modal"
      className="modal-backdrop modal-backdrop-elevated"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recurring-rule-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-dialog modal-dialog-wide">
        <div className="modal-header">
          <div>
            <div className="page-eyebrow">RECURRING SCHEDULE // M4</div>
            <h2 id="recurring-rule-modal-title" className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Repeat size={19} style={{ color: 'var(--accent-cyan)' }} />
              <span>{isEditing ? '編輯週期排程規則' : '建立週期排程規則'}</span>
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="關閉週期設定"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        {isEditing && (
          <div className="banner cyan" style={{ marginBottom: 14 }}>
            修改規則只會影響<strong>未來新產生的訂單</strong>，不會改動已經開立的歷史訂單。
          </div>
        )}

        <form className="form-grid" onSubmit={handleSubmit}>
          {/* Persona + Type */}
          <div className="form-row-2">
            <div>
              <label className="field-label" htmlFor="rec-persona-select">
                委託分身
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <PersonaAvatar
                  name={selectedPersona?.name ?? '?'}
                  avatarUrl={selectedPersona?.avatarUrl ?? null}
                  size="md"
                />
                <select
                  id="rec-persona-select"
                  className="select-control"
                  style={{ flex: 1 }}
                  value={effectivePersonaId}
                  onChange={(e) => setPersonaId(e.target.value)}
                >
                  {personas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}（{unitMap.get(p.unitId) ?? '未分類'}
                      {p.title ? ` · ${p.title}` : ''}）
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <label className="field-label" htmlFor="rec-type-select" style={{ marginBottom: 0 }}>
                  訂單類型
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
              <select
                id="rec-type-select"
                className="select-control"
                style={{ width: '100%' }}
                value={effectiveOrderTypeId}
                onChange={(e) => setOrderTypeId(e.target.value)}
              >
                {orderTypes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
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

          {/* Title + Desc + Difficulty */}
          <div className="form-row-2">
            <div>
              <label className="field-label" htmlFor="rec-title-input">
                派單標題
              </label>
              <input
                id="rec-title-input"
                type="text"
                className="input-control"
                placeholder="例如：每月信用卡帳單繳費"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="rec-difficulty-select">
                難度等級與基本讚數
              </label>
              <select
                id="rec-difficulty-select"
                className="select-control"
                style={{ width: '100%' }}
                value={difficulty}
                onChange={(e) => {
                  const nextLevel = Number(e.target.value);
                  setDifficulty(nextLevel);
                  const nextDefaults = getDefaultDecayBonus(nextLevel);
                  setBonusInitialInput(String(nextDefaults.initial));
                  setBonusDecayInput(String(nextDefaults.decayPerDay));
                  const curPerDay = Math.floor(Number(bonusPerDayInput) || 0);
                  if (curPerDay > nextDefaults.maxBonus) {
                    setBonusPerDayInput(String(nextDefaults.maxBonus));
                  }
                }}
              >
                {DIFFICULTY_LEVELS.map((d) => (
                  <option key={d.level} value={d.level}>
                    Lv.{d.level}（👍 {d.likes} 讚）— {d.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="field-label" htmlFor="rec-desc-input">
              任務說明
            </label>
            <textarea
              id="rec-desc-input"
              className="textarea-control"
              rows={2}
              placeholder="每次自動產出訂單時帶入的詳細內容..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {/* Recurrence Pattern Box */}
          <div className="panel" style={{ padding: 14, backgroundColor: 'var(--bg-elevated)' }}>
            <div className="form-row-2" style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label" htmlFor="rec-type-mode">
                  重複週期類型
                </label>
                <select
                  id="rec-type-mode"
                  className="select-control"
                  style={{ width: '100%' }}
                  value={recurrenceType}
                  onChange={(e) =>
                    setRecurrenceType(e.target.value as RecurrenceType)
                  }
                >
                  {(Object.keys(RECURRENCE_TYPE_LABELS) as RecurrenceType[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {RECURRENCE_TYPE_LABELS[key]}
                      </option>
                    ),
                  )}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="rec-anchor-date">
                  起算基準日期（台灣時間）
                </label>
                <input
                  id="rec-anchor-date"
                  type="date"
                  className="input-control"
                  value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value)}
                />
              </div>
            </div>

            {recurrenceType === 'daily' && (
              <div style={{ maxWidth: 260 }}>
                <label className="field-label" htmlFor="rec-interval-days">
                  每隔 X 天重複（1 = 每天）
                </label>
                <input
                  id="rec-interval-days"
                  type="number"
                  min={1}
                  className="input-control"
                  value={intervalDays}
                  onChange={(e) => setIntervalDays(e.target.value)}
                />
              </div>
            )}

            {recurrenceType === 'weekly' && (
              <div className="form-grid" style={{ gap: 10 }}>
                <div style={{ maxWidth: 240 }}>
                  <label className="field-label" htmlFor="rec-interval-weeks">
                    每隔 X 週（1 = 每週）
                  </label>
                  <input
                    id="rec-interval-weeks"
                    type="number"
                    min={1}
                    className="input-control"
                    value={intervalWeeks}
                    onChange={(e) => setIntervalWeeks(e.target.value)}
                  />
                </div>
                <div>
                  <span className="field-label">重複星期（可複選）</span>
                  <div className="recurring-chip-grid">
                    {WEEKDAY_ORDER.map((wd) => (
                      <button
                        key={wd}
                        type="button"
                        className={`chip-toggle ${weekdays.includes(wd) ? 'active' : ''}`}
                        onClick={() => toggleWeekday(wd)}
                      >
                        週{WEEKDAY_LABELS[wd]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {recurrenceType === 'monthly_days' && (
              <div className="form-grid" style={{ gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
                  <div style={{ width: 180 }}>
                    <label className="field-label" htmlFor="rec-interval-months">
                      每隔 X 個月（1 = 每月）
                    </label>
                    <input
                      id="rec-interval-months"
                      type="number"
                      min={1}
                      className="input-control"
                      value={intervalMonths}
                      onChange={(e) => setIntervalMonths(e.target.value)}
                    />
                  </div>
                  <label className="inline-check" style={{ paddingBottom: 8 }}>
                    <input
                      id="rec-include-last-day"
                      type="checkbox"
                      checked={includeLastDay}
                      onChange={(e) => setIncludeLastDay(e.target.checked)}
                    />
                    <span>含每月最後一天（自動對齊 28/29/30/31 號）</span>
                  </label>
                </div>
                <div>
                  <span className="field-label">指定每月哪幾號（可複選，超過當月天數會自動對齊月底）</span>
                  <div className="recurring-monthday-grid">
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                      <button
                        key={day}
                        type="button"
                        className={`chip-toggle ${monthDays.includes(day) ? 'active' : ''}`}
                        onClick={() => toggleMonthDay(day)}
                      >
                        {day}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {recurrenceType === 'yearly_dates' && (
              <div className="form-grid" style={{ gap: 10 }}>
                <div style={{ width: 200 }}>
                  <label className="field-label" htmlFor="rec-interval-years">
                    每隔 X 年（1 = 每年）
                  </label>
                  <input
                    id="rec-interval-years"
                    type="number"
                    min={1}
                    className="input-control"
                    value={intervalYears}
                    onChange={(e) => setIntervalYears(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    style={{ width: 78 }}
                    className="input-control"
                    value={newYearMonth}
                    onChange={(e) => setNewYearMonth(e.target.value)}
                    aria-label="新增月份"
                  />
                  <span>月</span>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    style={{ width: 78 }}
                    className="input-control"
                    value={newYearDay}
                    onChange={(e) => setNewYearDay(e.target.value)}
                    aria-label="新增日期"
                  />
                  <span>日</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleAddYearDate}
                  >
                    <Plus size={14} />
                    加入年度日期
                  </button>
                </div>
                <div className="recurring-chip-grid">
                  {yearDates.map((yd) => (
                    <span key={`${yd.month}-${yd.day}`} className="chip-tag">
                      {yd.month} 月 {yd.day} 日
                      {yearDates.length > 1 && (
                        <button
                          type="button"
                          className="chip-remove"
                          onClick={() =>
                            setYearDates((prev) =>
                              prev.filter(
                                (p) => !(p.month === yd.month && p.day === yd.day),
                              ),
                            )
                          }
                        >
                          <X size={12} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {recurrenceType === 'specific_dates' && (
              <div className="form-grid" style={{ gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <input
                    id="rec-specific-date-input"
                    type="date"
                    className="input-control"
                    style={{ width: 200 }}
                    value={newSpecificDate}
                    onChange={(e) => setNewSpecificDate(e.target.value)}
                  />
                  <button
                    type="button"
                    id="btn-add-specific-date"
                    className="btn btn-ghost btn-sm"
                    onClick={handleAddSpecificDate}
                  >
                    <Plus size={14} />
                    加入指定日期
                  </button>
                </div>
                <div className="recurring-chip-grid">
                  {specificDates.map((d) => (
                    <span key={d} className="chip-tag mono">
                      {d}
                      {specificDates.length > 1 && (
                        <button
                          type="button"
                          className="chip-remove"
                          onClick={() =>
                            setSpecificDates((prev) => prev.filter((x) => x !== d))
                          }
                        >
                          <X size={12} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {recurrenceType === 'after_completion_days' && (
              <div style={{ maxWidth: 280 }}>
                <label className="field-label" htmlFor="rec-after-completion-days">
                  完成並交付結案後，間隔 X 天自動重開下一單
                </label>
                <input
                  id="rec-after-completion-days"
                  type="number"
                  min={1}
                  className="input-control"
                  value={afterCompletionDays}
                  onChange={(e) => setAfterCompletionDays(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Timed + Deadline Mode + Overlap Policy */}
          <div className="panel" style={{ padding: 14, backgroundColor: 'var(--bg-elevated)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'center', marginBottom: 12 }}>
              <label className="inline-check">
                <input
                  id="rec-is-timed-checkbox"
                  type="checkbox"
                  checked={isTimed}
                  onChange={(e) => {
                    const nextTimed = e.target.checked;
                    setIsTimed(nextTimed);
                    if (!nextTimed) {
                      setAutoAccept(false);
                      if (bonusMode === 'early_per_day') setBonusMode('none');
                    }
                  }}
                />
                <span>每次派單皆設定完成時限</span>
              </label>

              {isTimed && (
                <label className="inline-check">
                  <input
                    id="rec-auto-accept-checkbox"
                    type="checkbox"
                    checked={autoAccept}
                    onChange={(e) => setAutoAccept(e.target.checked)}
                  />
                  <span>派單時自動強制承接（跳入已承接紅點提醒）</span>
                </label>
              )}
            </div>

            {isTimed && (
              <div className="form-row-3" style={{ marginBottom: 12 }}>
                <div>
                  <label className="field-label" htmlFor="rec-deadline-mode">
                    截止時間計算方式
                  </label>
                  <select
                    id="rec-deadline-mode"
                    className="select-control"
                    style={{ width: '100%' }}
                    value={deadlineMode}
                    onChange={(e) =>
                      setDeadlineMode(e.target.value as RecurringDeadlineMode)
                    }
                  >
                    <option value="relative_days">釋出後 +N 天截止</option>
                    <option value="monthly_fixed_day">同月／跨月固定幾號截止（如 21號→次月8號）</option>
                  </select>
                </div>

                {deadlineMode === 'relative_days' ? (
                  <div>
                    <label className="field-label" htmlFor="rec-deadline-offset">
                      幾天後截止（0 = 釋出當日）
                    </label>
                    <input
                      id="rec-deadline-offset"
                      type="number"
                      min={0}
                      className="input-control"
                      value={deadlineOffsetDays}
                      onChange={(e) => setDeadlineOffsetDays(e.target.value)}
                    />
                  </div>
                ) : (
                  <div className="form-row-2">
                    <div>
                      <label className="field-label" htmlFor="rec-deadline-month-offset">
                        隔幾個月（0=同月, 1=次月）
                      </label>
                      <input
                        id="rec-deadline-month-offset"
                        type="number"
                        min={0}
                        className="input-control"
                        value={deadlineMonthOffset}
                        onChange={(e) => setDeadlineMonthOffset(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="rec-deadline-dom">
                        固定幾號截止（1-31）
                      </label>
                      <input
                        id="rec-deadline-dom"
                        type="number"
                        min={1}
                        max={31}
                        className="input-control"
                        value={deadlineDayOfMonth}
                        onChange={(e) => setDeadlineDayOfMonth(e.target.value)}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="field-label" htmlFor="rec-deadline-time">
                    截止時刻（台灣時間）
                  </label>
                  <input
                    id="rec-deadline-time"
                    type="time"
                    className="input-control"
                    value={deadlineTime}
                    onChange={(e) => setDeadlineTime(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="form-row-2">
              <div>
                <label className="field-label" htmlFor="rec-overlap-policy">
                  重疊開單策略（前一期尚未結案時）
                </label>
                <select
                  id="rec-overlap-policy"
                  className="select-control"
                  style={{ width: '100%' }}
                  value={overlapPolicy}
                  onChange={(e) => setOverlapPolicy(e.target.value as OverlapPolicy)}
                >
                  <option value="stack">疊加開單（累計補開每期訂單）</option>
                  <option value="skip_if_open">仍有未完成訂單時略過當期</option>
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="rec-end-mode">
                  排程停止條件
                </label>
                <select
                  id="rec-end-mode"
                  className="select-control"
                  style={{ width: '100%' }}
                  value={endMode}
                  onChange={(e) => setEndMode(e.target.value as RecurrenceEndMode)}
                >
                  <option value="never">持續重複直到手動暫停／刪除</option>
                  <option value="until_date">重複至指定結束日期</option>
                  <option value="max_occurrences">累計重複滿 N 次後自動停用</option>
                </select>
              </div>
            </div>

            {endMode === 'until_date' && (
              <div style={{ maxWidth: 240, marginTop: 10 }}>
                <label className="field-label" htmlFor="rec-end-date">
                  停止重複日期
                </label>
                <input
                  id="rec-end-date"
                  type="date"
                  className="input-control"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            )}

            {endMode === 'max_occurrences' && (
              <div style={{ maxWidth: 240, marginTop: 10 }}>
                <label className="field-label" htmlFor="rec-max-occurrences">
                  最多重複總次數
                </label>
                <input
                  id="rec-max-occurrences"
                  type="number"
                  min={1}
                  className="input-control"
                  value={maxOccurrences}
                  onChange={(e) => setMaxOccurrences(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* Bonus Rule + Decay Zero */}
          <div className="panel" style={{ padding: 14, backgroundColor: 'var(--bg-elevated)' }}>
            <label className="field-label" htmlFor="rec-bonus-mode">
              額外讚規則（選填）
            </label>
            <select
              id="rec-bonus-mode"
              className="select-control"
              style={{ width: '100%', marginBottom: 10 }}
              value={bonusMode}
              onChange={(e) => {
                const m = e.target.value as BonusMode;
                const nextMode = m === 'early_per_day' && !isTimed ? 'none' : m;
                setBonusMode(nextMode);
                if (nextMode === 'decay_from_release' && bonusMode !== 'decay_from_release') {
                  const defaults = getDefaultDecayBonus(difficulty);
                  setBonusInitialInput(String(defaults.initial));
                  setBonusDecayInput(String(defaults.decayPerDay));
                }
              }}
            >
              <option value="none">{BONUS_MODE_LABELS.none}</option>
              <option value="early_per_day" disabled={!isTimed}>
                {BONUS_MODE_LABELS.early_per_day}
              </option>
              <option value="decay_from_release">
                {BONUS_MODE_LABELS.decay_from_release}
              </option>
            </select>

            {bonusMode === 'early_per_day' && isTimed && (
              <div style={{ maxWidth: 260 }}>
                <label className="field-label" htmlFor="rec-bonus-per-day">
                  每提早 1 天加碼讚數（N，上限 {getDefaultDecayBonus(difficulty).maxBonus.toLocaleString()}）
                </label>
                <input
                  id="rec-bonus-per-day"
                  type="number"
                  min={1}
                  max={getDefaultDecayBonus(difficulty).maxBonus}
                  className="input-control"
                  value={bonusPerDayInput}
                  onChange={(e) => setBonusPerDayInput(e.target.value)}
                />
              </div>
            )}

            {bonusMode === 'decay_from_release' && (
              <div>
                <div className="form-row-2">
                  <div>
                    <label className="field-label" htmlFor="rec-bonus-initial">
                      釋出首日獎勵（N，上限 {getDefaultDecayBonus(difficulty).maxBonus.toLocaleString()}）
                    </label>
                    <input
                      id="rec-bonus-initial"
                      type="number"
                      min={1}
                      max={getDefaultDecayBonus(difficulty).maxBonus}
                      className="input-control"
                      value={bonusInitialInput}
                      onChange={(e) => setBonusInitialInput(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="rec-bonus-decay">
                      每日遞減讚數（k）
                    </label>
                    <input
                      id="rec-bonus-decay"
                      type="number"
                      min={0}
                      className="input-control"
                      value={bonusDecayInput}
                      onChange={(e) => setBonusDecayInput(e.target.value)}
                    />
                  </div>
                </div>
                <div className="mono" style={{ fontSize: 12, color: 'var(--accent-emerald)', marginTop: 8 }}>
                  {decayZeroDays !== null
                    ? `預計釋出第 ${decayZeroDays + 1} 天起歸 0（滿 ${decayZeroDays} 天，最低為 0，不扣基本讚）`
                    : '每日遞減 0 讚（不會歸 0）'}
                </div>
              </div>
            )}
          </div>

          {/* Template Attachments + Live Next 5 Occurrences Preview */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span className="field-label" style={{ marginBottom: 0 }}>
                範本附件照片（每次派單自動附帶，最多 6 張）
              </span>
              <label className="btn btn-ghost btn-sm" style={{ cursor: uploading ? 'wait' : 'pointer' }}>
                <Upload size={13} />
                {uploading ? '上傳中...' : '上傳範本圖片'}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  disabled={uploading}
                  onChange={handleFileUpload}
                />
              </label>
            </div>
            {attachments.length > 0 && (
              <div className="attachment-editor-grid">
                {attachments.map((att) => (
                  <div key={att.filePath} className="attachment-editor-item">
                    <HoverImageTrigger
                      src={att.publicUrl}
                      alt={att.fileName}
                      caption={att.fileName}
                      previewMaxSize={320}
                      enableLightboxOnClick
                    >
                      <img src={att.publicUrl} alt={att.fileName} className="attachment-thumb-img" />
                    </HoverImageTrigger>
                    <button
                      type="button"
                      className="attachment-remove-btn"
                      onClick={() => handleRemoveAtt(att)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="panel" style={{ padding: 12, backgroundColor: 'var(--bg-elevated)' }}>
            <div className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <CalendarDays size={14} style={{ color: 'var(--accent-cyan)' }} />
              <span>未來最近 5 次派單預覽</span>
            </div>
            {previewItems.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                {recurrenceType === 'after_completion_days'
                  ? '將於首單／上一單結案後起算。'
                  : '在目前停止條件內已無更多排程日期。'}
              </div>
            ) : (
              <ul className="recurring-preview-list mono" id="recurring-next-5-preview">
                {previewItems.map((item, idx) => (
                  <li key={`${item.releaseDate}-${idx}`}>
                    <span>第 {idx + 1} 期：{item.releaseDate} 釋出</span>
                    {item.deadlineIso && (
                      <span style={{ color: 'var(--accent-amber)' }}>
                        → 截止 {formatTaiwanDateTime(item.deadlineIso)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="inline-check">
            <input
              id="rec-is-active-checkbox"
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span>立即啟用此週期排程（若取消勾選將暫置於「已暫停」分頁並顯示紅點提醒）</span>
          </label>

          {error && <div className="banner error">{error}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              取消
            </button>
            <button
              type="submit"
              id="submit-recurring-rule-btn"
              className="btn btn-primary"
              disabled={submitting || uploading}
            >
              {submitting
                ? '儲存中...'
                : isEditing
                  ? '儲存規則變更'
                  : '建立週期排程規則'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
