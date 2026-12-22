import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Play,
  Rocket,
  Search,
} from 'lucide-react';
import { RippleMark } from '../../components/RippleMark';
import { RiskBadge } from '../../components/StatusBadge';
import { lookupLiveIssue } from '../../services/bridgeClient';
import {
  resolveHeroStatusCopy,
  type AppRuntimeState,
} from '../../services/environmentState';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeReviewPassport,
  DashboardPage,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  ReleaseReadinessReport,
} from '../../types';

interface OverviewPageProps {
  mode: 'live' | 'demo';
  runtimeState?: AppRuntimeState;
  workspaceLabel: string;
  lastRefreshedAt?: string;
  integrations: IntegrationStatus[];
  issues: IssueSummaryItem[];
  issuesError?: string;
  history: AnalysisHistoryItem[];
  activity: ActivityEvent[];
  currentAnalysis: ImpactAnalysis | null;
  releaseReport?: ReleaseReadinessReport | null;
  passports?: ChangeReviewPassport[];
  pendingWatchAlerts?: number;
  isLoading: boolean;
  onStartReview: (issueKey: string) => void;
  onExploreSample: () => void;
  onNavigate: (page: DashboardPage, opts?: { riskFilter?: 'attention' | 'all' }) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  mode,
  runtimeState,
  workspaceLabel,
  lastRefreshedAt,
  integrations,
  issues,
  issuesError,
  history,
  activity,
  currentAnalysis,
  releaseReport,
  passports = [],
  pendingWatchAlerts = 0,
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

  const [tableSearch, setTableSearch] = useState('');
  const [tableRiskFilter, setTableRiskFilter] = useState<'ALL' | 'HIGH_CRIT'>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'score' | 'deps'>('score');
  const [sortAsc, setSortAsc] = useState(false);
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  const jiraStatus = integrations.find((i) => i.id === 'jira');
  const effectiveRuntime: AppRuntimeState =
    runtimeState ?? (mode === 'live' ? 'forge_live' : 'local_preview');
  const heroStatus = resolveHeroStatusCopy({
    runtimeState: effectiveRuntime,
    mode,
    jiraStatus: jiraStatus?.status,
  });
  const jiraConnected = heroStatus.isJiraConnected;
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

  // Strictly real, non-fabricated engineering signals
  const activeChangesCount = liveDataUnavailable ? null : Math.max(issues.length, history.length);
  const riskyChangesCount = liveDataUnavailable
    ? null
    : history.filter((h) => h.riskLevel === 'High' || h.riskLevel === 'Critical').length;

  const affectedReleasesSet = useMemo(() => {
    const rels = new Set<string>();
    if (releaseReport?.releaseName) rels.add(releaseReport.releaseName);
    if (currentAnalysis) {
      currentAnalysis.rootIssue.fixVersions.forEach((v) => v && rels.add(v));
    }
    return Array.from(rels);
  }, [currentAnalysis, releaseReport]);

  const affectedReleasesCount = liveDataUnavailable ? null : affectedReleasesSet.length;

  const unresolvedBlockersCount = liveDataUnavailable
    ? null
    : releaseReport
      ? releaseReport.blockingConditions.length
      : currentAnalysis
        ? currentAnalysis.edges.filter(
            (e) => e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY'
          ).length
        : 0;

  const updatedDependenciesCount = liveDataUnavailable
    ? null
    : currentAnalysis
      ? currentAnalysis.nodes.filter((n) => n.id !== `issue:${currentAnalysis.rootIssue.key}`).length
      : history.reduce((sum, h) => sum + h.connectedEntities, 0);

  const passportStatusByIssue = useMemo(() => {
    const map = new Map<string, ChangeReviewPassport>();
    for (const p of passports) {
      const existing = map.get(p.issueKey);
      if (!existing || Date.parse(p.updatedAt) > Date.parse(existing.updatedAt)) {
        map.set(p.issueKey, p);
      }
    }
    return map;
  }, [passports]);

  const sortedChanges = useMemo(() => {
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
      .slice(0, 4);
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
          `Issue ${candidate} does not exist in the Demo Workspace. Select ${issues.map((i) => i.key).join(', ')}.`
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

  const decisionLabelForIssue = (issueKey: string): string => {
    const p = passportStatusByIssue.get(issueKey);
    if (!p) return 'No passport';
    if (p.requiresReassessment) return 'Reassessment due';
    switch (p.workflowStatus) {
      case 'APPROVED':
        return 'Approved';
      case 'VERIFIED':
        return 'Verified';
      case 'CHANGES_REQUESTED':
        return 'Changes requested';
      case 'IN_REVIEW':
        return 'In review';
      default:
        return 'Draft';
    }
  };

  // Real-data orbital points for the hero ripple visualization (no fabricated nodes)
  const heroRippleNodes = useMemo(() => {
    if (!currentAnalysis) return [];
    const rootId = `issue:${currentAnalysis.rootIssue.key}`;
    const others = currentAnalysis.nodes.filter((n) => n.id !== rootId).slice(0, 12);
    const direct = others.filter((n) => n.tier === 'direct');
    const outer = others.filter((n) => n.tier !== 'direct');
    const points: Array<{
      id: string;
      x: number;
      y: number;
      color: string;
      tier: 'direct' | 'outer';
      key: string;
    }> = [];
    const colorFor = (lvl: string) =>
      lvl === 'Critical'
        ? '#EF766E'
        : lvl === 'High'
          ? '#E77D69'
          : lvl === 'Medium'
            ? '#E7AC68'
            : '#57C5A0';

    direct.forEach((n, idx) => {
      const a = (idx / Math.max(1, direct.length)) * Math.PI * 2 - Math.PI / 2;
      points.push({
        id: n.id,
        x: 130 + Math.cos(a) * 52,
        y: 100 + Math.sin(a) * 52,
        color: colorFor(n.riskLevel),
        tier: 'direct',
        key: n.key,
      });
    });
    outer.forEach((n, idx) => {
      const a = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 4;
      points.push({
        id: n.id,
        x: 130 + Math.cos(a) * 86,
        y: 100 + Math.sin(a) * 82,
        color: colorFor(n.riskLevel),
        tier: 'outer',
        key: n.key,
      });
    });
    return points;
  }, [currentAnalysis]);

  const riskyBarPct =
    activeChangesCount && activeChangesCount > 0 && riskyChangesCount !== null
      ? Math.min(100, Math.round((riskyChangesCount / activeChangesCount) * 100))
      : 0;
  const reviewedBarPct =
    activeChangesCount && activeChangesCount > 0
      ? Math.min(100, Math.round((history.length / activeChangesCount) * 100))
      : 0;
  const blockersBarPct =
    unresolvedBlockersCount && unresolvedBlockersCount > 0
      ? Math.min(100, unresolvedBlockersCount * 20)
      : 0;
  const releaseBarPct =
    affectedReleasesCount && affectedReleasesCount > 0
      ? Math.min(100, affectedReleasesCount * 33)
      : 0;
  const depsBarPct =
    updatedDependenciesCount && updatedDependenciesCount > 0
      ? Math.min(100, Math.round((updatedDependenciesCount / 20) * 100))
      : 0;

  return (
    <div className="rm-list-stack" style={{ gap: 20 }}>
      {/* Observatory Glass Hero Masthead */}
      <section className="rm-glass-hero" aria-labelledby="rm-desk-masthead">
        <div className="rm-hero-grid">
          <div className="rm-list-stack" style={{ gap: 14, minWidth: 0 }}>
            <div className="rm-section-kicker" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 7 }}>
              <span
                className="rm-status-dot"
                style={{
                  background:
                    heroStatus.tone === 'connected'
                      ? 'var(--rm-success)'
                      : heroStatus.tone === 'danger'
                        ? 'var(--rm-danger)'
                        : heroStatus.tone === 'warning'
                          ? 'var(--rm-warning)'
                          : 'var(--rm-turquoise)',
                  boxShadow:
                    heroStatus.tone === 'connected'
                      ? '0 0 8px rgba(87, 197, 160, 0.7)'
                      : heroStatus.tone === 'danger'
                        ? '0 0 8px rgba(239, 118, 110, 0.65)'
                        : '0 0 8px rgba(101, 207, 203, 0.55)',
                }}
              />
              {effectiveRuntime === 'local_preview' || mode === 'demo' ? (
                <span style={{ color: 'var(--rm-text-secondary)', fontWeight: 600 }}>
                  {heroStatus.text}
                </span>
              ) : (
                <>
                  <span>{workspaceLabel}</span>
                  <span>·</span>
                  <strong
                    style={{
                      color:
                        heroStatus.tone === 'connected'
                          ? 'var(--rm-success)'
                          : heroStatus.tone === 'danger'
                            ? 'var(--rm-danger)'
                            : 'var(--rm-warning)',
                      fontWeight: 600,
                    }}
                  >
                    {heroStatus.text}
                  </strong>
                </>
              )}
              {lastRefreshedAt && (
                <>
                  <span>·</span>
                  <span>
                    {mode === 'demo' ? 'Sample snapshot' : 'Updated'}{' '}
                    {new Date(lastRefreshedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </>
              )}
              {pendingWatchAlerts > 0 && (
                <>
                  <span>·</span>
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--rm-persimmon)',
                      font: 'inherit',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                    onClick={() => onNavigate('change-watch')}
                  >
                    {pendingWatchAlerts} unread watch alert{pendingWatchAlerts === 1 ? '' : 's'}
                  </button>
                </>
              )}
            </div>

            <h2
              id="rm-desk-masthead"
              className="rm-editorial-heading"
              style={{
                fontSize: 'clamp(1.85rem, 2vw + 1.05rem, 2.55rem)',
                lineHeight: 1.08,
                maxWidth: '28ch',
              }}
            >
              What changed, what it affects, and whether your release is <em>safe to ship</em>.
            </h2>

            <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="rm-btn rm-btn-primary"
                onClick={() => onNavigate('explorer')}
              >
                <Compass size={14} />
                <span>Open Impact Explorer</span>
              </button>
              <button
                type="button"
                className="rm-btn"
                onClick={() => onNavigate('readiness')}
              >
                <Rocket size={14} />
                <span>Release Readiness</span>
              </button>
              <button
                type="button"
                className="rm-btn rm-btn-ghost"
                onClick={onExploreSample}
              >
                <Play size={13} />
                <span>Explore PAY-104 sample</span>
              </button>
            </div>

            <form
              onSubmit={handleReviewChangeSubmit}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(145px, 185px) 124px minmax(170px, 1fr) auto',
                gap: 8,
                alignItems: 'center',
                paddingTop: 6,
                borderTop: '1px solid rgba(255, 255, 255, 0.085)',
              }}
            >
              <input
                className="rm-input rm-mono"
                placeholder="Key (e.g. PAY-104)"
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
                    ? 'Or pick a workspace issue...'
                    : 'No workspace issues listed'}
                </option>
                {filteredSelectorIssues.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.key} — {i.summary.slice(0, 54)}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                className="rm-btn"
                disabled={isCheckingIssue || isLoading}
              >
                <span>{isCheckingIssue ? 'Verifying...' : 'Inspect'}</span>
                <ArrowRight size={14} />
              </button>
            </form>

            {lookupError && (
              <div className="rm-alert rm-alert-error">
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{lookupError}</span>
              </div>
            )}

            {verifiedPreview && (
              <div className="rm-alert rm-alert-success">
                <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  Verified <strong className="rm-mono">{verifiedPreview.key}</strong> ({verifiedPreview.status} · {verifiedPreview.priority}): {verifiedPreview.summary}
                </span>
              </div>
            )}
          </div>

          {/* Right Observatory Ripple Visual — strictly real data */}
          <div
            className="rm-hero-visual"
            style={{ flexDirection: 'column', padding: '14px 16px', gap: 6, cursor: currentAnalysis ? 'pointer' : 'default' }}
            onClick={() => currentAnalysis && onNavigate('explorer')}
            role={currentAnalysis ? 'button' : undefined}
            tabIndex={currentAnalysis ? 0 : undefined}
            onKeyDown={(e) => {
              if (currentAnalysis && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onNavigate('explorer');
              }
            }}
            aria-label={currentAnalysis ? `Open dependency graph for ${currentAnalysis.rootIssue.key}` : undefined}
          >
            {currentAnalysis ? (
              <svg width="100%" height="196" viewBox="0 0 260 200" aria-hidden="true">
                <circle cx="130" cy="100" r="88" fill="none" stroke="rgba(160,172,166,0.16)" strokeWidth="1" strokeDasharray="3 5" />
                <circle cx="130" cy="100" r="54" fill="none" stroke="rgba(101,207,203,0.28)" strokeWidth="1.1" strokeDasharray="2 4" />
                <circle cx="130" cy="100" r="24" fill="rgba(87,197,160,0.12)" stroke="rgba(87,197,160,0.5)" strokeWidth="1.2" />
                {heroRippleNodes.map((pt) => (
                  <g key={pt.id}>
                    <line
                      x1="130"
                      y1="100"
                      x2={pt.x}
                      y2={pt.y}
                      stroke={pt.color}
                      strokeOpacity={pt.tier === 'direct' ? 0.36 : 0.2}
                      strokeWidth="1"
                      strokeDasharray={pt.tier === 'outer' ? '2 3' : undefined}
                    />
                    <circle cx={pt.x} cy={pt.y} r={pt.tier === 'direct' ? 4.8 : 3.6} fill={pt.color} fillOpacity="0.92" />
                  </g>
                ))}
                <circle cx="130" cy="100" r="8" fill="#57C5A0" />
                <circle cx="130" cy="100" r="3.2" fill="#F1F0E9" />
              </svg>
            ) : (
              <div style={{ padding: '26px 0' }}>
                <RippleMark size={86} animated />
              </div>
            )}
            <div className="rm-mono" style={{ fontSize: 10.5, color: 'var(--rm-muted)', textAlign: 'center', letterSpacing: '0.04em' }}>
              {currentAnalysis
                ? `${currentAnalysis.rootIssue.key} · ${currentAnalysis.nodes.length - 1} connected · risk ${currentAnalysis.risk.overallScore}/100`
                : 'OBSERVATORY READY · SELECT AN ISSUE'}
            </div>
          </div>
        </div>
      </section>

      {/* Hairline-Divided Glass Signal Strip with Contextual Signal Bars (Real Data Only) */}
      <section className="rm-signal-strip" aria-label="Engineering signals">
        <button
          type="button"
          className="rm-signal-item"
          onClick={() => onNavigate('explorer')}
        >
          <span className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-turquoise)' }} />
            Active changes
          </span>
          <span className="rm-stat-value">
            {activeChangesCount === null ? '—' : activeChangesCount}
          </span>
          <span className="rm-stat-foot">
            {liveDataUnavailable ? 'Jira unavailable' : `${history.length} reviewed`}
          </span>
          <span className="rm-stat-bar">
            <span className="rm-stat-bar-fill" style={{ width: `${reviewedBarPct}%`, background: 'var(--rm-turquoise)' }} />
          </span>
        </button>

        <button
          type="button"
          className="rm-signal-item"
          onClick={() => onNavigate('risk', { riskFilter: 'attention' })}
        >
          <span className="rm-stat-label">
            <span
              className="rm-stat-dot"
              style={{ background: riskyChangesCount && riskyChangesCount > 0 ? 'var(--rm-danger)' : 'var(--rm-success)' }}
            />
            Risky changes
          </span>
          <span
            className="rm-stat-value"
            style={{
              color: riskyChangesCount && riskyChangesCount > 0 ? 'var(--rm-danger)' : undefined,
            }}
          >
            {riskyChangesCount === null ? '—' : riskyChangesCount}
          </span>
          <span className="rm-stat-foot">High or Critical score</span>
          <span className="rm-stat-bar">
            <span
              className="rm-stat-bar-fill"
              style={{
                width: `${riskyBarPct}%`,
                background: riskyChangesCount && riskyChangesCount > 0 ? 'var(--rm-danger)' : 'var(--rm-success)',
              }}
            />
          </span>
        </button>

        <button
          type="button"
          className="rm-signal-item"
          onClick={() => onNavigate('readiness')}
        >
          <span className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-warning)' }} />
            Affected releases
          </span>
          <span className="rm-stat-value">
            {affectedReleasesCount === null ? '—' : affectedReleasesCount}
          </span>
          <span className="rm-stat-foot">
            {affectedReleasesSet[0] ? affectedReleasesSet[0] : 'No version scoped'}
          </span>
          <span className="rm-stat-bar">
            <span className="rm-stat-bar-fill" style={{ width: `${releaseBarPct}%`, background: 'var(--rm-warning)' }} />
          </span>
        </button>

        <button
          type="button"
          className="rm-signal-item"
          onClick={() => onNavigate(releaseReport ? 'readiness' : 'risk')}
        >
          <span className="rm-stat-label">
            <span
              className="rm-stat-dot"
              style={{
                background:
                  unresolvedBlockersCount && unresolvedBlockersCount > 0
                    ? 'var(--rm-high)'
                    : 'var(--rm-success)',
              }}
            />
            Unresolved blockers
          </span>
          <span
            className="rm-stat-value"
            style={{
              color:
                unresolvedBlockersCount && unresolvedBlockersCount > 0
                  ? 'var(--rm-high)'
                  : undefined,
            }}
          >
            {unresolvedBlockersCount === null ? '—' : unresolvedBlockersCount}
          </span>
          <span className="rm-stat-foot">
            {releaseReport
              ? `In ${releaseReport.projectKey} readiness`
              : currentAnalysis
                ? `Blocking links on ${currentAnalysis.rootIssue.key}`
                : 'No active review'}
          </span>
          <span className="rm-stat-bar">
            <span
              className="rm-stat-bar-fill"
              style={{
                width: `${blockersBarPct}%`,
                background:
                  unresolvedBlockersCount && unresolvedBlockersCount > 0
                    ? 'var(--rm-high)'
                    : 'var(--rm-success)',
              }}
            />
          </span>
        </button>

        <button
          type="button"
          className="rm-signal-item"
          onClick={() => onNavigate('explorer')}
        >
          <span className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-primary)' }} />
            Mapped dependencies
          </span>
          <span className="rm-stat-value">
            {updatedDependenciesCount === null ? '—' : updatedDependenciesCount}
          </span>
          <span className="rm-stat-foot">
            {currentAnalysis ? `Connected to ${currentAnalysis.rootIssue.key}` : 'Total reviewed'}
          </span>
          <span className="rm-stat-bar">
            <span className="rm-stat-bar-fill" style={{ width: `${depsBarPct}%`, background: 'var(--rm-primary)' }} />
          </span>
        </button>
      </section>

      {/* First-Time Live Onboarding */}
      {mode === 'live' && history.length === 0 ? (
        <section className="rm-card" style={{ padding: 24 }}>
          <h3 className="rm-editorial-heading" style={{ marginBottom: 8 }}>
            {jiraConnected ? (
              <>
                Workspace connected. Run your first <em>evidence-backed</em> review.
              </>
            ) : (
              <>
                {jiraStatus?.status === 'awaiting_authorization'
                  ? 'Jira authorization required before live reviews.'
                  : 'Jira connection unavailable in this session.'}
              </>
            )}
          </h3>
          <p className="rm-editorial-lead" style={{ marginBottom: 20 }}>
            No live impact reviews have been saved yet. RippleMap never fabricates live metrics — enter a Jira issue key above or explore the isolated PAY-104 sample organization.
          </p>
          <div className="rm-grid-3">
            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 600 }}>
                <Search size={14} color="var(--rm-primary)" />
                <span>Inspect a Jira change</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5 }}>
                Trace links, components, Confluence docs, and team exposure for any accessible Jira issue.
              </div>
            </div>

            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 600 }}>
                <Compass size={14} color="var(--rm-primary)" />
                <span>Explore sample organization</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Walk through PAY-104 across PAYMENTS, AUTH, CHECKOUT, and PLATFORM without touching live Jira.
              </div>
              <button type="button" className="rm-btn rm-btn-sm" onClick={onExploreSample}>
                Open Demo Mode
              </button>
            </div>

            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 600 }}>
                <BookOpen size={14} color="var(--rm-primary)" />
                <span>How evidence is classified</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Solid observed edges come from Jira, Confluence, or Teamwork Graph; dashed edges are inferred heuristics.
              </div>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => setShowHowItWorks((v) => !v)}
              >
                {showHowItWorks ? 'Hide note' : 'Read methodology'}
              </button>
            </div>
          </div>

          {showHowItWorks && (
            <div className="rm-alert rm-alert-info" style={{ marginTop: 14 }}>
              <div>
                <strong>Deterministic risk vs. evidence confidence:</strong> RippleMap scores operational risk using 6 configurable factors and separately reports Evidence Confidence based on verified source coverage.
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Asymmetric Editorial Change Desk */
        <div className="rm-desk-grid">
          {/* LEFT COLUMN — Important Changes Ledger */}
          <section className="rm-card">
            <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="rm-section-kicker">Priority Ledger</div>
                <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                  Important changes
                </h3>
              </div>
              <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
                <input
                  className="rm-input"
                  style={{ width: 175 }}
                  placeholder="Filter changes..."
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  aria-label="Filter important changes"
                />
                <select
                  className="rm-select"
                  style={{ width: 148 }}
                  value={tableRiskFilter}
                  onChange={(e) => setTableRiskFilter(e.target.value as 'ALL' | 'HIGH_CRIT')}
                  aria-label="Filter changes by risk classification"
                >
                  <option value="ALL">All severities</option>
                  <option value="HIGH_CRIT">High & Critical</option>
                </select>
              </div>
            </div>

            {sortedChanges.length === 0 ? (
              <div className="rm-muted" style={{ padding: '14px 0' }}>
                No impact reviews match the active filter.
              </div>
            ) : (
              <div className="rm-table-wrap">
                <table className="rm-table">
                  <thead>
                    <tr>
                      <th>Issue</th>
                      <th>Summary</th>
                      <th>
                        <button type="button" onClick={() => toggleSort('score')}>
                          Risk <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>
                        <button type="button" onClick={() => toggleSort('deps')}>
                          Affected <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>Decision</th>
                      <th style={{ textAlign: 'right' }}>
                        <button type="button" onClick={() => toggleSort('date')}>
                          Updated <ArrowDownUp size={11} />
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedChanges.map((item) => {
                      const decision = decisionLabelForIssue(item.issueKey);
                      return (
                        <tr
                          key={item.analysisId}
                          style={{ cursor: 'pointer' }}
                          onClick={() => onStartReview(item.issueKey)}
                        >
                          <td>
                            <div className="rm-mono" style={{ fontWeight: 600, fontSize: 13 }}>
                              {item.issueKey}
                            </div>
                            <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>
                              {item.projectKey}
                            </div>
                          </td>
                          <td style={{ maxWidth: 320 }}>
                            <div style={{ fontWeight: 500, fontSize: 14, lineHeight: 1.4 }}>{item.issueSummary}</div>
                          </td>
                          <td>
                            <RiskBadge level={item.riskLevel} score={item.overallScore} />
                          </td>
                          <td className="rm-mono" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                            {item.connectedEntities} node{item.connectedEntities === 1 ? '' : 's'}
                            <div className="rm-muted" style={{ fontSize: 11.5, fontFamily: 'var(--rm-font-sans)' }}>
                              {item.affectedTeams} team{item.affectedTeams === 1 ? '' : 's'}
                            </div>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 500,
                                color:
                                  decision === 'Approved' || decision === 'Verified'
                                    ? 'var(--rm-success)'
                                    : decision === 'Changes requested' || decision === 'Reassessment due'
                                      ? 'var(--rm-high)'
                                      : 'var(--rm-muted)',
                              }}
                            >
                              {decision}
                            </span>
                          </td>
                          <td
                            className="rm-muted rm-mono"
                            style={{ fontSize: 11.5, textAlign: 'right', whiteSpace: 'nowrap' }}
                          >
                            {new Date(item.analyzedAt).toLocaleDateString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* RIGHT COLUMN — Release Attention & Dependency Hotspots */}
          <div className="rm-list-stack" style={{ gap: 16 }}>
            <section className="rm-card">
              <div className="rm-card-header" style={{ marginBottom: 10 }}>
                <div>
                  <div className="rm-section-kicker">Release Attention</div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                    {releaseReport ? releaseReport.releaseName : 'Release evaluation'}
                  </h3>
                </div>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onNavigate('readiness')}
                >
                  <span>Inspect</span>
                </button>
              </div>

              {releaseReport ? (
                <div className="rm-list-stack" style={{ gap: 10 }}>
                  <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <span
                      className={`rm-badge ${
                        releaseReport.classification === 'READY'
                          ? 'rm-badge-low'
                          : releaseReport.classification === 'AT_RISK'
                            ? 'rm-badge-medium'
                            : releaseReport.classification === 'NOT_READY'
                              ? 'rm-badge-critical'
                              : 'rm-badge-neutral'
                      }`}
                    >
                      {releaseReport.classification.replace('_', ' ')}
                    </span>
                    <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
                      {releaseReport.projectKey} · {releaseReport.evidenceCoverage.coveragePercent}% evidence
                    </span>
                    {releaseReport.isDemoData && (
                      <span className="rm-muted rm-mono" style={{ fontSize: 10.5 }}>
                        (DEMO)
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: 12.5, color: 'var(--rm-text-secondary)' }}>
                    {releaseReport.readinessSummary}
                  </div>

                  {releaseReport.blockingConditions.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--rm-border)', paddingTop: 9 }}>
                      <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
                        Why it needs attention
                      </div>
                      <div className="rm-list-stack" style={{ gap: 6 }}>
                        {releaseReport.blockingConditions.slice(0, 3).map((b) => (
                          <div key={b.id} style={{ fontSize: 12 }}>
                            <strong style={{ color: 'var(--rm-danger)' }}>{b.title}</strong>
                            <div className="rm-muted" style={{ fontSize: 11.5 }}>
                              {b.sourceKeys.length > 0 ? `${b.sourceKeys.join(', ')} · ` : ''}
                              {b.ruleId}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  Run a release readiness review to surface blocking dependencies, missing Passports, and ship conditions.
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header" style={{ marginBottom: 10 }}>
                <div>
                  <div className="rm-section-kicker">Topology Exposure</div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                    Hotspots{currentAnalysis ? (
                      <>
                        {' '}
                        <span className="rm-mono rm-muted" style={{ fontSize: 13 }}>
                          {currentAnalysis.rootIssue.key}
                        </span>
                      </>
                    ) : ''}
                  </h3>
                </div>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onNavigate('explorer')}
                >
                  <span>Open graph</span>
                </button>
              </div>

              {hotspots.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  Select a Jira change to inspect its highest-risk downstream dependencies.
                </div>
              ) : (
                <div>
                  {hotspots.map((node) => (
                    <div
                      key={node.id}
                      className="rm-ledger-row"
                      style={{ cursor: 'pointer' }}
                      onClick={() => onNavigate('explorer')}
                    >
                      <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                        <strong className="rm-mono" style={{ fontSize: 12.5 }}>
                          {node.key}
                        </strong>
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
        </div>
      )}

      {/* Chronological Recent Activity Ledger */}
      <section className="rm-card">
        <div className="rm-card-header">
          <div>
            <div className="rm-section-kicker">Audit Log</div>
            <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
              Recent activity
            </h3>
          </div>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() => onNavigate('activity')}
          >
            <span>View timeline</span>
          </button>
        </div>
        {activity.length === 0 ? (
          <div className="rm-muted" style={{ fontSize: 12.5 }}>
            No recorded activity yet.
          </div>
        ) : (
          <div>
            {activity.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="rm-ledger-row rm-flex-between"
                style={{ flexWrap: 'wrap', alignItems: 'baseline' }}
              >
                <div style={{ minWidth: 240, flex: 1 }}>
                  <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 14, fontWeight: 600 }}>{ev.title}</strong>
                    <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
                      {ev.type === 'task_created' ? 'JIRA WRITE' : ev.type.replace('_', ' ').toUpperCase()}
                      {ev.mode === 'demo' ? ' · DEMO' : ''}
                    </span>
                  </div>
                  <div className="rm-muted" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 3 }}>
                    {ev.detail}
                  </div>
                </div>
                <span className="rm-muted rm-mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                  {new Date(ev.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
