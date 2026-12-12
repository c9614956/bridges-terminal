import { useState } from 'react';
import { Cloud, LogOut, RotateCcw } from 'lucide-react';
import type { DataMode, OrderType } from '../types/domain';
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
            自訂訂單分類標籤，並查看目前資料庫連線與同步狀態。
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
