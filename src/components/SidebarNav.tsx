import { useEffect, useState } from 'react';
import {
  Award,
  ClipboardList,
  Layers,
  Plus,
  Repeat,
  Settings,
  ThumbsUp,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppView, DataMode } from '../types/domain';
import { formatTaiwanClock } from '../lib/taiwanTime';

interface SidebarNavProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenNewOrder: () => void;
  onOpenNewSeries: () => void;
  totalLikes: number;
  unreadBoardCount?: number;
  pausedRecurringCount?: number;
  baseLikes: number;
  bonusLikes: number;
  mode: DataMode;
  activeAcceptedCount: number;
  soundMuted: boolean;
  onToggleMute: () => void;
}

export function SidebarNav({
  activeView,
  onSelectView,
  onOpenNewOrder,
  onOpenNewSeries,
  totalLikes,
  unreadBoardCount = 0,
  pausedRecurringCount = 0,
  baseLikes,
  bonusLikes,
  mode,
  activeAcceptedCount,
  soundMuted,
  onToggleMute,
}: SidebarNavProps) {
  const [clock, setClock] = useState(() => formatTaiwanClock(new Date()));

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClock(formatTaiwanClock(new Date()));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const navItems: Array<{
    id: AppView;
    domId: string;
    label: string;
    shortLabel: string;
    icon: typeof ClipboardList;
    badge?: number;
  }> = [
    {
      id: 'board',
      domId: 'nav-board',
      label: '任務終端機',
      shortLabel: '任務',
      icon: ClipboardList,
      badge: activeAcceptedCount,
    },
    {
      id: 'recurring',
      domId: 'nav-recurring',
      label: '週期排程',
      shortLabel: '週期',
      icon: Repeat,
    },
    {
      id: 'personas',
      domId: 'nav-personas',
      label: '分身與單位',
      shortLabel: '分身',
      icon: Users,
    },
    {
      id: 'ledger',
      domId: 'nav-ledger',
      label: '讚數帳本',
      shortLabel: '讚數',
      icon: Award,
    },
    {
      id: 'settings',
      domId: 'nav-settings',
      label: '系統設定',
      shortLabel: '設定',
      icon: Settings,
    },
  ];

  return (
    <>
      {/* Mobile Top Bar */}
      <header className="mobile-topbar">
        <div className="mobile-brand">
          <span className="brand-eyebrow">BRIDGES TERMINAL</span>
          <span className="mobile-brand-title">配送終端機</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            id="mobile-btn-toggle-sound"
            className="icon-btn"
            aria-label={soundMuted ? '開啟終端機音效' : '靜音終端機音效'}
            title={soundMuted ? '終端機音效已靜音（點擊開啟）' : '終端機音效開啟中（點擊靜音）'}
            onClick={onToggleMute}
          >
            {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <span className="mobile-likes-pill" title="總獲得讚數">
            👍 {totalLikes.toLocaleString()}
          </span>
          <button
            type="button"
            id="mobile-btn-new-order"
            className="btn btn-primary btn-sm"
            onClick={onOpenNewOrder}
          >
            <Plus size={15} />
            開單
          </button>
        </div>
      </header>

      {/* Desktop Sidebar Rail */}
      <aside className="sidebar-rail" aria-label="主導覽選單">
        <div className="brand-block">
          <div className="brand-eyebrow">BRIDGES LOGISTICS OS</div>
          <div className="brand-title">BRIDGES TERMINAL</div>
          <div className="brand-clock">TPE (UTC+8) · {clock}</div>
        </div>

        <div className="likes-readout">
          <div className="likes-readout-label">總獲得讚數 / TOTAL LIKES</div>
          <div className="likes-readout-value" id="sidebar-total-likes">
            <ThumbsUp size={20} />
            <span>{totalLikes.toLocaleString()}</span>
          </div>
          <div className="likes-readout-sub">
            基本 {baseLikes.toLocaleString()} · 額外 {bonusLikes.toLocaleString()}
          </div>
        </div>

        <button
          type="button"
          id="btn-new-order"
          className="btn btn-primary btn-full"
          onClick={onOpenNewOrder}
        >
          <Plus size={17} />
          開立新訂單
        </button>

        <button
          type="button"
          id="sidebar-btn-new-series"
          className="btn btn-primary btn-full"
          style={{ marginTop: -2 }}
          onClick={onOpenNewSeries}
        >
          <Layers size={16} />
          開立系列訂單
        </button>

        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                id={item.domId}
                type="button"
                className={`nav-item ${activeView === item.id ? 'active' : ''}`}
                onClick={() => onSelectView(item.id)}
              >
                <Icon size={18} />
                <span style={{ flex: 1 }}>{item.label}</span>
                {item.id === 'board' && unreadBoardCount > 0 && (
                  <span
                    className="unread-dot-badge"
                    aria-label={`未讀新訂單 ${unreadBoardCount} 筆`}
                  >
                    {unreadBoardCount}
                  </span>
                )}
                {item.id === 'recurring' && pausedRecurringCount > 0 && (
                  <span
                    className="unread-dot-badge"
                    aria-label={`已暫停週期排程 ${pausedRecurringCount} 筆`}
                  >
                    {pausedRecurringCount}
                  </span>
                )}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="tab-count">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />

        <button
          type="button"
          id="btn-toggle-sound"
          className="btn btn-ghost btn-sm btn-full"
          style={{ justifyContent: 'flex-start', marginBottom: 8 }}
          onClick={onToggleMute}
        >
          {soundMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          <span>{soundMuted ? '終端機音效：已靜音' : '終端機音效：開啟'}</span>
        </button>

        <div className="sync-badge" id="sync-mode-indicator">
          <span className={`sync-dot ${mode === 'supabase' ? 'online' : 'local'}`} />
          <span>
            {mode === 'supabase' ? 'Supabase 雲端同步中' : '本機預覽模式 (Local)'}
          </span>
        </div>
      </aside>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-bottombar" aria-label="行動導覽列">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              className={`mobile-tab ${activeView === item.id ? 'active' : ''}`}
              style={{ position: 'relative' }}
              onClick={() => onSelectView(item.id)}
            >
              <Icon size={19} />
              <span>{item.shortLabel}</span>
              {item.id === 'board' && unreadBoardCount > 0 && (
                <span
                  className="unread-dot-badge mobile-nav-unread"
                  aria-label={`未讀新訂單 ${unreadBoardCount} 筆`}
                >
                  {unreadBoardCount}
                </span>
              )}
              {item.id === 'recurring' && pausedRecurringCount > 0 && (
                <span
                  className="unread-dot-badge mobile-nav-unread"
                  aria-label={`已暫停週期排程 ${pausedRecurringCount} 筆`}
                >
                  {pausedRecurringCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </>
  );
}
