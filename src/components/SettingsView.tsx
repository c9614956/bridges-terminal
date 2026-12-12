import { useState, type FormEvent } from 'react';
import { Check, Cloud, Edit2, LogOut, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { DataMode, OrderType } from '../types/domain';
import { ORDER_TYPE_COLOR_PRESETS } from '../lib/constants';

interface SettingsViewProps {
  mode: DataMode;
  userEmail: string | null;
  orderTypes: OrderType[];
  onCreateOrderType: (input: { name: string; color: string }) => Promise<void>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onResetDemoData?: () => Promise<void>;
}

export function SettingsView({
  mode,
  userEmail,
  orderTypes,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
  onSignOut,
  onResetDemoData,
}: SettingsViewProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(ORDER_TYPE_COLOR_PRESETS[0]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(ORDER_TYPE_COLOR_PRESETS[0]);

  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAddType(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await onCreateOrderType({ name: newName, color: newColor });
      setNewName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '新增訂單類型失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(id: string) {
    setError(null);
    setBusy(true);
    try {
      await onUpdateOrderType(id, { name: editName, color: editColor });
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新訂單類型失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setError(null);
    setBusy(true);
    try {
      await onDeleteOrderType(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除訂單類型失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    if (!onResetDemoData) return;
    setBusy(true);
    try {
      await onResetDemoData();
      setConfirmReset(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack-lg" aria-labelledby="settings-heading">
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="page-eyebrow">SYSTEM CONFIGURATION</div>
          <h1 id="settings-heading" className="page-title">
            系統設定與雲端同步
          </h1>
          <p className="page-subtitle">
            自訂訂單分類標籤，並查看目前資料庫連線與同步狀態。
          </p>
        </div>
      </div>

      {error && <div className="banner error">{error}</div>}

      {/* Order Types Management */}
      <div className="panel">
        <h2 className="panel-title">自訂訂單類型管理</h2>
        <form className="form-grid" onSubmit={handleAddType} style={{ marginBottom: 18 }}>
          <div className="form-row-2">
            <div>
              <label className="field-label" htmlFor="new-order-type-name">
                類型名稱
              </label>
              <input
                id="new-order-type-name"
                type="text"
                className="input-control"
                placeholder="例如：財務類訂單、健身類訂單"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>

            <div>
              <span className="field-label">標籤色標</span>
              <div className="color-swatch-row">
                {ORDER_TYPE_COLOR_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`選擇顏色 ${color}`}
                    className={`color-swatch ${newColor === color ? 'active' : ''}`}
                    style={{ backgroundColor: color }}
                    onClick={() => setNewColor(color)}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <button
              type="submit"
              id="add-order-type-btn"
              className="btn btn-primary btn-sm"
              disabled={busy || !newName.trim()}
            >
              <Plus size={15} />
              新增訂單類型
            </button>
          </div>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {orderTypes.map((type) => (
            <div
              key={type.id}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 12px',
                backgroundColor: 'var(--bg-elevated)',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {editingId === type.id ? (
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 10,
                    flex: 1,
                  }}
                >
                  <input
                    type="text"
                    className="input-control"
                    style={{ maxWidth: 220 }}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                  <div className="color-swatch-row">
                    {ORDER_TYPE_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`color-swatch ${editColor === color ? 'active' : ''}`}
                        style={{ backgroundColor: color, width: 22, height: 22 }}
                        onClick={() => setEditColor(color)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => handleSaveEdit(type.id)}
                  >
                    <Check size={14} />
                    儲存
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditingId(null)}
                  >
                    <X size={14} />
                    取消
                  </button>
                </div>
              ) : (
                <>
                  <span className="type-pill">
                    <span
                      className="type-dot"
                      style={{ backgroundColor: type.color }}
                    />
                    {type.name}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setEditingId(type.id);
                        setEditName(type.name);
                        setEditColor(type.color);
                      }}
                    >
                      <Edit2 size={13} />
                      編輯
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDelete(type.id)}
                    >
                      <Trash2 size={13} />
                      刪除
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Cloud Sync Panel */}
      <div className="panel">
        <h2 className="panel-title">雲端同步與部署狀態</h2>
        {mode === 'supabase' ? (
          <div className="stack-lg" style={{ gap: 12 }}>
            <div className="banner success" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={16} />
              <span>
                已連線至 <strong>Supabase 雲端同步資料庫</strong>（登入帳號：{userEmail}）
              </span>
            </div>
            <div>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={onSignOut}
              >
                <LogOut size={15} />
                登出目前帳號
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-lg" style={{ gap: 12 }}>
            <div className="banner amber">
              目前尚未設定 <code>VITE_SUPABASE_URL</code> 與{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>，終端機正在以「本機瀏覽器預覽模式（localStorage）」運行，方便你立即體驗操作流程。
            </div>
            <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>
              準備好開啟電腦與手機跨裝置同步時，請依照專案中的{' '}
              <code>SUPABASE_SETUP.md</code>（5 分鐘免費開通步驟）建立 Supabase 專案並填入環境變數即可無痛切換雲端同步。
            </p>
            {onResetDemoData && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                {!confirmReset ? (
                  <button
                    type="button"
                    id="reset-demo-btn"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmReset(true)}
                  >
                    <RotateCcw size={14} />
                    重置本機示範資料
                  </button>
                ) : (
                  <>
                    <span style={{ fontSize: 13, color: 'var(--accent-amber)' }}>
                      確定要清空目前本機資料並還原初始示範嗎？
                    </span>
                    <button
                      type="button"
                      id="confirm-reset-demo-btn"
                      className="btn btn-danger btn-sm"
                      disabled={busy}
                      onClick={handleResetDemo}
                    >
                      確認重置
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmReset(false)}
                    >
                      取消
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
