import { useRef, useState } from 'react';
import { Camera, Shield, Trash2, User } from 'lucide-react';
import type { TerminalMode } from '../types/domain';
import { HoverImageTrigger } from './ImageZoomPreview';

interface TerminalProfileCardProps {
  terminalMode: TerminalMode;
  avatarUrl: string | null;
  busy?: boolean;
  onUploadAvatar: (file: File) => Promise<void>;
  onRemoveAvatar: () => Promise<void>;
}

export function TerminalProfileCard({
  terminalMode,
  avatarUrl,
  busy = false,
  onUploadAvatar,
  onRemoveAvatar,
}: TerminalProfileCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const isAdmin = terminalMode === 'admin';
  const idCode = isAdmin ? 'BRIDGES CMD // ADMIN' : 'BRIDGES ID // PORTER';
  const roleLabel = isAdmin ? '訂單管理員' : 'BRIDGES 外送員';
  const uploadHint = isAdmin ? '上傳管理員照片' : '上傳外送員照片';

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLocalError(null);
    try {
      await onUploadAvatar(file);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : '照片上傳失敗');
    }
  }

  return (
    <div
      className={`ds-profile-card ${isAdmin ? 'is-admin' : 'is-porter'}`}
      id="sidebar-profile-card"
    >
      <div className="ds-profile-topbar">
        <span className="ds-profile-code">{idCode}</span>
        <span className="ds-profile-status">
          <span className="ds-profile-pulse" />
          LINKED
        </span>
      </div>

      <div className="ds-portrait-frame">
        <span className="ds-corner ds-corner-tl" aria-hidden="true" />
        <span className="ds-corner ds-corner-tr" aria-hidden="true" />
        <span className="ds-corner ds-corner-bl" aria-hidden="true" />
        <span className="ds-corner ds-corner-br" aria-hidden="true" />

        {avatarUrl ? (
          <HoverImageTrigger
            src={avatarUrl}
            alt={roleLabel}
            caption={roleLabel}
            previewMaxSize={360}
            enableLightboxOnClick
            className="ds-portrait-media-btn"
          >
            <img
              src={avatarUrl}
              alt={roleLabel}
              className="ds-portrait-img"
            />
          </HoverImageTrigger>
        ) : (
          <button
            type="button"
            className="ds-portrait-empty"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="ds-portrait-silhouette">
              {isAdmin ? <Shield size={32} /> : <User size={32} />}
            </div>
            <span className="ds-portrait-empty-hint">{uploadHint}</span>
          </button>
        )}

        <div className="ds-portrait-scanline" aria-hidden="true" />
        <div className="ds-portrait-hud-tag" aria-hidden="true">
          {isAdmin ? 'CMD-01' : 'SAM-01'}
        </div>
      </div>

      <div className="ds-profile-footer">
        <span className="ds-profile-role">{roleLabel}</span>
        <div className="ds-profile-actions">
          <button
            type="button"
            id="btn-upload-terminal-avatar"
            className="ds-profile-action-btn"
            disabled={busy}
            title={avatarUrl ? '更換照片' : uploadHint}
            onClick={() => fileInputRef.current?.click()}
          >
            <Camera size={12} />
            <span>{busy ? '處理中...' : avatarUrl ? '更換' : '上傳'}</span>
          </button>
          {avatarUrl && (
            <button
              type="button"
              id="btn-remove-terminal-avatar"
              className="ds-profile-action-btn danger"
              disabled={busy}
              title="移除照片"
              aria-label="移除照片"
              onClick={() => {
                setLocalError(null);
                void onRemoveAvatar();
              }}
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>

      {localError && <div className="ds-profile-error">{localError}</div>}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />
    </div>
  );
}
