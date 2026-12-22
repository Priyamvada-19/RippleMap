import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  FileCheck2,
  FlaskConical,
  LayoutDashboard,
  Network,
  Plug,
  Plus,
  Radar,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import type {
  AnalysisHistoryItem,
  DashboardPage,
  IssueSummaryItem,
} from '../types';

interface CommandPaletteProps {
  open: boolean;
  issues: IssueSummaryItem[];
  history: AnalysisHistoryItem[];
  mode: 'live' | 'demo';
  onClose: () => void;
  onNavigate: (page: DashboardPage) => void;
  onSelectIssue: (issueKey: string) => void;
  onNewAnalysis: () => void;
  onRefresh: () => void;
}

interface PaletteItem {
  id: string;
  group: 'Navigation' | 'Jira Issues' | 'Quick Actions';
  label: string;
  detail: string;
  icon: React.ReactNode;
  badge?: string;
  onRun: () => void;
}

const NAV_ITEMS: Array<{
  page: DashboardPage;
  label: string;
  detail: string;
  icon: React.ReactNode;
}> = [
  { page: 'overview', label: 'Overview', detail: 'Engineering Pulse & change radar', icon: <LayoutDashboard size={15} /> },
  { page: 'explorer', label: 'Impact Explorer', detail: 'Interactive dependency topology & evidence', icon: <Network size={15} /> },
  { page: 'readiness', label: 'Release Readiness', detail: 'Decision centre, verdict & blockers', icon: <Rocket size={15} /> },
  { page: 'change-watch', label: 'Change Watch', detail: 'Monitoring timeline & risk alerts', icon: <Radar size={15} /> },
  { page: 'passports', label: 'Change Review Passports', detail: 'Editorial review records & Confluence publish', icon: <FileCheck2 size={15} /> },
  { page: 'simulator', label: 'What-if Simulator', detail: 'Model hypothetical changes before shipping', icon: <FlaskConical size={15} /> },
  { page: 'risk', label: 'Risk & Dependencies', detail: 'Six-factor risk register & confidence', icon: <ShieldAlert size={15} /> },
  { page: 'activity', label: 'Activity', detail: 'Chronological engineering ledger', icon: <Activity size={15} /> },
  { page: 'integrations', label: 'Integrations', detail: 'Jira, Confluence, Teamwork Graph, Rovo & MCP', icon: <Plug size={15} /> },
  { page: 'settings', label: 'Settings', detail: 'Scoring weights, thresholds & workspace mode', icon: <Settings size={15} /> },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  issues,
  history,
  mode,
  onClose,
  onNavigate,
  onSelectIssue,
  onNewAnalysis,
  onRefresh,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    const navMatches = NAV_ITEMS.filter(
      (n) => !q || `${n.label} ${n.detail}`.toLowerCase().includes(q)
    );
    for (const n of navMatches) {
      list.push({
        id: `nav-${n.page}`,
        group: 'Navigation',
        label: n.label,
        detail: n.detail,
        icon: n.icon,
        onRun: () => {
          onNavigate(n.page);
          onClose();
        },
      });
    }

    const actions: PaletteItem[] = [
      {
        id: 'act-new-review',
        group: 'Quick Actions',
        label: 'New Impact Analysis',
        detail: 'Look up any Jira issue key and trace downstream impact',
        icon: <Plus size={15} />,
        onRun: () => {
          onClose();
          onNewAnalysis();
        },
      },
      {
        id: 'act-refresh',
        group: 'Quick Actions',
        label: 'Refresh Workspace Data',
        detail: mode === 'demo' ? 'Reset sample snapshot timestamp' : 'Re-query Forge backend & integrations',
        icon: <RefreshCw size={15} />,
        onRun: () => {
          onClose();
          onRefresh();
        },
      },
    ];
    for (const act of actions) {
      if (!q || `${act.label} ${act.detail}`.toLowerCase().includes(q)) {
        list.push(act);
      }
    }

    // Merge real Jira issues + reviewed history keys without inventing records
    const seen = new Set<string>();
    const issueEntries: Array<{ key: string; summary: string; badge?: string }> = [];
    for (const item of history) {
      if (!seen.has(item.issueKey)) {
        seen.add(item.issueKey);
        issueEntries.push({
          key: item.issueKey,
          summary: item.issueSummary,
          badge: `${item.riskLevel} ${item.overallScore}`,
        });
      }
    }
    for (const issue of issues) {
      if (!seen.has(issue.key)) {
        seen.add(issue.key);
        issueEntries.push({
          key: issue.key,
          summary: issue.summary,
          badge: issue.priority,
        });
      }
    }

    const matchedIssues = issueEntries
      .filter((entry) => !q || `${entry.key} ${entry.summary}`.toLowerCase().includes(q))
      .slice(0, q ? 12 : 6);

    for (const entry of matchedIssues) {
      list.push({
        id: `issue-${entry.key}`,
        group: 'Jira Issues',
        label: entry.key,
        detail: entry.summary,
        badge: entry.badge,
        icon: <Network size={15} />,
        onRun: () => {
          onClose();
          onSelectIssue(entry.key);
        },
      });
    }

    return list;
  }, [history, issues, mode, onClose, onNavigate, onNewAnalysis, onRefresh, onSelectIssue, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const safeActive = Math.min(activeIndex, Math.max(0, items.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[safeActive]) {
      e.preventDefault();
      items[safeActive].onRun();
    }
  };

  const groups: PaletteItem['group'][] = ['Jira Issues', 'Navigation', 'Quick Actions'];

  return (
    <div
      className="rm-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div className="rm-cmd-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="rm-cmd-input-row">
          <Search size={16} color="var(--rm-emerald)" aria-hidden="true" />
          <input
            ref={inputRef}
            className="rm-cmd-input"
            placeholder="Jump to a view, search Jira issues, or run an action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands and Jira issues"
          />
          <button type="button" className="rm-kbd" onClick={onClose} aria-label="Close command palette">
            Esc
          </button>
        </div>

        <div className="rm-cmd-results">
          {items.length === 0 ? (
            <div className="rm-muted" style={{ padding: '20px 14px', textAlign: 'center', fontSize: 13.5 }}>
              No matching pages, Jira issues, or actions.
            </div>
          ) : (
            groups.map((groupName) => {
              const groupItems = items
                .map((item, idx) => ({ item, idx }))
                .filter(({ item }) => item.group === groupName);
              if (groupItems.length === 0) return null;
              return (
                <div key={groupName} style={{ marginBottom: 6 }}>
                  <div className="rm-cmd-group-label">{groupName}</div>
                  {groupItems.map(({ item, idx }) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`rm-cmd-item ${idx === safeActive ? 'selected' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.onRun}
                    >
                      <div className="rm-flex-center" style={{ gap: 10, minWidth: 0 }}>
                        <span style={{ color: 'var(--rm-emerald)', display: 'inline-flex', flexShrink: 0 }}>
                          {item.icon}
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div
                            className={item.group === 'Jira Issues' ? 'rm-mono' : undefined}
                            style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--rm-dark-text)' }}
                          >
                            {item.label}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--rm-dark-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: 420,
                            }}
                          >
                            {item.detail}
                          </div>
                        </div>
                      </div>
                      <div className="rm-flex-center" style={{ gap: 8, flexShrink: 0 }}>
                        {item.badge && (
                          <span className="rm-mono" style={{ fontSize: 11, color: 'var(--rm-dark-muted)' }}>
                            {item.badge}
                          </span>
                        )}
                        <ArrowRight size={13} color="var(--rm-dark-muted)" aria-hidden="true" />
                      </div>
                    </button>
                  ))}
                </div>
              );
            })
          )}
        </div>

        <div className="rm-cmd-footer">
          <span>{mode === 'demo' ? 'Sample workspace index' : 'Live workspace index'}</span>
          <span>↑↓ Navigate · Enter Select · Ctrl+K / / Toggle</span>
        </div>
      </div>
    </div>
  );
};
