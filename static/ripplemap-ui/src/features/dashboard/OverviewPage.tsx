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

interface RadarNodePoint {
  id: string;
  x: number;
  y: number;
  color: string;
  tier: 'direct' | 'outer';
  key: string;
  label: string;
  riskScore: number;
  verified: boolean;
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
  const [hoveredRadarNode, setHoveredRadarNode] = useState<RadarNodePoint | null>(null);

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

  const unresolvedBlockersCount = liveDataUnavailable
    ? null
    : releaseReport
      ? releaseReport.blockingConditions.length
      : currentAnalysis
        ? currentAnalysis.edges.filter(
            (e) => e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY'
          ).length
        : 0;

  const mappedDepsCount = liveDataUnavailable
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

  // Real-data orbital nodes for the Change Radar (never fabricated)
  const radarNodes = useMemo<RadarNodePoint[]>(() => {
    if (!currentAnalysis) return [];
    const rootId = `issue:${currentAnalysis.rootIssue.key}`;
    const others = currentAnalysis.nodes.filter((n) => n.id !== rootId).slice(0, 14);
    const direct = others.filter((n) => n.tier === 'direct');
    const outer = others.filter((n) => n.tier !== 'direct');
    const colorFor = (lvl: string) =>
      lvl === 'Critical'
        ? '#C77968'
        : lvl === 'High'
          ? '#D18B70'
          : lvl === 'Medium'
            ? '#D6A968'
            : '#72A894';

    const pts: RadarNodePoint[] = [];
    direct.forEach((n, idx) => {
      const angle = (idx / Math.max(1, direct.length)) * Math.PI * 2 - Math.PI / 2;
      pts.push({
        id: n.id,
        x: 170 + Math.cos(angle) * 68,
        y: 132 + Math.sin(angle) * 62,
        color: colorFor(n.riskLevel),
        tier: 'direct',
        key: n.key,
        label: n.label,
        riskScore: n.riskScore,
        verified: n.verified,
      });
    });
    outer.forEach((n, idx) => {
      const angle = (idx / Math.max(1, outer.length)) * Math.PI * 2 - Math.PI / 4;
      pts.push({
        id: n.id,
        x: 170 + Math.cos(angle) * 124,
        y: 132 + Math.sin(angle) * 102,
        color: colorFor(n.riskLevel),
        tier: 'outer',
        key: n.key,
        label: n.label,
        riskScore: n.riskScore,
        verified: n.verified,
      });
    });
    return pts;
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

  return (
    <div className="rm-list-stack" style={{ gap: 22 }}>
      {/* A. Hero Introduction + B. Interactive Change Radar (Asymmetric Split) */}
      <section className="rm-pulse-hero" aria-labelledby="rm-pulse-heading">
        <div className="rm-list-stack" style={{ gap: 16, minWidth: 0, justifyContent: 'space-between' }}>
          <div className="rm-list-stack" style={{ gap: 12 }}>
            <div className="rm-meta-line rm-mono" style={{ fontSize: 11.5 }}>
              <span
                style={{
                  color:
                    heroStatus.tone === 'connected'
                      ? '#89C4AE'
                      : heroStatus.tone === 'danger'
                        ? '#F0A99A'
                        : heroStatus.tone === 'warning'
                          ? '#EAC285'
                          : '#98C4BE',
                  fontWeight: 600,
                }}
              >
                {effectiveRuntime === 'local_preview' || mode === 'demo'
                  ? heroStatus.text
                  : `${workspaceLabel} · ${heroStatus.text}`}
              </span>
              {lastRefreshedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {mode === 'demo' ? 'Snapshot' : 'Updated'}{' '}
                    {new Date(lastRefreshedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </>
              )}
              {pendingWatchAlerts > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: '#F2B4A6',
                      font: 'inherit',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                    onClick={() => onNavigate('change-watch')}
                  >
                    {pendingWatchAlerts} unread alert{pendingWatchAlerts === 1 ? '' : 's'}
                  </button>
                </>
              )}
            </div>

            <h2 id="rm-pulse-heading" className="rm-pulse-title">
              See what moves when <em>engineering changes</em>.
            </h2>

            <p className="rm-editorial-lead">
              Evidence-backed change impact intelligence connecting Jira issues, downstream services, teams, Confluence specifications, and release decisions.
            </p>

            <div className="rm-flex-center" style={{ gap: 10, flexWrap: 'wrap', paddingTop: 2 }}>
              <button
                type="button"
                className="rm-btn rm-btn-primary"
                onClick={() => onNavigate('explorer')}
              >
                <Compass size={15} />
                <span>Open Impact Explorer</span>
              </button>
              <button
                type="button"
                className="rm-btn"
                onClick={() => onNavigate('readiness')}
              >
                <Rocket size={15} />
                <span>Release Readiness</span>
              </button>
              <button
                type="button"
                className="rm-btn rm-btn-ghost"
                onClick={onExploreSample}
              >
                <Play size={13} />
                <span>Guided walkthrough</span>
              </button>
            </div>
          </div>

          {/* Inline Jira issue quick lookup */}
          <div className="rm-list-stack" style={{ gap: 8 }}>
            <form
              onSubmit={handleReviewChangeSubmit}
              style={{
                display: 'grid',
                gridTemplateColumns: 'minmax(135px, 165px) 118px minmax(150px, 1fr) auto',
                gap: 8,
                alignItems: 'center',
                paddingTop: 12,
                borderTop: '1px solid var(--rm-dark-border-soft)',
              }}
            >
              <input
                className="rm-input rm-mono"
                placeholder="Key (PAY-104)"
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
                    ? 'Pick a workspace issue...'
                    : 'No issues listed'}
                </option>
                {filteredSelectorIssues.map((i) => (
                  <option key={i.key} value={i.key}>
                    {i.key} — {i.summary.slice(0, 46)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rm-btn"
                disabled={isCheckingIssue || isLoading}
              >
                <span>{isCheckingIssue ? 'Checking...' : 'Inspect'}</span>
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
                  Verified <strong className="rm-mono">{verifiedPreview.key}</strong> ({verifiedPreview.status} · {verifiedPreview.priority})
                </span>
              </div>
            )}
          </div>
        </div>

        {/* B. Change Radar — Interactive concentric ripple network built strictly from real analysis */}
        <div
          className="rm-radar-stage"
          onClick={() => currentAnalysis && onNavigate('explorer')}
          role={currentAnalysis ? 'button' : undefined}
          tabIndex={currentAnalysis ? 0 : undefined}
          onKeyDown={(e) => {
            if (currentAnalysis && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              onNavigate('explorer');
            }
          }}
          style={{ cursor: currentAnalysis ? 'pointer' : 'default' }}
          aria-label={
            currentAnalysis
              ? `Change radar for ${currentAnalysis.rootIssue.key} — click to open Impact Explorer`
              : 'Change radar awaiting issue selection'
          }
        >
          <div className="rm-flex-between" style={{ width: '100%', zIndex: 2, marginBottom: 4 }}>
            <span className="rm-mono" style={{ fontSize: 11, color: '#89C4AE' }}>
              Change Radar
            </span>
            <span className="rm-mono" style={{ fontSize: 11, color: '#B8C9BE' }}>
              {currentAnalysis ? `${currentAnalysis.rootIssue.key} · Risk ${currentAnalysis.risk.overallScore}/100` : 'No active review'}
            </span>
          </div>

          {currentAnalysis ? (
            <svg width="100%" height="248" viewBox="0 0 340 264" style={{ maxWidth: 380 }}>
              <ellipse cx="170" cy="132" rx="124" ry="102" fill="none" stroke="rgba(184,201,190,0.18)" strokeWidth="1" strokeDasharray="3 6" />
              <ellipse cx="170" cy="132" rx="68" ry="62" fill="none" stroke="rgba(118,168,160,0.38)" strokeWidth="1.15" strokeDasharray="2 5" />
              <circle cx="170" cy="132" r="26" fill="rgba(114,168,148,0.16)" stroke="rgba(114,168,148,0.52)" strokeWidth="1.2" />
              {radarNodes.map((pt) => (
                <g
                  key={pt.id}
                  onMouseEnter={() => setHoveredRadarNode(pt)}
                  onMouseLeave={() => setHoveredRadarNode((c) => (c?.id === pt.id ? null : c))}
                >
                  <line
                    x1="170"
                    y1="132"
                    x2={pt.x}
                    y2={pt.y}
                    stroke={pt.color}
                    strokeOpacity={hoveredRadarNode?.id === pt.id ? 0.94 : pt.tier === 'direct' ? 0.5 : 0.28}
                    strokeWidth={hoveredRadarNode?.id === pt.id ? 1.85 : 1.05}
                    strokeDasharray={!pt.verified ? '3 3' : undefined}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredRadarNode?.id === pt.id ? 7 : pt.tier === 'direct' ? 5.2 : 4}
                    fill={pt.color}
                    stroke="#1C2B28"
                    strokeWidth={1.3}
                    fillOpacity={0.96}
                  />
                  {pt.tier === 'direct' && (
                    <text
                      x={pt.x}
                      y={pt.y - 9}
                      textAnchor="middle"
                      fill="#F2F1E9"
                      fontSize="9"
                      fontWeight="500"
                      fontFamily="'IBM Plex Mono', ui-monospace, monospace"
                    >
                      {pt.key.slice(0, 10)}
                    </text>
                  )}
                </g>
              ))}
              <circle cx="170" cy="132" r="9.5" fill="#72A894" stroke="#1C2B28" strokeWidth="1.6" />
              <circle cx="170" cy="132" r="3.4" fill="#F2F1E9" />
            </svg>
          ) : (
            <div style={{ padding: '44px 0' }}>
              <RippleMark size={88} animated variant="dark" />
            </div>
          )}

          <div
            className="rm-mono"
            style={{
              fontSize: 11,
              color: hoveredRadarNode ? '#F2F1E9' : '#B8C9BE',
              textAlign: 'center',
              minHeight: 18,
            }}
          >
            {hoveredRadarNode
              ? `${hoveredRadarNode.key} · ${hoveredRadarNode.verified ? 'Observed' : 'Inferred'} · risk ${hoveredRadarNode.riskScore}`
              : currentAnalysis
                ? `${currentAnalysis.nodes.length - 1} connected entities · ${currentAnalysis.risk.confidenceScore}% evidence confidence · click to explore`
                : 'Select a Jira issue to map its ripple network'}
          </div>
        </div>
      </section>

      {/* Warm Ivory Metrics Strip — deliberate transition from dark hero to light workspace */}
      <section className="rm-ivory-metrics" aria-label="Workspace engineering signals">
        <button type="button" className="rm-ivory-metric-cell" onClick={() => onNavigate('explorer')}>
          <div className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-primary)' }} />
            Active changes
          </div>
          <div className="rm-stat-value" style={{ marginTop: 4 }}>{activeChangesCount ?? '—'}</div>
          <div className="rm-stat-foot">Tracked across workspace</div>
        </button>
        <button
          type="button"
          className="rm-ivory-metric-cell"
          onClick={() => onNavigate('risk', { riskFilter: 'attention' })}
        >
          <div className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-coral)' }} />
            High or critical
          </div>
          <div
            className="rm-stat-value"
            style={{ marginTop: 4, color: riskyChangesCount && riskyChangesCount > 0 ? 'var(--rm-danger)' : undefined }}
          >
            {riskyChangesCount ?? '—'}
          </div>
          <div className="rm-stat-foot">Require focused review</div>
        </button>
        <button
          type="button"
          className="rm-ivory-metric-cell"
          onClick={() => onNavigate(releaseReport ? 'readiness' : 'risk')}
        >
          <div className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-amber)' }} />
            Open blockers
          </div>
          <div
            className="rm-stat-value"
            style={{ marginTop: 4, color: unresolvedBlockersCount && unresolvedBlockersCount > 0 ? 'var(--rm-warning-ink)' : undefined }}
          >
            {unresolvedBlockersCount ?? '—'}
          </div>
          <div className="rm-stat-foot">Active release conditions</div>
        </button>
        <button type="button" className="rm-ivory-metric-cell" onClick={() => onNavigate('explorer')}>
          <div className="rm-stat-label">
            <span className="rm-stat-dot" style={{ background: 'var(--rm-teal)' }} />
            Mapped nodes
          </div>
          <div className="rm-stat-value" style={{ marginTop: 4, color: 'var(--rm-primary)' }}>
            {mappedDepsCount ?? '—'}
          </div>
          <div className="rm-stat-foot">Connected entities in graph</div>
        </button>
      </section>

      {/* First-Time Live Onboarding */}
      {mode === 'live' && history.length === 0 ? (
        <section className="rm-card" style={{ padding: 26 }}>
          <h3 className="rm-editorial-heading" style={{ marginBottom: 8 }}>
            {jiraConnected ? (
              <>Workspace connected. Run your first <em>evidence-backed</em> review.</>
            ) : jiraStatus?.status === 'awaiting_authorization' ? (
              'Jira authorization required before live reviews.'
            ) : (
              'Jira connection unavailable in this session.'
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
              <div className="rm-muted" style={{ fontSize: 13 }}>
                Trace links, components, Confluence docs, and team exposure for any accessible Jira issue.
              </div>
            </div>
            <div className="rm-card-compact">
              <div className="rm-flex-center" style={{ marginBottom: 6, fontWeight: 600 }}>
                <Compass size={14} color="var(--rm-primary)" />
                <span>Explore sample organization</span>
              </div>
              <div className="rm-muted" style={{ fontSize: 13, marginBottom: 10 }}>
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
              <div className="rm-muted" style={{ fontSize: 13, marginBottom: 10 }}>
                Solid edges come from Jira, Confluence, or Teamwork Graph; dashed edges are inferred heuristics.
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
        /* C. Priority Queue & D. Release Outlook (Asymmetric Grid) */
        <div className="rm-desk-grid">
          <section className="rm-card">
            <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="rm-muted" style={{ fontSize: 12 }}>Priority queue</div>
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
                  <option value="HIGH_CRIT">High &amp; Critical</option>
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
                      <th>Summary &amp; Service</th>
                      <th>
                        <button type="button" onClick={() => toggleSort('score')}>
                          Risk <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>
                        <button type="button" onClick={() => toggleSort('deps')}>
                          Blast Radius <ArrowDownUp size={11} />
                        </button>
                      </th>
                      <th>Status</th>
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
                          </td>
                          <td style={{ maxWidth: 340 }}>
                            <div style={{ fontWeight: 500, fontSize: 14, lineHeight: 1.4 }}>
                              {item.issueSummary}
                            </div>
                            <div className="rm-meta-line rm-mono" style={{ fontSize: 11.5, marginTop: 2 }}>
                              <span>{item.projectKey}</span>
                            </div>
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
                                fontSize: 12.5,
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

          {/* Right column: Release Outlook & Dependency Hotspots */}
          <div className="rm-list-stack" style={{ gap: 18 }}>
            <section className="rm-card">
              <div className="rm-card-header" style={{ marginBottom: 12 }}>
                <div>
                  <div className="rm-muted" style={{ fontSize: 12 }}>Release outlook</div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                    {releaseReport ? releaseReport.releaseName : 'Release evaluation'}
                  </h3>
                </div>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onNavigate('readiness')}
                >
                  <span>Open decision</span>
                </button>
              </div>

              {releaseReport ? (
                <div className="rm-list-stack" style={{ gap: 12 }}>
                  <div className="rm-meta-line">
                    <span
                      className={`rm-badge rm-mono ${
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
                    <span className="rm-mono" style={{ fontSize: 11.5 }}>
                      {releaseReport.projectKey} · {releaseReport.evidenceCoverage.coveragePercent}% evidence
                      {releaseReport.isDemoData ? ' · Sample data' : ''}
                    </span>
                  </div>

                  <div style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--rm-text-secondary)' }}>
                    {releaseReport.readinessSummary}
                  </div>

                  {releaseReport.blockingConditions.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--rm-border)', paddingTop: 10 }}>
                      <div className="rm-muted" style={{ fontSize: 12, marginBottom: 8 }}>
                        Active blockers ({releaseReport.blockingConditions.length})
                      </div>
                      <div className="rm-list-stack" style={{ gap: 8 }}>
                        {releaseReport.blockingConditions.slice(0, 3).map((b) => (
                          <div key={b.id} style={{ fontSize: 13 }}>
                            <strong style={{ color: 'var(--rm-danger)', fontWeight: 600 }}>{b.title}</strong>
                            <div className="rm-muted rm-mono" style={{ fontSize: 11.5, marginTop: 2 }}>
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
                <div className="rm-muted" style={{ fontSize: 13.5 }}>
                  Run a release readiness review to surface blocking dependencies, missing Passports, and ship conditions.
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header" style={{ marginBottom: 10 }}>
                <div>
                  <div className="rm-muted" style={{ fontSize: 12 }}>Topology exposure</div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                    Hotspots{currentAnalysis ? (
                      <>
                        {' '}
                        <span className="rm-mono rm-muted" style={{ fontSize: 13, fontWeight: 500 }}>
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
                  <span>Explore graph</span>
                </button>
              </div>

              {hotspots.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 13 }}>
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
                      <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                        <strong className="rm-mono" style={{ fontSize: 12.5 }}>
                          {node.key}
                        </strong>
                        <RiskBadge level={node.riskLevel} score={node.riskScore} />
                      </div>
                      <div style={{ fontSize: 12.5, lineHeight: 1.48, color: 'var(--rm-text-secondary)' }}>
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

      {/* E. Recent Engineering Activity Ledger */}
      <section className="rm-card">
        <div className="rm-card-header">
          <div>
            <div className="rm-muted" style={{ fontSize: 12 }}>Chronological ledger</div>
            <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
              Recent engineering activity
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
          <div className="rm-muted" style={{ fontSize: 13 }}>
            No recorded activity yet.
          </div>
        ) : (
          <div>
            {activity.slice(0, 6).map((ev) => (
              <div
                key={ev.id}
                className="rm-ledger-row rm-flex-between"
                style={{ flexWrap: 'wrap', alignItems: 'baseline', cursor: 'pointer' }}
                onClick={() => onStartReview(ev.issueKey)}
              >
                <div style={{ minWidth: 240, flex: 1 }}>
                  <div className="rm-meta-line" style={{ gap: 8 }}>
                    <strong style={{ fontSize: 14, fontWeight: 600, color: 'var(--rm-text)' }}>
                      {ev.title}
                    </strong>
                    <span className="rm-mono" style={{ fontSize: 11.5 }}>
                      {ev.issueKey}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="rm-mono" style={{ fontSize: 11.5 }}>
                      {ev.type === 'task_created' ? 'Jira write' : ev.type.replace('_', ' ')}
                      {ev.mode === 'demo' ? ' · Sample' : ''}
                    </span>
                  </div>
                  <div className="rm-muted" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 3 }}>
                    {ev.detail}
                  </div>
                </div>
                <span className="rm-muted rm-mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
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
