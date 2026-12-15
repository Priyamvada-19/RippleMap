import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  GitBranch,
  Layers,
  Play,
  Rocket,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { RiskBadge } from '../../components/StatusBadge';
import { lookupLiveIssue } from '../../services/bridgeClient';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  DashboardPage,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
} from '../../types';

interface OverviewPageProps {
  mode: 'live' | 'demo';
  workspaceLabel: string;
  lastRefreshedAt?: string;
  integrations: IntegrationStatus[];
  issues: IssueSummaryItem[];
  issuesError?: string;
  history: AnalysisHistoryItem[];
  activity: ActivityEvent[];
  currentAnalysis: ImpactAnalysis | null;
  isLoading: boolean;
  onStartReview: (issueKey: string) => void;
  onExploreSample: () => void;
  onNavigate: (page: DashboardPage, opts?: { riskFilter?: 'attention' | 'all' }) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  mode,
  workspaceLabel,
  lastRefreshedAt,
  integrations,
  issues,
  issuesError,
  history,
  activity,
  currentAnalysis,
  isLoading,
  onStartReview,
  onExploreSample,
  onNavigate,
}) => {
  const [issueKeyInput, setIssueKeyInput] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [selectedExistingKey, setSelectedExistingKey] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [verifiedPreview, setVerifiedPreview] = useState<IssueSummaryItem | null>(null);
  const [isCheckingIssue, setIsCheckingIssue] = useState(false);

  // Table state for Section B
  const [tableSearch, setTableSearch] = useState('');
  const [tableRiskFilter, setTableRiskFilter] = useState<'ALL' | 'HIGH_CRIT'>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'score' | 'deps'>('date');
  const [sortAsc, setSortAsc] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  const jiraStatus = integrations.find((i) => i.id === 'jira');
  const jiraConnected = jiraStatus?.status === 'connected';
  const liveDataUnavailable = mode === 'live' && Boolean(issuesError) && !jiraConnected;

  const projects = useMemo(
    () => ['ALL', ...Array.from(new Set(issues.map((i) => i.projectKey)))],
    [issues]
  );

  const filteredSelectorIssues = useMemo(
    () =>
      issues.filter((i) => (projectFilter === 'ALL' ? true : i.projectKey === projectFilter)),
    [issues, projectFilter]
  );

  // Summary strip counts (strictly distinguish unavailable vs actual 0)
  const reviewsCompleted = liveDataUnavailable ? null : history.length;
  const dependenciesIdentified = liveDataUnavailable
    ? null
    : currentAnalysis
      ? currentAnalysis.nodes.filter((n) => n.id !== `issue:${currentAnalysis.rootIssue.key}`).length
      : history.reduce((sum, h) => sum + h.connectedEntities, 0);
  const teamsPotentiallyAffected = liveDataUnavailable
    ? null
    : currentAnalysis
      ? currentAnalysis.teams.length
      : history.reduce((max, h) => Math.max(max, h.affectedTeams), 0);
  const changesNeedingAttention = liveDataUnavailable
    ? null
    : history.filter((h) => h.riskLevel === 'High' || h.riskLevel === 'Critical').length;

  const attentionReviews = useMemo(
    () =>
      history.filter(
        (h) => h.riskLevel === 'High' || h.riskLevel === 'Critical'
      ),
    [history]
  );

  const sortedHistory = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const list = history.filter((h) => {
      if (tableRiskFilter === 'HIGH_CRIT' && h.riskLevel !== 'High' && h.riskLevel !== 'Critical') {
        return false;
      }
      if (q && !`${h.issueKey} ${h.issueSummary} ${h.projectKey}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'score') cmp = a.overallScore - b.overallScore;
      else if (sortBy === 'deps') cmp = a.connectedEntities - b.connectedEntities;
      else cmp = Date.parse(a.analyzedAt) - Date.parse(b.analyzedAt);
      return sortAsc ? cmp : -cmp;
    });
  }, [history, sortAsc, sortBy, tableRiskFilter, tableSearch]);

  const hotspots = useMemo(() => {
    if (!currentAnalysis) return [];
    return currentAnalysis.nodes
      .filter((n) => n.id !== `issue:${currentAnalysis.rootIssue.key}`)
      .sort((a, b) => b.riskScore - a.riskScore)
      .slice(0, 5);
  }, [currentAnalysis]);

  const handleReviewChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    setVerifiedPreview(null);

    const candidate = (issueKeyInput.trim() || selectedExistingKey).toUpperCase();
    if (!candidate) {
      setLookupError('Enter a Jira issue key or select an existing issue from the list.');
      return;
    }
    if (!/^[A-Z][A-Z0-9_]{0,19}-\d{1,7}$/.test(candidate)) {
      setLookupError(`"${candidate}" is not a valid Jira issue key format (example: PAY-104).`);
      return;
    }

    if (mode === 'demo') {
      const exists = issues.find((i) => i.key === candidate);
      if (!exists) {
        setLookupError(
          `Issue ${candidate} does not exist in the Demo Workspace. Select PAY-104, AUTH-42, CHK-218, or PLAT-89.`
        );
        return;
      }
      setVerifiedPreview(exists);
      onStartReview(exists.key);
      return;
    }

    setIsCheckingIssue(true);
    try {
      const realIssue = await lookupLiveIssue(candidate);
      setVerifiedPreview(realIssue);
      onStartReview(realIssue.key);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : `Unable to verify Jira issue ${candidate}.`
      );
    } finally {
      setIsCheckingIssue(false);
    }
  };

  const toggleSort = (col: 'date' | 'score' | 'deps') => {
    if (sortBy === col) setSortAsc((v) => !v);
    else {
      setSortBy(col);
      setSortAsc(false);
    }
  };

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Workspace Connection Strip */}
      <div
        className="rm-card-compact rm-flex-between"
        style={{ flexWrap: 'wrap', gap: 10, background: 'var(--rm-surface)' }}
      >
        <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 12 }}>
          <span style={{ fontSize: 12.5 }}>
            Workspace: <strong>{workspaceLabel}</strong>
          </span>
          <span className="rm-muted">·</span>
          <span className="rm-flex-center" style={{ fontSize: 12.5 }}>
            Jira:
            <span
              className={`rm-badge ${
                jiraConnected ? 'rm-badge-low' : 'rm-badge-medium'
              }`}
            >
              {jiraConnected ? 'Connected' : jiraStatus?.status === 'awaiting_authorization' ? 'Authorization required' : 'Unavailable'}
            </span>
          </span>
          <span className="rm-muted">·</span>
          <span className="rm-muted" style={{ fontSize: 12 }}>
            Last refresh:{' '}
            {lastRefreshedAt ? new Date(lastRefreshedAt).toLocaleString() : 'Not yet refreshed'}
          </span>
        </div>
        <span className={`rm-badge ${mode === 'live' ? 'rm-badge-low' : 'rm-badge-primary'}`}>
          {mode === 'live' ? 'Live Workspace' : 'Demo Workspace'}
        </span>
      </div>

      {/* Primary Action Area: Start with a change */}
      <section className="rm-card" aria-labelledby="rm-start-change-heading">
        <div className="rm-flex-between" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
          <div>
            <h2 id="rm-start-change-heading" className="rm-card-title" style={{ fontSize: 15 }}>
              Start with a change
            </h2>
            <div className="rm-muted" style={{ fontSize: 12.5 }}>
              Verify any Jira issue and trace its connected dependencies, teams, Confluence docs, and operational risks.
            </div>
          </div>
          <div className="rm-flex-center" style={{ gap: 8 }}>
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={() => onNavigate('readiness')}
            >
              <Rocket size={13} />
              Release Readiness
            </button>
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={onExploreSample}
            >
              <Play size={13} />
              Explore sample scenario
            </button>
          </div>
        </div>

        <form
          onSubmit={handleReviewChangeSubmit}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(170px, 220px) 150px minmax(220px, 1fr) auto',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <input
            className="rm-input rm-mono"
            placeholder="Issue key (e.g. PAY-104)"
            value={issueKeyInput}
            onChange={(e) => {
              setIssueKeyInput(e.target.value.toUpperCase());
              setLookupError(null);
            }}
            aria-label="Jira issue key input"
          />

          <select
            className="rm-select"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value);
              setSelectedExistingKey('');
            }}
            aria-label="Filter selector by project"
          >
            {projects.map((p) => (
              <option key={p} value={p}>
                {p === 'ALL' ? 'All Projects' : p}
              </option>
            ))}
          </select>

          <select
            className="rm-select"
            value={selectedExistingKey}
            onChange={(e) => {
              setSelectedExistingKey(e.target.value);
              setIssueKeyInput(e.target.value);
              setLookupError(null);
            }}
            aria-label="Select existing Jira issue"
          >
            <option value="">
              {filteredSelectorIssues.length > 0
                ? 'Or select an existing workspace issue...'
                : 'No workspace issues listed'}
            </option>
            {filteredSelectorIssues.map((i) => (
              <option key={i.key} value={i.key}>
                {i.key} — {i.summary.slice(0, 62)}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="rm-btn rm-btn-primary"
            disabled={isCheckingIssue || isLoading}
          >
            {isCheckingIssue ? 'Verifying...' : 'Review change'}
            <ArrowRight size={14} />
          </button>
        </form>

        {lookupError && (
          <div className="rm-alert rm-alert-error" style={{ marginTop: 10 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{lookupError}</span>
          </div>
        )}

        {verifiedPreview && (
          <div className="rm-alert rm-alert-success" style={{ marginTop: 10 }}>
            <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Verified <strong className="rm-mono">{verifiedPreview.key}</strong> ({verifiedPreview.status} · {verifiedPreview.priority}): {verifiedPreview.summary}
            </span>
          </div>
        )}
      </section>

      {/* Compact Clickable Workspace Summary Strip */}
      <section className="rm-summary-strip" aria-label="Workspace summary metrics">
        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => onNavigate('activity')}
        >
          <span className="rm-stat-label">Impact reviews completed</span>
          <span className="rm-stat-value">
            {reviewsCompleted === null ? 'Unavailable' : reviewsCompleted}
          </span>
          <span className="rm-stat-foot">View review history</span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => onNavigate('explorer')}
        >
          <span className="rm-stat-label">Dependencies identified</span>
          <span className="rm-stat-value">
            {dependenciesIdentified === null ? 'Unavailable' : dependenciesIdentified}
          </span>
          <span className="rm-stat-foot">
            {currentAnalysis ? `On ${currentAnalysis.rootIssue.key}` : 'Open Impact Explorer'}
          </span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => onNavigate('risk')}
        >
          <span className="rm-stat-label">Teams potentially affected</span>
          <span className="rm-stat-value">
            {teamsPotentiallyAffected === null ? 'Unavailable' : teamsPotentiallyAffected}
          </span>
          <span className="rm-stat-foot">Jira & Teamwork Graph</span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => onNavigate('risk', { riskFilter: 'attention' })}
        >
          <span className="rm-stat-label">Changes requiring attention</span>
          <span
            className="rm-stat-value"
            style={{
              color:
                changesNeedingAttention && changesNeedingAttention > 0
                  ? 'var(--rm-danger)'
                  : 'var(--rm-text)',
            }}
          >
            {changesNeedingAttention === null ? 'Unavailable' : changesNeedingAttention}
          </span>
          <span className="rm-stat-foot">High or Critical severity</span>
        </button>
      </section>

      {/* First-Time Live Onboarding State when 0 stored reviews exist */}
      {mode === 'live' && history.length === 0 ? (
        <section className="rm-card" style={{ padding: 20 }}>
          <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700 }}>
            Your workspace is connected. Start your first impact review.
          </h2>
          <p className="rm-muted" style={{ margin: '0 0 16px', fontSize: 13 }}>
            No live impact reviews have been saved in this workspace yet. RippleMap never fabricates live statistics.
          </p>
          <div className="rm-grid-3">
            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 650 }}>
                <Search size={15} color="var(--rm-primary)" />
                <span>1. Review a Jira issue</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Enter any issue key in &ldquo;Start with a change&rdquo; above to map its links, components, docs, and team exposure.
              </div>
            </div>

            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 650 }}>
                <Compass size={15} color="var(--rm-primary)" />
                <span>2. Explore a sample organization</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Launch the guided PAY-104 walkthrough across PAYMENTS, AUTH, CHECKOUT, and PLATFORM.
              </div>
              <button type="button" className="rm-btn rm-btn-sm" onClick={onExploreSample}>
                Enter Demo Mode
              </button>
            </div>

            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 650 }}>
                <BookOpen size={15} color="var(--rm-primary)" />
                <span>3. How RippleMap maps dependencies</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Combines verified Jira links, Confluence CQL search, Teamwork Graph curated queries, and deterministic risk scoring.
              </div>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => setShowHowItWorks((v) => !v)}
              >
                {showHowItWorks ? 'Hide details' : 'View methodology'}
              </button>
            </div>
          </div>

          {showHowItWorks && (
            <div className="rm-alert rm-alert-info" style={{ marginTop: 12 }}>
              <div>
                <strong>Evidence-first mapping:</strong> Explicit Jira issue links and Teamwork Graph edges are shown as solid verified lines. Shared component or release overlaps without explicit links are clearly separated as dashed unverified inferences.
              </div>
            </div>
          )}
        </section>
      ) : (
        <>
          {/* SECTION A & SECTION C */}
          <div className="rm-grid-2">
            {/* SECTION A — Reviews needing attention */}
            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-card-title">
                  <ShieldAlert size={15} color="var(--rm-danger)" /> Reviews needing attention
                </h2>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onNavigate('risk')}
                >
                  Open Risk & Dependencies
                </button>
              </div>
              {attentionReviews.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No High or Critical impact reviews in current history.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {attentionReviews.slice(0, 4).map((item) => (
                    <div key={item.analysisId} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                        <div className="rm-flex-center">
                          <span className="rm-mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                            {item.issueKey}
                          </span>
                          <span className="rm-badge rm-badge-neutral">{item.projectKey}</span>
                        </div>
                        <RiskBadge level={item.riskLevel} score={item.overallScore} />
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 500, marginBottom: 6 }}>
                        {item.issueSummary}
                      </div>
                      <div className="rm-flex-between">
                        <span className="rm-muted" style={{ fontSize: 11.5 }}>
                          {item.connectedEntities} affected entities · Reviewed{' '}
                          {new Date(item.analyzedAt).toLocaleDateString()}
                        </span>
                        <button
                          type="button"
                          className="rm-btn rm-btn-sm"
                          onClick={() => onStartReview(item.issueKey)}
                        >
                          Open review
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* SECTION C — Dependency hotspots */}
            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-card-title">
                  <GitBranch size={15} color="var(--rm-primary)" /> Dependency hotspots
                  {currentAnalysis ? ` (${currentAnalysis.rootIssue.key})` : ''}
                </h2>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onNavigate('explorer')}
                >
                  Open Graph
                </button>
              </div>
              {hotspots.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  Select or review an issue to surface its highest-risk connected dependencies.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {hotspots.map((node) => (
                    <div
                      key={node.id}
                      className="rm-issue-row"
                      onClick={() => onNavigate('explorer')}
                    >
                      <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                        <div className="rm-flex-center">
                          <strong style={{ fontSize: 12.5 }}>{node.key}</strong>
                          <span className="rm-badge rm-badge-neutral">
                            {node.entityType.replace('_', ' ')}
                          </span>
                        </div>
                        <RiskBadge level={node.riskLevel} score={node.riskScore} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                        {node.impactExplanation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* SECTION B — Recent impact reviews table */}
          <section className="rm-card">
            <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
              <h2 className="rm-card-title">
                <Layers size={15} /> Recent impact reviews
              </h2>
              <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
                <input
                  className="rm-input"
                  style={{ width: 200 }}
                  placeholder="Filter reviews..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  aria-label="Filter recent impact reviews"
                />
                <select
                  className="rm-select"
                  style={{ width: 155 }}
                  value={tableRiskFilter}
                  onChange={(e) => setTableRiskFilter(e.target.value as 'ALL' | 'HIGH_CRIT')}
                  aria-label="Filter reviews by risk level"
                >
                  <option value="ALL">All severities</option>
                  <option value="HIGH_CRIT">High & Critical only</option>
                </select>
              </div>
            </div>

            {sortedHistory.length === 0 ? (
              <div className="rm-muted" style={{ padding: '12px 0' }}>
                No impact reviews match the current filter.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="rm-table">
                  <thead>
                    <tr>
                      <th>Issue</th>
                      <th>Change</th>
                      <th>
                        <button type="button" onClick={() => toggleSort('score')}>
                          Risk <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>
                        <button type="button" onClick={() => toggleSort('deps')}>
                          Dependencies <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>Affected teams</th>
                      <th>
                        <button type="button" onClick={() => toggleSort('date')}>
                          Reviewed at <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedHistory.map((item) => (
                      <tr key={item.analysisId}>
                        <td>
                          <span className="rm-mono" style={{ fontWeight: 700 }}>
                            {item.issueKey}
                          </span>
                          <div className="rm-muted" style={{ fontSize: 11 }}>
                            {item.projectKey}
                          </div>
                        </td>
                        <td style={{ maxWidth: 360 }}>{item.issueSummary}</td>
                        <td>
                          <RiskBadge level={item.riskLevel} score={item.overallScore} />
                        </td>
                        <td>{item.connectedEntities}</td>
                        <td>{item.affectedTeams}</td>
                        <td className="rm-muted" style={{ whiteSpace: 'nowrap' }}>
                          {new Date(item.analyzedAt).toLocaleString()}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() => onStartReview(item.issueKey)}
                          >
                            View details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* SECTION D — Recent organizational activity */}
          <section className="rm-card">
            <div className="rm-card-header">
              <h2 className="rm-card-title">Recent organizational activity</h2>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => onNavigate('activity')}
              >
                View full timeline
              </button>
            </div>
            {activity.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12.5 }}>
                No recorded activity yet.
              </div>
            ) : (
              <div className="rm-list-stack" style={{ gap: 8 }}>
                {activity.slice(0, 5).map((ev) => (
                  <div
                    key={ev.id}
                    className="rm-flex-between"
                    style={{
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--rm-border)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div className="rm-flex-center">
                        <strong style={{ fontSize: 12.5 }}>{ev.title}</strong>
                        <span className="rm-badge rm-badge-neutral">
                          {ev.type === 'task_created' ? 'Jira Task Created' : ev.type.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12 }}>{ev.detail}</div>
                    </div>
                    <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
