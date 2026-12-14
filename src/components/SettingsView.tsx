import { useState } from 'react';
import { Cloud, ExternalLink, LogOut, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import type { DataMode, OrderType } from '../types/domain';
import {
  SOUND_CATALOG,
  getSoundUrl,
  playSoundById,
  stopPreviewSound,
} from '../lib/soundEffects';
import { OrderTypeManager } from './OrderTypeManager';

interface SettingsViewProps {
  mode: DataMode;
  userEmail: string | null;
  orderTypes: OrderType[];
  onCreateOrderType: (input: { name: string; color: string }) => Promise<OrderType>;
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
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState(false);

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
            自訂訂單分類標籤、試聽終端機音效檔，並查看目前資料庫連線與同步狀態。
          </p>
        </div>
      </div>

      {/* Order Types Management */}
      <div className="panel">
        <h2 className="panel-title">自訂訂單類型管理</h2>
        <OrderTypeManager
          orderTypes={orderTypes}
          onCreateOrderType={onCreateOrderType}
          onUpdateOrderType={onUpdateOrderType}
          onDeleteOrderType={onDeleteOrderType}
        />
      </div>

      {/* Sound Lab Panel */}
      <div className="panel" id="sound-lab-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Volume2 size={18} style={{ color: 'var(--accent-cyan)' }} />
            <h2 className="panel-title" style={{ margin: 0 }}>
              終端機音效試聽室（12 組獨立音效檔）
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={stopPreviewSound}
          >
            <Square size={12} />
            停止播放
          </button>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
          可單獨試聽或直接開啟 MP3 檔案檢視每一組音效（LV.1–2 無額外歡呼層，LV.3–10 依難度漸進加強）。
        </p>
        <div className="sound-lab-grid">
          {SOUND_CATALOG.map((item) => (
            <div key={item.id} className="sound-lab-row" data-sound-id={item.id}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>{item.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  {item.description}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => playSoundById(item.id)}
                >
                  <Play size={12} />
                  試聽
                </button>
                <a
                  href={getSoundUrl(item.fileName)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost btn-sm"
                  title={`開啟 ${item.fileName}`}
                >
                  <ExternalLink size={12} />
                  MP3
                </a>
              </div>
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
