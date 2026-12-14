import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  Edit2,
  Plus,
  ThumbsUp,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActiveBoardStatus,
  LikesLedgerEntry,
  Order,
  OrderSeries,
  OrderType,
  Persona,
  Unit,
} from '../types/domain';
import { BOARD_STATUS_ORDER, STATUS_META } from '../lib/constants';
import { computePersonaStats } from '../lib/orderEngine';
import { formatTaiwanDateTime } from '../lib/taiwanTime';
import { PersonaAvatar } from './PersonaAvatar';

interface PersonasViewProps {
  units: Unit[];
  personas: Persona[];
  orders: Order[];
  orderTypes: OrderType[];
  series?: OrderSeries[];
  ledger: LikesLedgerEntry[];
  onCreateUnit: (name: string, logoUrl?: string | null) => Promise<void>;
  onRenameUnit: (id: string, name: string, logoUrl?: string | null) => Promise<void>;
  onDeleteUnit: (id: string) => Promise<void>;
  onCreatePersona: (input: {
    unitId: string;
    name: string;
    title: string;
    description: string;
    avatarUrl?: string | null;
  }) => Promise<Persona>;
  onUpdatePersona: (
    id: string,
    input: {
      unitId: string;
      name: string;
      title: string;
      description: string;
      avatarUrl?: string | null;
    },
  ) => Promise<void>;
  onDeletePersona: (id: string) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<string>;
  onQuickUpdateAvatar: (personaId: string, file: File | null) => Promise<void>;
  onOpenOrderForPersona: (personaId: string) => void;
  onOpenSeriesDetail?: (seriesId: string) => void;
}

export function PersonasView({
  units,
  personas,
  orders,
  orderTypes,
  series = [],
  ledger,
  onCreateUnit,
  onRenameUnit,
  onDeleteUnit,
  onCreatePersona,
  onUpdatePersona,
  onDeletePersona,
  onUploadAvatar,
  onQuickUpdateAvatar,
  onOpenOrderForPersona,
  onOpenSeriesDetail,
}: PersonasViewProps) {
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitLogoUrl, setNewUnitLogoUrl] = useState<string | null>(null);
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editingUnitName, setEditingUnitName] = useState('');
  const [editingUnitLogoUrl, setEditingUnitLogoUrl] = useState<string | null>(null);
  const [uploadingUnitLogo, setUploadingUnitLogo] = useState(false);

  const [selectedPersonaId, setSelectedPersonaId] = useState<string>(
    personas[0]?.id ?? '',
  );
  const [detailStatusFilter, setDetailStatusFilter] = useState<
    'all' | ActiveBoardStatus
  >('all');

  const [editingPersonaId, setEditingPersonaId] = useState<string | null>(null);
  const [personaName, setPersonaName] = useState('');
  const [personaTitle, setPersonaTitle] = useState('');
  const [personaUnitId, setPersonaUnitId] = useState(units[0]?.id ?? '');
  const [personaDesc, setPersonaDesc] = useState('');
  const [personaAvatarUrl, setPersonaAvatarUrl] = useState<string | null>(null);

  const [uploadingFormAvatar, setUploadingFormAvatar] = useState(false);
  const [uploadingDetailAvatar, setUploadingDetailAvatar] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const formFileInputRef = useRef<HTMLInputElement | null>(null);
  const detailFileInputRef = useRef<HTMLInputElement | null>(null);
  const newUnitLogoInputRef = useRef<HTMLInputElement | null>(null);
  const editUnitLogoInputRef = useRef<HTMLInputElement | null>(null);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const typeById = useMemo(
    () => new Map(orderTypes.map((t) => [t.id, t])),
    [orderTypes],
  );
  const statsMap = useMemo(
    () => computePersonaStats(personas, orders, ledger),
    [personas, orders, ledger],
  );

  const effectiveSelectedId =
    personas.some((p) => p.id === selectedPersonaId)
      ? selectedPersonaId
      : (personas[0]?.id ?? '');

  const selectedPersona = personas.find((p) => p.id === effectiveSelectedId) ?? null;
  const selectedStats = selectedPersona ? statsMap[selectedPersona.id] : null;

  const selectedPersonaOrders = useMemo(() => {
    if (!selectedPersona) return [];
    return orders.filter((order) => {
      if (order.personaId !== selectedPersona.id) return false;
      if (detailStatusFilter !== 'all' && order.status !== detailStatusFilter) {
        return false;
      }
      return true;
    });
  }, [orders, selectedPersona, detailStatusFilter]);

  async function handleUploadUnitLogo(
    e: ChangeEvent<HTMLInputElement>,
    target: 'new' | 'edit',
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedbackError(null);
    setUploadingUnitLogo(true);
    try {
      const url = await onUploadAvatar(file);
      if (target === 'new') {
        setNewUnitLogoUrl(url);
      } else {
        setEditingUnitLogoUrl(url);
      }
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '上傳單位圖案失敗');
    } finally {
      setUploadingUnitLogo(false);
    }
  }

  async function handleAddUnit(e: FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    if (!newUnitName.trim()) return;
    setBusy(true);
    try {
      await onCreateUnit(newUnitName, newUnitLogoUrl);
      setNewUnitName('');
      setNewUnitLogoUrl(null);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '新增單位失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveUnitRename(id: string) {
    setFeedbackError(null);
    setBusy(true);
    try {
      await onRenameUnit(id, editingUnitName, editingUnitLogoUrl);
      setEditingUnitId(null);
      setEditingUnitLogoUrl(null);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '更新單位失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveUnit(id: string) {
    setFeedbackError(null);
    setBusy(true);
    try {
      await onDeleteUnit(id);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '刪除單位失敗');
    } finally {
      setBusy(false);
    }
  }

  function startEditPersona(persona: Persona) {
    setEditingPersonaId(persona.id);
    setPersonaName(persona.name);
    setPersonaTitle(persona.title ?? '');
    setPersonaUnitId(persona.unitId);
    setPersonaDesc(persona.description);
    setPersonaAvatarUrl(persona.avatarUrl);
    setFeedbackError(null);
  }

  function resetPersonaForm() {
    setEditingPersonaId(null);
    setPersonaName('');
    setPersonaTitle('');
    setPersonaUnitId(units[0]?.id ?? '');
    setPersonaDesc('');
    setPersonaAvatarUrl(null);
  }

  async function handleFormAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedbackError(null);
    setUploadingFormAvatar(true);
    try {
      const url = await onUploadAvatar(file);
      setPersonaAvatarUrl(url);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '分身照片上傳失敗');
    } finally {
      setUploadingFormAvatar(false);
      e.target.value = '';
    }
  }

  async function handleDetailAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedPersona) return;
    setFeedbackError(null);
    setUploadingDetailAvatar(true);
    try {
      await onQuickUpdateAvatar(selectedPersona.id, file);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '更新分身頭像失敗');
    } finally {
      setUploadingDetailAvatar(false);
      e.target.value = '';
    }
  }

  async function handleQuickRemoveDetailAvatar() {
    if (!selectedPersona) return;
    setFeedbackError(null);
    setUploadingDetailAvatar(true);
    try {
      await onQuickUpdateAvatar(selectedPersona.id, null);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '移除分身頭像失敗');
    } finally {
      setUploadingDetailAvatar(false);
    }
  }

  async function handleSubmitPersona(e: FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    const chosenUnitId = personaUnitId || units[0]?.id || '';
    if (!chosenUnitId) {
      setFeedbackError('請先至少建立一個所屬單位');
      return;
    }
    setBusy(true);
    try {
      if (editingPersonaId) {
        await onUpdatePersona(editingPersonaId, {
          unitId: chosenUnitId,
          name: personaName,
          title: personaTitle,
          description: personaDesc,
          avatarUrl: personaAvatarUrl,
        });
        resetPersonaForm();
      } else {
        const created = await onCreatePersona({
          unitId: chosenUnitId,
          name: personaName,
          title: personaTitle,
          description: personaDesc,
          avatarUrl: personaAvatarUrl,
        });
        setSelectedPersonaId(created.id);
        resetPersonaForm();
      }
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '儲存分身失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleRemovePersona(id: string) {
    setFeedbackError(null);
    setBusy(true);
    try {
      await onDeletePersona(id);
      if (editingPersonaId === id) {
        resetPersonaForm();
      }
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '刪除分身失敗');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack-lg" aria-labelledby="personas-heading">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="page-eyebrow">CLIENTS & ORGANIZATIONS</div>
          <h1 id="personas-heading" className="page-title">
            分身與所屬單位總覽
          </h1>
          <p className="page-subtitle">
            管理委託人分身、上傳角色頭像與團隊單位，追蹤各分身發出的訂單狀態與累計送出讚數。
          </p>
        </div>
      </div>

      {feedbackError && <div className="banner error">{feedbackError}</div>}

      {/* Units Management Panel */}
      <div className="panel">
        <h2 className="panel-title">所屬單位管理（團隊 / 組織分類）</h2>
        <form
          onSubmit={handleAddUnit}
          style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}
        >
          <input
            ref={newUnitLogoInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadUnitLogo(e, 'new')}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy || uploadingUnitLogo}
            title="上傳單位 LOGO 圖案（選填）"
            onClick={() => newUnitLogoInputRef.current?.click()}
          >
            {newUnitLogoUrl ? (
              <img
                src={newUnitLogoUrl}
                alt="新單位 LOGO"
                className="unit-logo-icon"
              />
            ) : (
              <Camera size={14} />
            )}
            <span>{uploadingUnitLogo ? '上傳中...' : newUnitLogoUrl ? '更換 LOGO' : '單位 LOGO'}</span>
          </button>
          {newUnitLogoUrl && (
            <button
              type="button"
              className="icon-btn"
              title="移除預覽 LOGO"
              onClick={() => setNewUnitLogoUrl(null)}
            >
              <X size={14} />
            </button>
          )}
          <input
            id="new-unit-input"
            type="text"
            className="input-control"
            style={{ maxWidth: 300 }}
            placeholder="輸入新單位，例如：CBG 行銷團隊"
            value={newUnitName}
            onChange={(e) => setNewUnitName(e.target.value)}
          />
          <button
            type="submit"
            id="add-unit-btn"
            className="btn btn-primary btn-sm"
            disabled={busy || uploadingUnitLogo || !newUnitName.trim()}
          >
            <Plus size={15} />
            新增單位
          </button>
        </form>

        <input
          ref={editUnitLogoInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => void handleUploadUnitLogo(e, 'edit')}
        />

        <div className="unit-chip-list">
          {units.map((unit) => (
            <div key={unit.id} className="unit-chip">
              {editingUnitId === unit.id ? (
                <>
                  <button
                    type="button"
                    className="icon-btn"
                    title="上傳或更換單位 LOGO"
                    disabled={busy || uploadingUnitLogo}
                    onClick={() => editUnitLogoInputRef.current?.click()}
                  >
                    {editingUnitLogoUrl ? (
                      <img
                        src={editingUnitLogoUrl}
                        alt="單位 LOGO"
                        className="unit-logo-icon"
                      />
                    ) : (
                      <Camera size={13} />
                    )}
                  </button>
                  {editingUnitLogoUrl && (
                    <button
                      type="button"
                      className="icon-btn"
                      title="移除單位 LOGO"
                      onClick={() => setEditingUnitLogoUrl(null)}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                  <input
                    type="text"
                    className="input-control"
                    style={{ width: 150, padding: '3px 7px' }}
                    value={editingUnitName}
                    onChange={(e) => setEditingUnitName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title="確認修改"
                    onClick={() => handleSaveUnitRename(unit.id)}
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="取消"
                    onClick={() => {
                      setEditingUnitId(null);
                      setEditingUnitLogoUrl(null);
                    }}
                  >
                    <X size={14} />
                  </button>
                </>
              ) : (
                <>
                  {unit.logoUrl && (
                    <img
                      src={unit.logoUrl}
                      alt={`${unit.name} LOGO`}
                      className="unit-logo-icon"
                    />
                  )}
                  <span>{unit.name}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    title="編輯單位名稱與 LOGO"
                    onClick={() => {
                      setEditingUnitId(unit.id);
                      setEditingUnitName(unit.name);
                      setEditingUnitLogoUrl(unit.logoUrl ?? null);
                    }}
                  >
                    <Edit2 size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="刪除單位"
                    onClick={() => handleRemoveUnit(unit.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Main Split: Personas List & Form vs Selected Persona Detail */}
      <div className="split-grid">
        <div className="stack-lg">
          {/* Create / Edit Persona Form */}
          <div className="panel">
            <h2 className="panel-title">
              {editingPersonaId ? '編輯分身角色' : '建立新分身委託人'}
            </h2>
            <form className="form-grid" onSubmit={handleSubmitPersona}>
              <div className="avatar-upload-row">
                <PersonaAvatar
                  name={personaName || '分'}
                  avatarUrl={personaAvatarUrl}
                  size="xl"
                />
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div className="field-label" style={{ marginBottom: 6 }}>
                    分身角色照片（選填，自動壓縮裁切）
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <input
                      ref={formFileInputRef}
                      id="persona-form-avatar-input"
                      type="file"
                      accept="image/*"
                      style={{ display: 'none' }}
                      onChange={handleFormAvatarChange}
                    />
                    <button
                      type="button"
                      id="btn-form-upload-avatar"
                      className="btn btn-sm"
                      disabled={uploadingFormAvatar || busy}
                      onClick={() => formFileInputRef.current?.click()}
                    >
                      <Upload size={14} />
                      {uploadingFormAvatar
                        ? '上傳處理中...'
                        : personaAvatarUrl
                          ? '更換照片'
                          : '上傳照片'}
                    </button>
                    {personaAvatarUrl && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={uploadingFormAvatar || busy}
                        onClick={() => setPersonaAvatarUrl(null)}
                      >
                        移除照片
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-row-2">
                <div>
                  <label className="field-label" htmlFor="persona-name-input">
                    分身名稱
                  </label>
                  <input
                    id="persona-name-input"
                    type="text"
                    className="input-control"
                    placeholder="例如：蝦皮賣家分身"
                    value={personaName}
                    onChange={(e) => setPersonaName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="persona-unit-select">
                    所屬單位（必選）
                  </label>
                  <select
                    id="persona-unit-select"
                    className="select-control"
                    style={{ width: '100%' }}
                    value={personaUnitId || units[0]?.id || ''}
                    onChange={(e) => setPersonaUnitId(e.target.value)}
                  >
                    {units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="field-label" htmlFor="persona-title-input">
                  職位／頭銜（選填）
                </label>
                <input
                  id="persona-title-input"
                  type="text"
                  className="input-control"
                  placeholder="例：店長、專案經理、媽媽、家庭總管"
                  maxLength={40}
                  value={personaTitle}
                  onChange={(e) => setPersonaTitle(e.target.value)}
                />
              </div>

              <div>
                <label className="field-label" htmlFor="persona-desc-input">
                  角色定位說明（選填）
                </label>
                <input
                  id="persona-desc-input"
                  type="text"
                  className="input-control"
                  placeholder="例如：專責蝦皮賣場開設與商品上架委託"
                  value={personaDesc}
                  onChange={(e) => setPersonaDesc(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="submit"
                  id="submit-persona-btn"
                  className="btn btn-primary btn-sm"
                  disabled={busy || uploadingFormAvatar || !personaName.trim()}
                >
                  <Plus size={15} />
                  {editingPersonaId ? '儲存變更' : '建立分身'}
                </button>
                {editingPersonaId && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={resetPersonaForm}
                  >
                    取消編輯
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Persona Cards */}
          <div className="panel">
            <h2 className="panel-title">分身清單（點選查看詳情）</h2>
            {personas.length === 0 ? (
              <div className="empty-state">尚未建立任何分身。</div>
            ) : (
              <div className="persona-grid">
                {personas.map((persona) => {
                  const unit = unitById.get(persona.unitId);
                  const stat = statsMap[persona.id];
                  const isSelected = persona.id === effectiveSelectedId;
                  return (
                    <div
                      key={persona.id}
                      role="button"
                      tabIndex={0}
                      className={`persona-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedPersonaId(persona.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedPersonaId(persona.id);
                        }
                      }}
                    >
                      <div className="persona-card-head">
                        <PersonaAvatar
                          name={persona.name}
                          avatarUrl={persona.avatarUrl}
                          size="lg"
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="persona-name">{persona.name}</div>
                          <div className="persona-unit">
                            {unit?.name ?? '未分類單位'}
                            {persona.title?.trim() ? ` · ${persona.title.trim()}` : ''}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 2 }}>
                          <button
                            type="button"
                            className="icon-btn"
                            title="編輯分身"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditPersona(persona);
                            }}
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="刪除分身"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemovePersona(persona.id);
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div
                        className="mono"
                        style={{
                          fontSize: 13,
                          color: 'var(--accent-amber)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <ThumbsUp size={13} />
                        累計送出 {stat?.totalLikesGiven.toLocaleString() ?? 0} 讚
                      </div>

                      <div className="persona-mini-stats">
                        {(stat?.counts.scheduled ?? 0) > 0 && (
                          <>
                            <span>待釋出 {stat?.counts.scheduled}</span>
                            <span>·</span>
                          </>
                        )}
                        <span>待接 {stat?.counts.available ?? 0}</span>
                        <span>·</span>
                        <span>進行 {stat?.counts.accepted ?? 0}</span>
                        <span>·</span>
                        <span>結案 {stat?.counts.completed ?? 0}</span>
                        <span>·</span>
                        <span>失/過 {(stat?.counts.failed ?? 0) + (stat?.counts.expired ?? 0)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Selected Persona Detail Panel */}
        <div className="panel" id="persona-detail-panel">
          {!selectedPersona || !selectedStats ? (
            <div className="empty-state">請先建立或選擇一位分身查看訂單進度。</div>
          ) : (
            <div className="stack-lg" style={{ gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  borderBottom: '1px solid var(--border-subtle)',
                  paddingBottom: 14,
                }}
              >
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <PersonaAvatar
                    name={selectedPersona.name}
                    avatarUrl={selectedPersona.avatarUrl}
                    size="xl"
                    enableLightbox
                  />
                  <div>
                    <h2 className="panel-title" style={{ marginBottom: 2 }}>
                      {selectedPersona.name}
                    </h2>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      所屬單位：{unitById.get(selectedPersona.unitId)?.name ?? '未分類'}
                      {selectedPersona.title?.trim()
                        ? ` · ${selectedPersona.title.trim()}`
                        : ''}
                    </div>
                    {selectedPersona.description && (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                        {selectedPersona.description}
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      <input
                        ref={detailFileInputRef}
                        id="persona-detail-avatar-input"
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleDetailAvatarChange}
                      />
                      <button
                        type="button"
                        id="btn-detail-upload-avatar"
                        className="btn btn-sm"
                        disabled={uploadingDetailAvatar}
                        onClick={() => detailFileInputRef.current?.click()}
                      >
                        <Camera size={14} />
                        {uploadingDetailAvatar
                          ? '上傳中...'
                          : selectedPersona.avatarUrl
                            ? '更換照片'
                            : '上傳頭像'}
                      </button>
                      {selectedPersona.avatarUrl && (
                        <button
                          type="button"
                          id="btn-detail-remove-avatar"
                          className="btn btn-ghost btn-sm"
                          disabled={uploadingDetailAvatar}
                          onClick={handleQuickRemoveDetailAvatar}
                        >
                          移除頭像
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  id="btn-create-order-for-persona"
                  className="btn btn-primary btn-sm"
                  onClick={() => onOpenOrderForPersona(selectedPersona.id)}
                >
                  <Plus size={14} />
                  以此分身開單
                </button>
              </div>

              {/* Persona Likes & Status Counters */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                  gap: 10,
                }}
              >
                <div className="metric-box" style={{ padding: '10px 12px' }}>
                  <div className="metric-box-label">累計送出讚數</div>
                  <div className="metric-box-value amber" style={{ fontSize: 22 }}>
                    {selectedStats.totalLikesGiven.toLocaleString()}
                  </div>
                </div>
                <div className="metric-box" style={{ padding: '10px 12px' }}>
                  <div className="metric-box-label">
                    {selectedStats.counts.scheduled > 0
                      ? '未釋出 / 待接 / 進行'
                      : '待承接 / 進行'}
                  </div>
                  <div className="metric-box-value cyan" style={{ fontSize: 22 }}>
                    {selectedStats.counts.scheduled > 0
                      ? `${selectedStats.counts.scheduled} / `
                      : ''}
                    {selectedStats.counts.available} / {selectedStats.counts.accepted}
                  </div>
                </div>
                <div className="metric-box" style={{ padding: '10px 12px' }}>
                  <div className="metric-box-label">已結案 / 失敗過期</div>
                  <div className="metric-box-value emerald" style={{ fontSize: 22 }}>
                    {selectedStats.counts.completed} /{' '}
                    {selectedStats.counts.failed + selectedStats.counts.expired}
                  </div>
                </div>
              </div>

              {/* Filter by Status inside Persona View */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${detailStatusFilter === 'all' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => setDetailStatusFilter('all')}
                >
                  全部 ({selectedStats.totalOrders})
                </button>
                {BOARD_STATUS_ORDER.map((statusKey) => (
                  <button
                    key={statusKey}
                    type="button"
                    className={`btn btn-sm ${detailStatusFilter === statusKey ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => setDetailStatusFilter(statusKey)}
                  >
                    {STATUS_META[statusKey].label} ({selectedStats.counts[statusKey]})
                  </button>
                ))}
              </div>

              {/* Persona Orders List */}
              {selectedPersonaOrders.length === 0 ? (
                <div className="empty-state" style={{ padding: 24 }}>
                  此狀態分類下尚無該分身的委託訂單。
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {selectedPersonaOrders.map((order) => {
                    const type = typeById.get(order.orderTypeId);
                    const matchedSeries = order.seriesId
                      ? series.find((s) => s.id === order.seriesId)
                      : undefined;
                    const statusLabel =
                      order.status === 'scheduled'
                        ? '未釋出'
                        : STATUS_META[order.status].label;
                    return (
                      <div
                        key={order.id}
                        style={{
                          padding: '11px 13px',
                          backgroundColor: 'var(--bg-elevated)',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            {order.orderCode} · {statusLabel}
                            {type ? ` · ${type.name}` : ''}
                          </span>
                          <span className="mono" style={{ fontSize: 12, color: 'var(--accent-amber)' }}>
                            Lv.{order.difficulty} (👍 {order.baseLikes})
                          </span>
                        </div>
                        {matchedSeries && (
                          <div>
                            <button
                              type="button"
                              className="series-pill"
                              onClick={() =>
                                onOpenSeriesDetail &&
                                order.seriesId &&
                                onOpenSeriesDetail(order.seriesId)
                              }
                            >
                              系列第 {order.seriesPosition} 單 · {matchedSeries.title}
                            </button>
                          </div>
                        )}
                        <div style={{ fontWeight: 600 }}>{order.title}</div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          開單：{formatTaiwanDateTime(order.createdAt)}
                          {order.endedAt
                            ? ` · 結算：${formatTaiwanDateTime(order.endedAt)}`
                            : order.deadlineAt
                              ? ` · 截止：${formatTaiwanDateTime(order.deadlineAt)}`
                              : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
