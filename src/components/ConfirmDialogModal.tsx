import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

interface ConfirmDialogModalProps {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'success' | 'warning';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialogModal({
  title,
  description,
  confirmLabel = '確認執行',
  cancelLabel = '取消',
  tone = 'warning',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogModalProps) {
  const icon =
    tone === 'danger' ? (
      <AlertTriangle size={20} style={{ color: 'var(--accent-coral)' }} />
    ) : tone === 'success' ? (
      <CheckCircle2 size={20} style={{ color: 'var(--accent-emerald)' }} />
    ) : (
      <Info size={20} style={{ color: 'var(--accent-amber)' }} />
    );

  const confirmBtnClass =
    tone === 'danger'
      ? 'btn btn-danger'
      : tone === 'success'
        ? 'btn btn-success'
        : 'btn btn-amber';

  return (
    <div
      className="modal-backdrop modal-backdrop-confirm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onCancel();
        }
      }}
    >
      <div className="modal-dialog modal-dialog-confirm">
        <div className="modal-header" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {icon}
            <h2 id="confirm-dialog-title" className="modal-title" style={{ fontSize: 17 }}>
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="關閉確認視窗"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <p
          style={{
            margin: '0 0 20px',
            fontSize: 14,
            lineHeight: 1.6,
            color: 'var(--text-secondary)',
            whiteSpace: 'pre-wrap',
          }}
        >
          {description}
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button
            type="button"
            id="confirm-dialog-cancel"
            className="btn btn-ghost"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            id="confirm-dialog-confirm"
            className={confirmBtnClass}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? '處理中...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
