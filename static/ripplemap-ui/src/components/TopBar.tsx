import React from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import type { DashboardPage } from '../types';
import {
  getModeIndicatorLabel,
  type AppRuntimeState,
} from '../services/environmentState';

interface TopBarProps {
  activePage: DashboardPage;
  workspaceLabel: string;
  mode: 'live' | 'demo';
  runtimeState?: AppRuntimeState;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenCommandPalette: () => void;
  onOpenNewReview: () => void;
}

const PAGE_META: Record<DashboardPage, { group: string; title: string }> = {
  overview: { group: 'Workspace', title: 'Overview' },
  explorer: { group: 'Workspace', title: 'Impact Explorer' },
  readiness: { group: 'Workspace', title: 'Release Readiness' },
  'change-watch': { group: 'Monitor & Review', title: 'Change Watch' },
  passports: { group: 'Monitor & Review', title: 'Change Review Passports' },
  simulator: { group: 'Analysis', title: 'What-if Simulator' },
  risk: { group: 'Analysis', title: 'Risk & Dependencies' },
  activity: { group: 'Analysis', title: 'Activity' },
  integrations: { group: 'Configuration', title: 'Integrations' },
  settings: { group: 'Configuration', title: 'Settings' },
};

export const TopBar: React.FC<TopBarProps> = ({
  activePage,
  workspaceLabel,
  mode,
  runtimeState,
  isRefreshing,
  onRefresh,
  onOpenCommandPalette,
  onOpenNewReview,
}) => {
  const meta = PAGE_META[activePage];
  const effectiveRuntime: AppRuntimeState =
    runtimeState ?? (mode === 'live' ? 'forge_live' : 'local_preview');
  const indicator = getModeIndicatorLabel(effectiveRuntime, mode);

  return (
    <header className="rm-topbar">
      <div className="rm-topbar-left">
        <div className="rm-topbar-kicker">
          {workspaceLabel} · {meta.group}
        </div>
        <h1 className="rm-topbar-title">{meta.title}</h1>
      </div>

      <button
        type="button"
        className="rm-topbar-search"
        onClick={onOpenCommandPalette}
        aria-label="Open command palette to search Jira issues and navigation"
        title="Search issues or jump to any view (Ctrl+K or /)"
      >
        <Search size={14} aria-hidden="true" />
        <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          Search issues or jump to...
        </span>
        <span className="rm-kbd">Ctrl K</span>
      </button>

      <div className="rm-topbar-actions">
        <span
          className={`rm-mode-indicator ${indicator.className}`}
          title={`Connection state: ${indicator.label}`}
        >
          <span className="rm-status-dot" aria-hidden="true" />
          <span>{indicator.label}</span>
        </span>
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label="Refresh workspace data"
        >
          <RefreshCw size={13} />
          <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
        <button
          type="button"
          className="rm-btn rm-btn-primary rm-btn-sm"
          onClick={onOpenNewReview}
        >
          <Plus size={14} />
          <span>New Impact Analysis</span>
        </button>
      </div>
    </header>
  );
};
