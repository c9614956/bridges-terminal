import { useEffect, useState } from 'react';
import {
  Award,
  ClipboardList,
  Settings,
  SlidersHorizontal,
  ThumbsUp,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AdminSubTab,
  AppView,
  DataMode,
  TerminalMode,
} from '../types/domain';
import { formatTaiwanClock } from '../lib/taiwanTime';
import { TerminalProfileCard } from './TerminalProfileCard';

interface SidebarNavProps {
  terminalMode: TerminalMode;
  onToggleTerminalMode: () => void;
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  adminSubTab: AdminSubTab;
  onSelectAdminSubTab: (tab: AdminSubTab) => void;
  porterAvatarUrl: string | null;
  adminAvatarUrl: string | null;
  avatarBusy?: boolean;
  onUploadTerminalAvatar: (mode: TerminalMode, file: File) => Promise<void>;
  onRemoveTerminalAvatar: (mode: TerminalMode) => Promise<void>;
  totalLikes: number;
  unreadBoardCount?: number;
  pausedAdminCount?: number;
  baseLikes: number;
  bonusLikes: number;
  mode: DataMode;
  activeAcceptedCount: number;
  soundMuted: boolean;
  onToggleMute: () => void;
}

export function SidebarNav({
  terminalMode,
  onToggleTerminalMode,
  activeView,
  onSelectView,
  adminSubTab,
  onSelectAdminSubTab,
  porterAvatarUrl,
  adminAvatarUrl,
  avatarBusy = false,
  onUploadTerminalAvatar,
  onRemoveTerminalAvatar,
  totalLikes,
  unreadBoardCount = 0,
  pausedAdminCount = 0,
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

  const isAdmin = terminalMode === 'admin';
  const currentAvatarUrl = isAdmin ? adminAvatarUrl : porterAvatarUrl;

  const desktopNavItems: Array<{
    id: AppView;
    domId: string;
    label: string;
    icon: typeof ClipboardList;
    badge?: number;
    unreadBadge?: number;
  }> = isAdmin
    ? [
        {
          id: 'board',
          domId: 'nav-admin-workspace',
          label: '訂單管理系統',
          icon: SlidersHorizontal,
          unreadBadge: pausedAdminCount,
        },
        {
          id: 'settings',
          domId: 'nav-settings',
          label: '系統設定',
          icon: Settings,
        },
      ]
    : [
        {
          id: 'board',
          domId: 'nav-board',
          label: '訂單終端機',
          icon: ClipboardList,
          badge: activeAcceptedCount,
          unreadBadge: unreadBoardCount,
        },
        {
          id: 'ledger',
          domId: 'nav-ledger',
          label: '讚數帳本',
          icon: Award,
        },
        {
          id: 'settings',
          domId: 'nav-settings',
          label: '系統設定',
          icon: Settings,
        },
      ];

  return (
    <>
      {/* Mobile Top Bar */}
      <header className="mobile-topbar">
        <div className="mobile-brand">
          <span className="brand-eyebrow">BRIDGES TERMINAL</span>
          <span className="mobile-brand-title">
            {isAdmin ? '訂單管理系統' : '外送員系統'}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            id="mobile-terminal-mode-toggle"
            role="switch"
            aria-checked={isAdmin}
            aria-label={isAdmin ? '切換至外送員系統（藍色）' : '切換至訂單管理系統（橘色）'}
            className={`mode-pill-switch compact ${isAdmin ? 'is-admin' : 'is-porter'}`}
            onClick={onToggleTerminalMode}
          >
            <span className="mode-pill-thumb" />
          </button>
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
          {!isAdmin && (
            <span className="mobile-likes-pill" title="總獲得讚數">
              👍 {totalLikes.toLocaleString()}
            </span>
          )}
        </div>
      </header>

      {/* Desktop Sidebar Rail */}
      <aside className="sidebar-rail" aria-label="主導覽選單">
        <div className="brand-block">
          <div className="brand-eyebrow">BRIDGES LOGISTICS OS</div>
          <div className="brand-title">BRIDGES TERMINAL</div>
          <div className="brand-clock">TPE (UTC+8) · {clock}</div>
        </div>

        {/* Blue Porter <-> Orange Admin Mode Switch */}
        <div className="mode-switch-card">
          <span className={`mode-switch-label ${!isAdmin ? 'active porter' : ''}`}>
            外送員
          </span>
          <button
            type="button"
            id="terminal-mode-toggle"
            role="switch"
            aria-checked={isAdmin}
            aria-label="切換外送員系統與訂單管理系統"
            className={`mode-pill-switch ${isAdmin ? 'is-admin' : 'is-porter'}`}
            onClick={onToggleTerminalMode}
          >
            <span className="mode-pill-thumb" />
          </button>
          <span className={`mode-switch-label ${isAdmin ? 'active admin' : ''}`}>
            訂單管理
          </span>
        </div>

        {/* Death Stranding Portrait Frame */}
        <TerminalProfileCard
          terminalMode={terminalMode}
          avatarUrl={currentAvatarUrl}
          busy={avatarBusy}
          onUploadAvatar={(file) => onUploadTerminalAvatar(terminalMode, file)}
          onRemoveAvatar={() => onRemoveTerminalAvatar(terminalMode)}
        />

        {/* Likes Readout (Porter Mode Only) */}
        {!isAdmin && (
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
        )}

        <nav className="nav-list">
          {desktopNavItems.map((item) => {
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
                {item.unreadBadge !== undefined && item.unreadBadge > 0 && (
                  <span
                    className="unread-dot-badge"
                    aria-label={`提醒項目 ${item.unreadBadge} 筆`}
                  >
                    {item.unreadBadge}
                  </span>
                )}
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="tab-count">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Desktop Top-Right Sound Icon Toggle */}
      <button
        type="button"
        id="btn-toggle-sound"
        className={`floating-sound-btn ${soundMuted ? 'is-muted' : ''}`}
        aria-label={soundMuted ? '開啟終端機音效' : '靜音終端機音效'}
        title={soundMuted ? '終端機音效已靜音（點擊開啟）' : '終端機音效開啟中（點擊靜音）'}
        onClick={onToggleMute}
      >
        {soundMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
      </button>

      {/* Desktop Bottom-Right Sync Status */}
      <div className="floating-sync-badge sync-badge" id="sync-mode-indicator">
        <span className={`sync-dot ${mode === 'supabase' ? 'online' : 'local'}`} />
        <span>
          {mode === 'supabase' ? 'Supabase 雲端同步中' : '本機預覽模式 (Local)'}
        </span>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav className="mobile-bottombar" aria-label="行動導覽列">
        {isAdmin ? (
          <>
            <button
              type="button"
              className={`mobile-tab ${
                activeView === 'board' && adminSubTab === 'personas' ? 'active' : ''
              }`}
              onClick={() => {
                onSelectAdminSubTab('personas');
                onSelectView('board');
              }}
            >
              <Users size={19} />
              <span>分身單位</span>
            </button>
            <button
              type="button"
              className={`mobile-tab ${
                activeView === 'board' && adminSubTab === 'orders' ? 'active' : ''
              }`}
              style={{ position: 'relative' }}
              onClick={() => {
                onSelectAdminSubTab('orders');
                onSelectView('board');
              }}
            >
              <SlidersHorizontal size={19} />
              <span>訂單管理</span>
              {pausedAdminCount > 0 && (
                <span className="unread-dot-badge mobile-nav-unread">
                  {pausedAdminCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`mobile-tab ${activeView === 'settings' ? 'active' : ''}`}
              onClick={() => onSelectView('settings')}
            >
              <Settings size={19} />
              <span>設定</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={`mobile-tab ${activeView === 'board' ? 'active' : ''}`}
              style={{ position: 'relative' }}
              onClick={() => onSelectView('board')}
            >
              <ClipboardList size={19} />
              <span>訂單</span>
              {unreadBoardCount > 0 && (
                <span className="unread-dot-badge mobile-nav-unread">
                  {unreadBoardCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`mobile-tab ${activeView === 'ledger' ? 'active' : ''}`}
              onClick={() => onSelectView('ledger')}
            >
              <Award size={19} />
              <span>讚數</span>
            </button>
            <button
              type="button"
              className={`mobile-tab ${activeView === 'settings' ? 'active' : ''}`}
              onClick={() => onSelectView('settings')}
            >
              <Settings size={19} />
              <span>設定</span>
            </button>
          </>
        )}
      </nav>
    </>
  );
}
