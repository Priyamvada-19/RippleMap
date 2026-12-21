import React, { useMemo, useState } from 'react';
import { Activity, CheckCircle2, ExternalLink, Search } from 'lucide-react';
import { RiskBadge } from '../../components/StatusBadge';
import { openAtlassianUrl } from '../../services/bridgeClient';
import type { ActivityEvent, AnalysisHistoryItem } from '../../types';

interface ActivityPageProps {
  activity: ActivityEvent[];
  history: AnalysisHistoryItem[];
  onInspectIssue: (issueKey: string) => void;
}

export const ActivityPage: React.FC<ActivityPageProps> = ({
  activity,
  history,
  onInspectIssue,
}) => {
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ActivityEvent['type']>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | '24H' | '7D' | '30D'>('ALL');

  const projects = useMemo(() => {
    const keys = new Set<string>(history.map((h) => h.projectKey));
    for (const ev of activity) {
      const prefix = ev.issueKey.split('-')[0];
      if (prefix) keys.add(prefix);
    }
    return ['ALL', ...Array.from(keys)];
  }, [activity, history]);

  const filteredActivity = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const maxAgeMs =
      dateFilter === '24H'
        ? 86400000
        : dateFilter === '7D'
          ? 7 * 86400000
          : dateFilter === '30D'
            ? 30 * 86400000
            : Infinity;

    return activity.filter((ev) => {
      if (categoryFilter !== 'ALL' && ev.type !== categoryFilter) return false;
      if (projectFilter !== 'ALL') {
        const matchedHist = history.find((h) => h.issueKey === ev.issueKey);
        const proj = matchedHist?.projectKey || ev.issueKey.split('-')[0];
        if (proj !== projectFilter) return false;
      }
      if (maxAgeMs !== Infinity) {
        const ts = Date.parse(ev.timestamp);
        if (!Number.isNaN(ts) && now - ts > maxAgeMs) return false;
      }
      if (q && !`${ev.title} ${ev.detail} ${ev.issueKey} ${ev.createdIssueKey || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activity, categoryFilter, dateFilter, history, projectFilter, search]);

  const createdTasks = filteredActivity.filter((a) => a.type === 'task_created');

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Filter Bar */}
      <section className="rm-card-compact" aria-label="Activity filters">
        <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--rm-muted)' }} />
            <input
              className="rm-input"
              style={{ paddingLeft: 28 }}
              placeholder="Search timeline by issue, summary, or task..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="rm-select"
            style={{ width: 150 }}
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
            aria-label="Filter by date"
          >
            <option value="ALL">All dates</option>
            <option value="24H">Last 24 hours</option>
            <option value="7D">Last 7 days</option>
            <option value="30D">Last 30 days</option>
          </select>
          <select
            className="rm-select"
            style={{ width: 150 }}
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
          >
            {projects.map((p) => (
              <option key={p} value={p}>
                {p === 'ALL' ? 'All Projects' : p}
              </option>
            ))}
          </select>
          <select
            className="rm-select"
            style={{ width: 185 }}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
            aria-label="Filter by event category"
          >
            <option value="ALL">All event types</option>
            <option value="analysis_run">Impact Reviews (Read-only)</option>
            <option value="risk_detected">Risk Assessments</option>
            <option value="recommendation_generated">Recommendations</option>
            <option value="task_created">Jira Tasks Created (Write)</option>
          </select>
        </div>
      </section>

      <div className="rm-grid-2">
        <section className="rm-card">
          <div className="rm-card-header">
            <h2 className="rm-editorial-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={17} color="var(--rm-primary)" /> Engineering Intelligence Timeline ({filteredActivity.length})
            </h2>
          </div>
          {filteredActivity.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12.5 }}>
              No timeline events match the active filters.
            </div>
          ) : (
            <div className="rm-list-stack" style={{ gap: 9 }}>
              {filteredActivity.map((ev) => {
                const isWrite = ev.type === 'task_created';
                return (
                  <div key={ev.id} className="rm-card-compact">
                    <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: 14, fontWeight: 600 }}>{ev.title}</strong>
                      <span className={`rm-badge rm-mono ${isWrite ? 'rm-badge-low' : 'rm-badge-primary'}`}>
                        {isWrite ? 'Executed Jira Write' : ev.type.replace('_', ' ')}
                      </span>
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--rm-text-secondary)', marginBottom: 8 }}>
                      {ev.detail}
                    </div>
                    <div className="rm-flex-between" style={{ flexWrap: 'wrap' }}>
                      <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
                        {new Date(ev.timestamp).toLocaleString()}
                      </span>
                      <div className="rm-flex-center">
                        {ev.createdIssueUrl && (
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() => openAtlassianUrl(ev.createdIssueUrl, ev.createdIssueKey)}
                          >
                            <ExternalLink size={12} /> {ev.createdIssueKey}
                          </button>
                        )}
                        <button
                          type="button"
                          className="rm-btn rm-btn-sm"
                          onClick={() => onInspectIssue(ev.issueKey)}
                        >
                          Inspect {ev.issueKey}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rm-card">
          <div className="rm-card-header">
            <h2 className="rm-editorial-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircle2 size={17} color="var(--rm-success)" /> Confirmed Jira Tasks ({createdTasks.length})
            </h2>
          </div>
          {createdTasks.length === 0 ? (
            <div className="rm-muted" style={{ marginBottom: 18, fontSize: 12.5 }}>
              No Jira tasks have been created in this filter view. Create tasks with explicit confirmation inside Impact Explorer.
            </div>
          ) : (
            <div className="rm-list-stack" style={{ gap: 8, marginBottom: 18 }}>
              {createdTasks.map((t) => (
                <div key={t.id} className="rm-card-compact">
                  <div className="rm-flex-between">
                    <strong>{t.createdIssueKey || t.title}</strong>
                    <span className={`rm-badge ${t.mode === 'live' ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                      {t.mode === 'live' ? 'LIVE JIRA WRITE' : 'DEMO SIMULATION'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>{t.detail}</div>
                  {t.createdIssueUrl && (
                    <button
                      type="button"
                      className="rm-btn rm-btn-ghost rm-btn-sm"
                      style={{ padding: '3px 0', marginTop: 4 }}
                      onClick={() => openAtlassianUrl(t.createdIssueUrl)}
                    >
                      <ExternalLink size={12} /> Open in Jira
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="rm-card-header" style={{ marginTop: 8 }}>
            <h3 className="rm-card-title">Stored Review History ({history.length})</h3>
          </div>
          {history.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12.5 }}>
              No review history stored yet.
            </div>
          ) : (
            <table className="rm-table">
              <thead>
                <tr>
                  <th>Issue</th>
                  <th>Severity</th>
                  <th>Reviewed at</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.analysisId}>
                    <td>
                      <button
                        type="button"
                        className="rm-btn rm-btn-ghost rm-btn-sm rm-mono"
                        style={{ padding: 0 }}
                        onClick={() => onInspectIssue(h.issueKey)}
                      >
                        {h.issueKey}
                      </button>
                    </td>
                    <td>
                      <RiskBadge level={h.riskLevel} score={h.overallScore} />
                    </td>
                    <td className="rm-muted" style={{ fontSize: 11.5 }}>
                      {new Date(h.analyzedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </div>
  );
};
