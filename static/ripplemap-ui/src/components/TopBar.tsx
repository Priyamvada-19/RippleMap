import React from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import type { DashboardPage } from '../types';

interface TopBarProps {
  activePage: DashboardPage;
  workspaceLabel: string;
  mode: 'live' | 'demo';
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenNewReview: () => void;
}

const PAGE_META: Record<DashboardPage, { title: string; subtitle: string }> = {
  overview: {
    title: 'Engineering change intelligence',
    subtitle: 'Understand what your changes touch before they affect the rest of your organization.',
  },
  explorer: {
    title: 'Impact Explorer',
    subtitle: 'Interactive dependency topology, source evidence inspection, and suggested next steps.',
  },
  readiness: {
    title: 'Release Readiness',
    subtitle: 'Know what’s blocking your release before it reaches production.',
  },
  passports: {
    title: 'Change Review Passports',
    subtitle: 'Every important change deserves an evidence-backed review.',
  },
  simulator: {
    title: 'What-if Impact Simulator',
    subtitle: 'Understand the potential impact before making the change.',
  },
  'change-watch': {
    title: 'Change Watch',
    subtitle: 'Catch the ripple before it spreads — proactive Jira change monitoring & impact alerts.',
  },
  risk: {
    title: 'Risk & Dependencies',
    subtitle: 'Deterministic risk scoring breakdown, cross-team exposure, and unresolved blockers.',
  },
  activity: {
    title: 'Activity',
    subtitle: 'Chronological review history, detected risks, recommendations, and created Jira tasks.',
  },
  integrations: {
    title: 'Integrations',
    subtitle: 'Workspace connections, OAuth scope readiness, and Preview capability status.',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Risk scoring weights, analysis thresholds, cache controls, and workspace mode.',
  },
};

export const TopBar: React.FC<TopBarProps> = ({
  activePage,
  workspaceLabel,
  mode,
  isRefreshing,
  onRefresh,
  onOpenNewReview,
}) => {
  const meta = PAGE_META[activePage];
  return (
    <header className="rm-topbar">
      <div>
        <h1 className="rm-topbar-title">{meta.title}</h1>
        <div className="rm-topbar-sub">{meta.subtitle}</div>
      </div>

      <div className="rm-topbar-actions">
        <span className="rm-badge rm-badge-neutral rm-mono">{workspaceLabel}</span>
        <span className={`rm-badge ${mode === 'live' ? 'rm-badge-low' : 'rm-badge-primary'}`}>
          {mode === 'live' ? 'Live Mode' : 'Demo Mode'}
        </span>
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-label="Refresh workspace data"
        >
          <RefreshCw size={13} />
          {isRefreshing ? 'Refreshing...' : 'Refresh'}
        </button>
        <button
          type="button"
          className="rm-btn rm-btn-primary rm-btn-sm"
          onClick={onOpenNewReview}
        >
          <Plus size={14} />
          New Impact Review
        </button>
      </div>
    </header>
  );
};
