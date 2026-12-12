import { useState } from 'react';
import { Check, Edit2, Plus, Trash2, X } from 'lucide-react';
import type { OrderType } from '../types/domain';
import { ORDER_TYPE_COLOR_PRESETS } from '../lib/constants';

interface OrderTypeManagerProps {
  orderTypes: OrderType[];
  compact?: boolean;
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
  onUpdateOrderType: (
    id: string,
    input: { name: string; color: string },
  ) => Promise<void>;
  onDeleteOrderType: (id: string) => Promise<void>;
  onCreated?: (created: OrderType) => void;
}

export function OrderTypeManager({
  orderTypes,
  compact = false,
  onCreateOrderType,
  onUpdateOrderType,
  onDeleteOrderType,
  onCreated,
}: OrderTypeManagerProps) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(ORDER_TYPE_COLOR_PRESETS[0]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(ORDER_TYPE_COLOR_PRESETS[0]);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleAddType() {
    setError(null);
    if (!newName.trim()) return;
    setBusy(true);
    try {
      const created = await onCreateOrderType({ name: newName, color: newColor });
      setNewName('');
      onCreated?.(created);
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

  return (
    <div className="stack-lg" style={{ gap: compact ? 12 : 16 }}>
      {error && <div className="banner error">{error}</div>}

      <div
        className="form-grid"
        style={{ gap: compact ? 10 : 14 }}
      >
        <div className="form-row-2">
          <div>
            <label
              className="field-label"
              htmlFor={compact ? 'compact-new-type-name' : 'new-order-type-name'}
            >
              新增自訂類型名稱
            </label>
            <input
              id={compact ? 'compact-new-type-name' : 'new-order-type-name'}
              type="text"
              className="input-control"
              placeholder="例如：財務類訂單、健身類訂單"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleAddType();
                }
              }}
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
                  style={{
                    backgroundColor: color,
                    width: compact ? 22 : 28,
                    height: compact ? 22 : 28,
                  }}
                  onClick={() => setNewColor(color)}
                />
              ))}
            </div>
          </div>
        </div>

        <div>
          <button
            type="button"
            id={compact ? 'compact-add-type-btn' : 'add-order-type-btn'}
            className="btn btn-primary btn-sm"
            disabled={busy || !newName.trim()}
            onClick={() => void handleAddType()}
          >
            <Plus size={15} />
            新增訂單類型
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {orderTypes.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            尚未建立任何訂單類型，請於上方新增。
          </div>
        ) : (
          orderTypes.map((type) => (
            <div
              key={type.id}
              data-order-type-id={type.id}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: compact ? '8px 10px' : '10px 12px',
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
                    gap: 8,
                    flex: 1,
                  }}
                >
                  <input
                    type="text"
                    className="input-control"
                    style={{ maxWidth: 200 }}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                  />
                  <div className="color-swatch-row">
                    {ORDER_TYPE_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`編輯顏色 ${color}`}
                        className={`color-swatch ${editColor === color ? 'active' : ''}`}
                        style={{ backgroundColor: color, width: 22, height: 22 }}
                        onClick={() => setEditColor(color)}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={busy || !editName.trim()}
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
                        setError(null);
                      }}
                    >
                      <Edit2 size={13} />
                      修改
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={busy}
                      onClick={() => handleDelete(type.id)}
                    >
                      <Trash2 size={13} />
                      刪除
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
