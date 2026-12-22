import React, { useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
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
import {
  LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP,
  type AppRuntimeState,
} from '../services/environmentState';
import { RippleMark } from './RippleMark';

interface SidebarNavProps {
  activePage: DashboardPage;
  onSelectPage: (page: DashboardPage) => void;
  mode: 'live' | 'demo';
  inForgeRuntime?: boolean;
  runtimeState?: AppRuntimeState;
  workspaceLabel: string;
  userLabel?: string;
  changeWatchUnreadCount?: number;
  passportAttentionCount?: number;
  onToggleMode: () => void;
}

const WORKSPACE_NAV: Array<{ id: DashboardPage; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={15} strokeWidth={1.75} /> },
  { id: 'explorer', label: 'Impact Explorer', icon: <Network size={15} strokeWidth={1.75} /> },
  { id: 'readiness', label: 'Release Readiness', icon: <Rocket size={15} strokeWidth={1.75} /> },
];

const MONITOR_NAV: Array<{ id: DashboardPage; label: string; icon: React.ReactNode }> = [
  { id: 'change-watch', label: 'Change Watch', icon: <Radar size={15} strokeWidth={1.75} /> },
  { id: 'passports', label: 'Change Review Passports', icon: <FileCheck2 size={15} strokeWidth={1.75} /> },
];

const ANALYSIS_NAV: Array<{ id: DashboardPage; label: string; icon: React.ReactNode }> = [
  { id: 'simulator', label: 'What-if Simulator', icon: <FlaskConical size={15} strokeWidth={1.75} /> },
  { id: 'risk', label: 'Risk & Dependencies', icon: <ShieldAlert size={15} strokeWidth={1.75} /> },
  { id: 'activity', label: 'Activity', icon: <Activity size={15} strokeWidth={1.75} /> },
];

const CONFIG_NAV: Array<{ id: DashboardPage; label: string; icon: React.ReactNode }> = [
  { id: 'integrations', label: 'Integrations', icon: <Plug size={15} strokeWidth={1.75} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={15} strokeWidth={1.75} /> },
];

export const SidebarNav: React.FC<SidebarNavProps> = ({
  activePage,
  onSelectPage,
  mode,
  inForgeRuntime = false,
  runtimeState,
  workspaceLabel,
  userLabel,
  changeWatchUnreadCount = 0,
  passportAttentionCount = 0,
  onToggleMode,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const canSwitchToLive = inForgeRuntime && runtimeState !== 'forge_error';
  const liveToggleDisabled = mode === 'demo' && !canSwitchToLive;
  const liveToggleTitle = liveToggleDisabled
    ? LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP
    : collapsed
      ? mode === 'demo'
        ? 'Switch to Live Mode'
        : 'Open Demo Workspace'
      : undefined;
  const chipLabel =
    runtimeState === 'local_preview'
      ? 'PREVIEW'
      : runtimeState === 'forge_error'
        ? 'ERROR'
        : mode === 'live'
          ? 'LIVE'
          : 'DEMO';

  const renderNavItem = (item: { id: DashboardPage; label: string; icon: React.ReactNode }) => {
    const count =
      item.id === 'change-watch'
        ? changeWatchUnreadCount
        : item.id === 'passports'
          ? passportAttentionCount
          : 0;
    const countTitle =
      item.id === 'change-watch'
        ? `${count} unread Change Watch alert(s)`
        : `${count} passport(s) awaiting review or reassessment`;

    return (
      <button
        key={item.id}
        type="button"
        className={`rm-nav-item ${activePage === item.id ? 'active' : ''}`}
        onClick={() => onSelectPage(item.id)}
        aria-current={activePage === item.id ? 'page' : undefined}
        title={collapsed ? item.label : undefined}
      >
        <span style={{ display: 'inline-flex', flexShrink: 0, opacity: activePage === item.id ? 1 : 0.78 }}>
          {item.icon}
        </span>
        {!collapsed && (
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
        )}
        {!collapsed && count > 0 && (
          <span className="rm-nav-count" title={countTitle}>
            {count}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      className={`rm-sidebar ${collapsed ? 'collapsed' : ''}`}
      aria-label="Primary navigation"
    >
      <div className="rm-brand">
        <div className="rm-brand-left">
          <div className="rm-brand-mark">
            <RippleMark size={22} />
          </div>
          {!collapsed && (
            <div style={{ minWidth: 0 }}>
              <div className="rm-brand-name">RippleMap</div>
              <div className="rm-brand-tag">Observatory</div>
            </div>
          )}
        </div>
        <button
          type="button"
          className="rm-sidebar-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>
      </div>

      <nav className="rm-nav-list">
        {!collapsed && <div className="rm-nav-group-label" style={{ paddingTop: 4 }}>Workspace</div>}
        {WORKSPACE_NAV.map(renderNavItem)}

        {!collapsed && <div className="rm-nav-group-label">Monitor &amp; Review</div>}
        {MONITOR_NAV.map(renderNavItem)}

        {!collapsed && <div className="rm-nav-group-label">Analysis</div>}
        {ANALYSIS_NAV.map(renderNavItem)}

        {!collapsed && <div className="rm-nav-group-label">Configuration</div>}
        {CONFIG_NAV.map(renderNavItem)}
      </nav>

      <div className="rm-sidebar-footer">
        {!collapsed && (
          <div className="rm-workspace-chip">
            <div className="rm-flex-between" style={{ marginBottom: userLabel ? 3 : 0 }}>
              <strong
                style={{
                  color: 'var(--rm-dark-text)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {workspaceLabel}
              </strong>
              <span
                className="rm-mono"
                style={{
                  fontSize: 10.5,
                  fontWeight: 500,
                  color:
                    runtimeState === 'forge_error'
                      ? '#F0A99A'
                      : mode === 'live'
                        ? '#89C4AE'
                        : '#98C4BE',
                }}
              >
                {chipLabel}
              </span>
            </div>
            {userLabel && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--rm-dark-muted)' }}>
                <User size={12} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {userLabel}
                </span>
              </div>
            )}
          </div>
        )}

        <span title={liveToggleTitle} style={{ display: 'block', width: '100%' }}>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ width: '100%' }}
            onClick={() => {
              if (!liveToggleDisabled) onToggleMode();
            }}
            disabled={liveToggleDisabled}
            title={liveToggleTitle}
          >
            {collapsed
              ? mode === 'demo'
                ? 'Live'
                : 'Demo'
              : mode === 'demo'
                ? liveToggleDisabled
                  ? 'Live Mode (Jira only)'
                  : 'Switch to Live Mode'
                : 'Open Demo Workspace'}
          </button>
        </span>
      </div>
    </aside>
  );
};
