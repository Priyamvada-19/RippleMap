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
  onOpenNewReview: () => void;
}

const PAGE_META: Record<
  DashboardPage,
  { kicker: string; titleLead: string; titleItalic?: string; subtitle: string }
> = {
  overview: {
    kicker: 'Overview · Operations Desk',
    titleLead: 'Engineering Change',
    titleItalic: 'Desk',
    subtitle: 'Understand the impact. Connect the context. Ship with confidence.',
  },
  explorer: {
    kicker: 'Topology · Evidence Graph',
    titleLead: 'Impact',
    titleItalic: 'Explorer',
    subtitle: 'Traverse direct, indirect, and inferred relationships with clickable source evidence.',
  },
  readiness: {
    kicker: 'Decision Intelligence',
    titleLead: 'Release',
    titleItalic: 'Readiness',
    subtitle: 'Deterministic readiness signals, blocker evidence, and concrete ship criteria.',
  },
  passports: {
    kicker: 'Governance · Review Record',
    titleLead: 'Change Review',
    titleItalic: 'Passports',
    subtitle: 'Professionally structured engineering change records, sign-offs, and audit history.',
  },
  simulator: {
    kicker: 'Pre-Change Modeling',
    titleLead: 'What-if Impact',
    titleItalic: 'Simulator',
    subtitle: 'Model hypothetical technical changes before touching Jira issues or production.',
  },
  'change-watch': {
    kicker: 'Proactive Monitoring',
    titleLead: 'Change',
    titleItalic: 'Watch',
    subtitle: 'Event-driven Jira monitoring, risk deltas, and evidence-backed review alerts.',
  },
  risk: {
    kicker: 'Scoring Register',
    titleLead: 'Risk &',
    titleItalic: 'Dependencies',
    subtitle: 'Six-factor deterministic risk scoring separated clearly from evidence confidence.',
  },
  activity: {
    kicker: 'Audit Ledger',
    titleLead: 'Engineering',
    titleItalic: 'Activity',
    subtitle: 'Chronological record of reviews, alerts, decisions, and confirmed Jira writes.',
  },
  integrations: {
    kicker: 'Connected Sources',
    titleLead: 'Integrations',
    subtitle: 'Connection health, scope readiness, Teamwork Graph, Rovo agent, and MCP tools.',
  },
  settings: {
    kicker: 'Workspace Configuration',
    titleLead: 'Settings',
    subtitle: 'Risk scoring weights, traversal thresholds, cache controls, and workspace mode.',
  },
};

export const TopBar: React.FC<TopBarProps> = ({
  activePage,
  workspaceLabel,
  mode,
  runtimeState,
  isRefreshing,
  onRefresh,
  onOpenNewReview,
}) => {
  const meta = PAGE_META[activePage];
  const effectiveRuntime: AppRuntimeState = runtimeState ?? (mode === 'live' ? 'forge_live' : 'local_preview');
  const indicator = getModeIndicatorLabel(effectiveRuntime, mode);
  return (
    <header className="rm-topbar">
      <div style={{ minWidth: 0 }}>
        <div className="rm-topbar-kicker">{meta.kicker}</div>
        <h1 className="rm-topbar-title">
          {meta.titleLead}
          {meta.titleItalic ? (
            <>
              {' '}
              <em>{meta.titleItalic}</em>
            </>
          ) : null}
        </h1>
        <div className="rm-topbar-sub">{meta.subtitle}</div>
      </div>

      <div className="rm-topbar-actions">
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          onClick={onOpenNewReview}
          title="Look up any Jira issue to run an impact review"
          aria-label="Search or look up Jira issue"
        >
          <Search size={13} />
          <span>Find issue</span>
        </button>
        <span className="rm-mode-indicator rm-mono" title="Active workspace context">
          {workspaceLabel}
        </span>
        <span className={`rm-mode-indicator ${indicator.className}`}>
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
          <span>New Review</span>
        </button>
      </div>
    </header>
  );
};
