import React from 'react';
import {
  Activity,
  FileCheck2,
  FlaskConical,
  LayoutDashboard,
  Network,
  Plug,
  Radar,
  Rocket,
  Settings,
  ShieldAlert,
  User,
} from 'lucide-react';
import type { DashboardPage } from '../types';

interface SidebarNavProps {
  activePage: DashboardPage;
  onSelectPage: (page: DashboardPage) => void;
  mode: 'live' | 'demo';
  workspaceLabel: string;
  userLabel?: string;
  changeWatchUnreadCount?: number;
  passportAttentionCount?: number;
  onToggleMode: () => void;
}

const PRIMARY_NAV: Array<{ id: DashboardPage; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={16} /> },
  { id: 'explorer', label: 'Impact Explorer', icon: <Network size={16} /> },
  { id: 'readiness', label: 'Release Readiness', icon: <Rocket size={16} /> },
  { id: 'passports', label: 'Change Review Passports', icon: <FileCheck2 size={16} /> },
  { id: 'simulator', label: 'What-if Simulator', icon: <FlaskConical size={16} /> },
  { id: 'change-watch', label: 'Change Watch', icon: <Radar size={16} /> },
  { id: 'risk', label: 'Risk & Dependencies', icon: <ShieldAlert size={16} /> },
  { id: 'activity', label: 'Activity', icon: <Activity size={16} /> },
  { id: 'integrations', label: 'Integrations', icon: <Plug size={16} /> },
];

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activePage,
  onSelectPage,
  mode,
  workspaceLabel,
  userLabel,
  changeWatchUnreadCount = 0,
  passportAttentionCount = 0,
  onToggleMode,
}) => {
  return (
    <aside className="rm-sidebar" aria-label="Primary navigation">
      <div className="rm-brand">
        <div className="rm-brand-mark" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="3" fill="currentColor" />
            <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.6" strokeDasharray="3 2.5" />
            <circle cx="19" cy="6" r="2" fill="#FFFFFF" />
            <circle cx="5" cy="18" r="2" fill="#FFFFFF" />
            <path d="M14.2 9.8L17.5 7.2M9.8 14.2L6.5 16.8" stroke="#85B8FF" strokeWidth="1.5" />
          </svg>
        </div>
        <div>
          <div className="rm-brand-name">RippleMap</div>
          <div className="rm-brand-tag">Engineering intelligence</div>
        </div>
      </div>

      <nav className="rm-nav-list">
        {PRIMARY_NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`rm-nav-item ${activePage === item.id ? 'active' : ''}`}
            onClick={() => onSelectPage(item.id)}
            aria-current={activePage === item.id ? 'page' : undefined}
          >
            {item.icon}
            <span style={{ flex: 1 }}>{item.label}</span>
            {item.id === 'change-watch' && changeWatchUnreadCount > 0 && (
              <span
                className="rm-badge rm-badge-critical"
                style={{ padding: '0 6px', fontSize: 10.5, lineHeight: '16px' }}
                title={`${changeWatchUnreadCount} unread Change Watch alert(s)`}
              >
                {changeWatchUnreadCount}
              </span>
            )}
            {item.id === 'passports' && passportAttentionCount > 0 && (
              <span
                className="rm-badge rm-badge-high"
                style={{ padding: '0 6px', fontSize: 10.5, lineHeight: '16px' }}
                title={`${passportAttentionCount} passport(s) awaiting review or reassessment`}
              >
                {passportAttentionCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      <div className="rm-sidebar-footer">
        <div className="rm-workspace-chip">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
            <strong style={{ color: '#FFFFFF', fontSize: 11.5 }}>{workspaceLabel}</strong>
            <span
              className="rm-badge"
              style={{
                padding: '1px 5px',
                fontSize: 10,
                background: mode === 'live' ? 'rgba(31,132,90,0.28)' : 'rgba(24,104,219,0.28)',
                color: '#FFFFFF',
                borderColor: 'rgba(255,255,255,0.2)',
              }}
            >
              {mode === 'live' ? 'LIVE' : 'DEMO'}
            </span>
          </div>
          {userLabel && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#9FADBC' }}>
              <User size={11} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {userLabel}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`rm-nav-item ${activePage === 'settings' ? 'active' : ''}`}
          onClick={() => onSelectPage('settings')}
          aria-current={activePage === 'settings' ? 'page' : undefined}
        >
          <Settings size={16} />
          <span>Settings</span>
        </button>

        <button
          type="button"
          className="rm-btn rm-btn-sm"
          style={{
            background: 'rgba(255,255,255,0.08)',
            borderColor: 'rgba(255,255,255,0.16)',
            color: '#F4F5F7',
            width: '100%',
          }}
          onClick={onToggleMode}
        >
          {mode === 'demo' ? 'Switch to Live Mode' : 'Open Demo Workspace'}
        </button>
      </div>
    </aside>
  );
};
