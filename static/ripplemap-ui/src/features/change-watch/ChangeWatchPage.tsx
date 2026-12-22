import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FlaskConical,
  GitBranch,
  History,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { RiskBadge, SourceBadge } from '../../components/StatusBadge';
import { DEMO_CHANGE_WATCH_EVENT_PRESETS } from '../../demo/sampleOrg';
import { openAtlassianUrl } from '../../services/bridgeClient';
import type { DemoChangeEventPreset } from '../../services/changeWatchClient';
import type {
  ChangeCategory,
  ChangeImpactStatus,
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  ChangeWatchRecord,
  IssueSummaryItem,
  MonitoringActivityStage,
  RiskLevel,
  WatchType,
} from '../../types';

interface ChangeWatchPageProps {
  mode: 'live' | 'demo';
  data: ChangeWatchDashboardData;
  issues: IssueSummaryItem[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
  onCreateWatch: (input: {
    watchType: WatchType;
    targetKey: string;
    targetLabel?: string;
  }) => Promise<void>;
  onToggleWatch: (watchId: string, enabled: boolean) => Promise<void>;
  onRemoveWatch: (watchId: string) => Promise<void>;
  onMarkNotification: (
    notificationId: string,
    status: 'reviewed' | 'dismissed'
  ) => Promise<void>;
  onRecheckIssueNow: (issueKey: string) => Promise<void>;
  onOpenImpactAnalysis: (issueKey: string) => void;
  onExploreInWhatIf: (change: {
    issueKey: string;
    changeSummary: string;
    observedRiskText: string;
  }) => void;
  onCreatePassportFromChangeWatch?: (change: ChangeWatchRecord) => void;
  onTriggerDemoEvent?: (preset: DemoChangeEventPreset) => void;
}

type ActiveSection = 'attention' | 'watched' | 'activity' | 'history';

function formatTimestamp(iso?: string): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function impactStatusBadge(status: ChangeImpactStatus) {
  switch (status) {
    case 'risk_increased':
      return <span className="rm-badge rm-badge-critical">Risk Increased</span>;
    case 'new_dependency':
      return <span className="rm-badge rm-badge-high">New Dependency</span>;
    case 'first_assessment':
      return <span className="rm-badge rm-badge-primary">First Assessment</span>;
    case 'risk_decreased':
      return <span className="rm-badge rm-badge-low">Risk Decreased</span>;
    case 'reassessed':
      return <span className="rm-badge rm-badge-medium">Reassessed</span>;
    case 'queued':
      return <span className="rm-badge rm-badge-neutral">Queued</span>;
    case 'processing':
      return <span className="rm-badge rm-badge-primary">Processing</span>;
    case 'failed':
      return <span className="rm-badge rm-badge-critical">Failed</span>;
    default:
      return <span className="rm-badge rm-badge-neutral">Unchanged</span>;
  }
}

function monitoringStageBadge(stage: MonitoringActivityStage) {
  switch (stage) {
    case 'event_received':
      return <span className="rm-badge rm-badge-neutral">Event received</span>;
    case 'processing_started':
      return <span className="rm-badge rm-badge-primary">Processing started</span>;
    case 'reassessment_completed':
      return <span className="rm-badge rm-badge-low">Reassessment completed</span>;
    case 'risk_increased':
      return <span className="rm-badge rm-badge-critical">Risk increased</span>;
    case 'new_dependency_found':
      return <span className="rm-badge rm-badge-high">New dependency found</span>;
    case 'notification_created':
      return <span className="rm-badge rm-badge-primary">Notification created</span>;
    case 'processing_failed':
      return <span className="rm-badge rm-badge-critical">Processing failed</span>;
    default:
      return <span className="rm-badge rm-badge-neutral">Event skipped</span>;
  }
}

function formatRiskComparison(change: ChangeWatchRecord): React.ReactNode {
  const comp = change.comparison;
  if (!comp) {
    return <span className="rm-muted">Pending assessment</span>;
  }
  if (comp.isFirstAssessment) {
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <strong>{comp.newRiskScore}/100</strong>
          <RiskBadge level={comp.newRiskLevel} />
        </div>
        <div className="rm-muted" style={{ fontSize: 11.5 }}>
          First assessment (no prior baseline)
        </div>
      </div>
    );
  }
  const delta = comp.riskDelta ?? 0;
  const deltaColor =
    delta > 0 ? 'var(--rm-danger)' : delta < 0 ? 'var(--rm-success)' : 'var(--rm-muted)';
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>
          {comp.previousRiskScore} → <strong>{comp.newRiskScore}</strong>
        </span>
        <span style={{ color: deltaColor, fontWeight: 700, fontSize: 12 }}>
          ({delta > 0 ? `+${delta}` : delta})
        </span>
        <RiskBadge level={comp.newRiskLevel} />
      </div>
      {(comp.newlyDetectedDependencies.length > 0 || comp.removedDependencies.length > 0) && (
        <div className="rm-muted" style={{ fontSize: 11.5 }}>
          {comp.newlyDetectedDependencies.length > 0 &&
            `+${comp.newlyDetectedDependencies.length} dep (${comp.newlyDetectedDependencies.slice(0, 2).join(', ')})`}
          {comp.newlyDetectedDependencies.length > 0 && comp.removedDependencies.length > 0 && ' · '}
          {comp.removedDependencies.length > 0 &&
            `-${comp.removedDependencies.length} dep`}
        </div>
      )}
    </div>
  );
}

export const ChangeWatchPage: React.FC<ChangeWatchPageProps> = ({
  mode,
  data,
  issues,
  isLoading,
  error,
  onRefresh,
  onCreateWatch,
  onToggleWatch,
  onRemoveWatch,
  onMarkNotification,
  onRecheckIssueNow,
  onOpenImpactAnalysis,
  onExploreInWhatIf,
  onCreatePassportFromChangeWatch,
  onTriggerDemoEvent,
}) => {
  const [activeSection, setActiveSection] = useState<ActiveSection>('attention');
  const [showAllNotifications, setShowAllNotifications] = useState(false);

  // Add Watch form state
  const [watchType, setWatchType] = useState<WatchType>('issue');
  const [targetInput, setTargetInput] = useState<string>('');
  const [watchSubmitting, setWatchSubmitting] = useState(false);
  const [watchFormError, setWatchFormError] = useState<string | null>(null);

  // Expanded change row state
  const [expandedChangeId, setExpandedChangeId] = useState<string | null>(
    data.changes[0]?.changeId ?? null
  );

  // Demo Event simulator state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    DEMO_CHANGE_WATCH_EVENT_PRESETS[0].id
  );
  const [demoStage, setDemoStage] = useState<'idle' | 'queued' | 'processing' | 'reassessed'>('idle');

  // History filters
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [issueFilter, setIssueFilter] = useState('ALL');
  const [dateRangeFilter, setDateRangeFilter] = useState<'all' | '24h' | '7d' | '30d'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ChangeCategory>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | RiskLevel>('ALL');

  const availableProjects = useMemo(() => {
    const keys = new Set<string>();
    issues.forEach((i) => i.projectKey && keys.add(i.projectKey));
    data.watches.forEach((w) => {
      if (w.watchType === 'project') keys.add(w.targetKey);
      if (w.projectKey) keys.add(w.projectKey);
    });
    data.changes.forEach((c) => c.projectKey && keys.add(c.projectKey));
    return Array.from(keys).filter(Boolean).sort();
  }, [issues, data]);

  const availableHistoryIssues = useMemo(() => {
    const keys = new Set<string>(data.changes.map((c) => c.issueKey));
    return Array.from(keys).filter(Boolean).sort();
  }, [data.changes]);

  const attentionChanges = useMemo(() => {
    return data.changes.filter((c) =>
      ['risk_increased', 'new_dependency', 'first_assessment', 'failed', 'queued', 'processing'].includes(
        c.impactStatus
      ) || c.changedFields.some((f) => f.significance === 'high')
    );
  }, [data.changes]);

  const visibleNotifications = useMemo(() => {
    if (showAllNotifications) return data.notifications.filter((n) => n.status !== 'dismissed');
    return data.notifications.filter((n) => n.status === 'unread');
  }, [data.notifications, showAllNotifications]);

  const filteredHistory = useMemo(() => {
    const now = Date.now();
    const maxAgeMs =
      dateRangeFilter === '24h'
        ? 24 * 60 * 60 * 1000
        : dateRangeFilter === '7d'
          ? 7 * 24 * 60 * 60 * 1000
          : dateRangeFilter === '30d'
            ? 30 * 24 * 60 * 60 * 1000
            : null;

    const q = searchQuery.trim().toLowerCase();

    return data.changes.filter((c) => {
      if (projectFilter !== 'ALL' && c.projectKey !== projectFilter) return false;
      if (issueFilter !== 'ALL' && c.issueKey !== issueFilter) return false;
      if (categoryFilter !== 'ALL' && c.primaryCategory !== categoryFilter) return false;
      if (riskFilter !== 'ALL' && c.comparison?.newRiskLevel !== riskFilter) return false;
      if (maxAgeMs !== null) {
        const ts = Date.parse(c.detectedAt);
        if (!Number.isNaN(ts) && now - ts > maxAgeMs) return false;
      }
      if (q) {
        const haystack = [
          c.issueKey,
          c.issueSummary,
          c.projectKey,
          c.eventType,
          ...c.changedFields.map((f) => `${f.field} ${f.previousValue || ''} ${f.newValue || ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [data.changes, projectFilter, issueFilter, categoryFilter, riskFilter, dateRangeFilter, searchQuery]);

  const handleSubmitWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setWatchFormError(null);
    const cleaned = targetInput.trim().toUpperCase();
    if (!cleaned) {
      setWatchFormError(
        watchType === 'issue'
          ? 'Enter or select a Jira issue key (e.g., PAY-104).'
          : 'Enter or select a Jira project key (e.g., PAYMENTS).'
      );
      return;
    }
    setWatchSubmitting(true);
    try {
      const matchedIssue = issues.find((i) => i.key === cleaned);
      await onCreateWatch({
        watchType,
        targetKey: cleaned,
        targetLabel:
          watchType === 'issue'
            ? matchedIssue?.summary || cleaned
            : matchedIssue?.projectName || cleaned,
      });
      setTargetInput('');
    } catch (err) {
      setWatchFormError(err instanceof Error ? err.message : 'Unable to add watch subscription.');
    } finally {
      setWatchSubmitting(false);
    }
  };

  const handleRunDemoEvent = () => {
    if (!onTriggerDemoEvent || demoStage === 'queued' || demoStage === 'processing') return;
    const preset =
      DEMO_CHANGE_WATCH_EVENT_PRESETS.find((p) => p.id === selectedPresetId) ||
      DEMO_CHANGE_WATCH_EVENT_PRESETS[0];

    setDemoStage('queued');
    setTimeout(() => {
      setDemoStage('processing');
      setTimeout(() => {
        onTriggerDemoEvent(preset);
        setDemoStage('reassessed');
      }, 420);
    }, 320);
  };

  const renderChangeNotificationCard = (notif: ChangeWatchNotification) => {
    const delta = notif.riskDelta;
    return (
      <div
        key={notif.notificationId}
        className="rm-card-compact"
        style={{
          borderColor:
            (delta ?? 0) > 0
              ? 'var(--rm-danger-border)'
              : notif.status === 'unread'
                ? 'var(--rm-primary-border)'
                : 'var(--rm-border)',
          background:
            notif.status === 'unread' ? 'var(--rm-surface-subtle)' : 'var(--rm-surface)',
        }}
      >
        <div className="rm-flex-between" style={{ alignItems: 'flex-start', marginBottom: 6 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <span className="rm-badge rm-badge-neutral rm-mono">{notif.issueKey}</span>
            <span className="rm-badge rm-badge-neutral">{notif.projectKey}</span>
            {typeof notif.newRiskScore === 'number' && notif.newRiskLevel && (
              <RiskBadge level={notif.newRiskLevel} score={notif.newRiskScore} />
            )}
            {typeof delta === 'number' && delta !== 0 && (
              <span
                className={`rm-badge ${delta > 0 ? 'rm-badge-critical' : 'rm-badge-low'}`}
              >
                {delta > 0 ? `+${delta}` : delta} pts
              </span>
            )}
            {notif.status === 'unread' ? (
              <span className="rm-badge rm-badge-primary">Pending review</span>
            ) : (
              <span className="rm-badge rm-badge-low">Reviewed</span>
            )}
            {notif.mode === 'demo' && (
              <span className="rm-badge rm-badge-primary">DEMO</span>
            )}
          </div>
          <span className="rm-muted" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
            {formatTimestamp(notif.createdAt)}
          </span>
        </div>

        <div style={{ fontWeight: 650, fontSize: 13.5, marginBottom: 4 }}>{notif.title}</div>
        <div style={{ fontSize: 12.5, color: 'var(--rm-text-secondary)', marginBottom: 6 }}>
          <strong>Why it matters:</strong> {notif.whyItMatters}
        </div>
        <div style={{ fontSize: 12, color: 'var(--rm-muted)', marginBottom: 8 }}>
          <strong>Detected change:</strong> {notif.detectedChangeSummary}
        </div>

        {notif.supportingEvidence.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
            {notif.supportingEvidence.slice(0, 3).map((ev, idx) => (
              <span
                key={`${notif.notificationId}-ev-${idx}`}
                className="rm-badge rm-badge-neutral"
                title={ev.summary}
              >
                <SourceBadge source={ev.sourceSystem} />
                <span>{ev.title}</span>
                {!ev.verified && <span className="rm-muted">(inferred)</span>}
              </span>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {notif.status === 'unread' && (
            <button
              type="button"
              className="rm-btn rm-btn-sm rm-btn-primary"
              onClick={() => void onMarkNotification(notif.notificationId, 'reviewed')}
            >
              <CheckCircle2 size={13} />
              Mark as reviewed
            </button>
          )}
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() => onOpenImpactAnalysis(notif.issueKey)}
          >
            <Eye size={13} />
            Open impact review
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() =>
              onExploreInWhatIf({
                issueKey: notif.issueKey,
                changeSummary: notif.detectedChangeSummary,
                observedRiskText: notif.whyItMatters,
              })
            }
          >
            <FlaskConical size={13} />
            Explore in What-if Simulator
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() => openAtlassianUrl(notif.issueUrl, notif.issueKey)}
            disabled={mode === 'demo' && !notif.issueUrl}
            title={mode === 'demo' ? 'Jira links open in Live Mode' : `Open ${notif.issueKey} in Jira`}
          >
            <ExternalLink size={13} />
            Open issue
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-sm rm-btn-ghost"
            onClick={() => void onMarkNotification(notif.notificationId, 'dismissed')}
          >
            <X size={13} />
            Dismiss
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Header Banner & Async Delivery Cadence Note */}
      <div className="rm-dark-panel">
        <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="rm-section-kicker" style={{ color: '#89C4AE', marginBottom: 3 }}>
              ENGINEERING RADAR
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 6, flexWrap: 'wrap' }}>
              <Radar size={18} color="#72A894" />
              <h2 className="rm-editorial-heading">Change Watch — Proactive Monitoring</h2>
              <span className={`rm-badge rm-mono ${mode === 'live' ? 'rm-badge-low' : 'rm-badge-primary'}`}>
                {mode === 'live' ? 'LIVE FORGE TRIGGERS' : 'DEMO EVENT SIMULATOR'}
              </span>
            </div>
            <div className="rm-muted" style={{ fontSize: 13.5, lineHeight: 1.52, maxWidth: '66ch' }}>
              Catch the ripple before it spreads. Watches selected Jira issues and projects for priority, workflow,
              dependency, ownership, and deadline changes, recalculates blast radius via RippleMap&apos;s impact and risk
              engines, and creates evidence-backed review alerts.
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={() => void onRefresh()}
              disabled={isLoading}
            >
              <RefreshCw size={13} />
              {isLoading ? 'Syncing...' : 'Refresh alerts'}
            </button>
            <button
              type="button"
              className="rm-btn rm-btn-sm rm-btn-primary"
              onClick={() => setActiveSection('watched')}
            >
              <Plus size={13} />
              Add watch
            </button>
          </div>
        </div>

        <div className="rm-alert rm-alert-info" style={{ marginTop: 12 }}>
          <Clock size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <strong>Event delivery & processing lifecycle:</strong> In Live Mode, Jira issue and link events are
            delivered asynchronously by Atlassian Forge (typically within seconds, up to ~3 minutes during platform queue
            spikes). Each matched event progresses transparently through{' '}
            <span className="rm-mono">Queued → Processing → Reassessed</span> (or{' '}
            <span className="rm-mono">Failed</span> with error details). RippleMap never edits Jira issues or sends
            external emails automatically.
          </div>
        </div>

        {error && (
          <div className="rm-alert rm-alert-error" style={{ marginTop: 10 }}>
            <AlertTriangle size={15} />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Metrics Strip */}
      <div className="rm-summary-strip">
        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => setActiveSection('watched')}
        >
          <span className="rm-stat-label">Watched issues</span>
          <span className="rm-stat-value">{data.metrics.watchedIssues}</span>
          <span className="rm-stat-foot">Active issue subscriptions</span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => setActiveSection('watched')}
        >
          <span className="rm-stat-label">Watched projects</span>
          <span className="rm-stat-value">{data.metrics.watchedProjects}</span>
          <span className="rm-stat-foot">Active project-level watches</span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => setActiveSection('attention')}
        >
          <span className="rm-stat-label">Pending reviews</span>
          <span className="rm-stat-value">{data.metrics.pendingReviews}</span>
          <span className="rm-stat-foot">Unread review notifications</span>
        </button>

        <button
          type="button"
          className="rm-stat-tile"
          onClick={() => setActiveSection('history')}
        >
          <span className="rm-stat-label">Recent impact changes</span>
          <span className="rm-stat-value">{data.metrics.recentImpactChanges}</span>
          <span className="rm-stat-foot">Reassessments with impact delta</span>
        </button>
      </div>

      {/* Demo Mode Event Simulator */}
      {mode === 'demo' && (
        <div
          className="rm-card"
          style={{ borderColor: 'var(--rm-primary-border)', background: 'var(--rm-surface-subtle)' }}
        >
          <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="rm-badge rm-badge-primary rm-mono">DEMO EVENT — SAMPLE DATA</span>
              <strong style={{ fontSize: 13.5 }}>Simulate incoming Jira trigger event</strong>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                className={`rm-badge ${
                  demoStage === 'queued' ? 'rm-badge-primary' : 'rm-badge-neutral'
                }`}
              >
                1. Queued
              </span>
              <span className="rm-muted">→</span>
              <span
                className={`rm-badge ${
                  demoStage === 'processing' ? 'rm-badge-primary' : 'rm-badge-neutral'
                }`}
              >
                2. Processing
              </span>
              <span className="rm-muted">→</span>
              <span
                className={`rm-badge ${
                  demoStage === 'reassessed' ? 'rm-badge-low' : 'rm-badge-neutral'
                }`}
              >
                3. Reassessed
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto',
              gap: 10,
              alignItems: 'center',
            }}
          >
            <select
              className="rm-select"
              aria-label="Select demo Jira event to simulate"
              value={selectedPresetId}
              onChange={(e) => {
                setSelectedPresetId(e.target.value);
                setDemoStage('idle');
              }}
            >
              {DEMO_CHANGE_WATCH_EVENT_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="rm-btn rm-btn-primary"
              onClick={handleRunDemoEvent}
              disabled={demoStage === 'queued' || demoStage === 'processing'}
            >
              <Play size={14} />
              {demoStage === 'queued'
                ? 'Queued...'
                : demoStage === 'processing'
                  ? 'Reassessing...'
                  : 'Trigger Demo Event'}
            </button>
          </div>
          <div className="rm-muted" style={{ fontSize: 12, marginTop: 6 }}>
            {
              DEMO_CHANGE_WATCH_EVENT_PRESETS.find((p) => p.id === selectedPresetId)
                ?.description
            }{' '}
            Uses sample PAY-104/AUTH-42 organization data in memory — no Jira changes are made.
          </div>
        </div>
      )}

      {/* In-App Notifications */}
      <div className="rm-card">
        <div className="rm-card-header">
          <h3 className="rm-card-title">
            <Bell size={16} color="var(--rm-primary)" />
            Review Notifications
            {data.metrics.pendingReviews > 0 && (
              <span className="rm-badge rm-badge-critical">{data.metrics.pendingReviews} unread</span>
            )}
          </h3>
          <button
            type="button"
            className="rm-btn rm-btn-sm rm-btn-ghost"
            onClick={() => setShowAllNotifications((v) => !v)}
          >
            {showAllNotifications ? 'Show unread only' : 'Show reviewed too'}
          </button>
        </div>

        {visibleNotifications.length === 0 ? (
          <div className="rm-muted" style={{ fontSize: 12.5, padding: '8px 2px' }}>
            {mode === 'live' && data.watches.length === 0
              ? 'No active watches yet. Add an issue or project watch below to start receiving proactive change notifications.'
              : 'No pending change notifications right now.'}
          </div>
        ) : (
          <div className="rm-list-stack">
            {visibleNotifications.map(renderChangeNotificationCard)}
          </div>
        )}
      </div>

      {/* Section Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          className={`rm-btn rm-btn-sm ${activeSection === 'attention' ? 'rm-btn-primary' : ''}`}
          onClick={() => setActiveSection('attention')}
        >
          <AlertTriangle size={13} />
          Changes requiring attention ({attentionChanges.length})
        </button>
        <button
          type="button"
          className={`rm-btn rm-btn-sm ${activeSection === 'watched' ? 'rm-btn-primary' : ''}`}
          onClick={() => setActiveSection('watched')}
        >
          <Eye size={13} />
          Watched items ({data.watches.length})
        </button>
        <button
          type="button"
          className={`rm-btn rm-btn-sm ${activeSection === 'activity' ? 'rm-btn-primary' : ''}`}
          onClick={() => setActiveSection('activity')}
        >
          <Activity size={13} />
          Monitoring activity ({data.monitoringActivity.length})
        </button>
        <button
          type="button"
          className={`rm-btn rm-btn-sm ${activeSection === 'history' ? 'rm-btn-primary' : ''}`}
          onClick={() => setActiveSection('history')}
        >
          <History size={13} />
          Change history & filters ({data.changes.length})
        </button>
      </div>

      {/* Section A: Changes Requiring Attention */}
      {activeSection === 'attention' && (
        <div className="rm-card">
          <div className="rm-card-header">
            <h3 className="rm-card-title">
              <AlertTriangle size={16} color="var(--rm-high)" />
              Section A — Changes Requiring Attention
            </h3>
            <span className="rm-muted" style={{ fontSize: 12 }}>
              Prioritized by risk increase, new dependencies, or first-time watch baselines
            </span>
          </div>

          {attentionChanges.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 13, padding: '12px 2px' }}>
              {mode === 'live'
                ? 'No high-impact changes recorded yet for your watched issues or projects.'
                : 'No changes currently require attention.'}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="rm-table">
                <thead>
                  <tr>
                    <th style={{ width: 26 }} />
                    <th>Issue & Summary</th>
                    <th>Changed Field</th>
                    <th>Previous → New</th>
                    <th>Impact Status</th>
                    <th>Risk Delta</th>
                    <th>Detected</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {attentionChanges.map((change) => {
                    const isExpanded = expandedChangeId === change.changeId;
                    const primaryField = change.changedFields[0];
                    return (
                      <React.Fragment key={change.changeId}>
                        <tr className={isExpanded ? 'selected-row' : undefined}>
                          <td>
                            <button
                              type="button"
                              className="rm-btn rm-btn-ghost rm-btn-sm"
                              style={{ padding: 2 }}
                              onClick={() =>
                                setExpandedChangeId(isExpanded ? null : change.changeId)
                              }
                              aria-label={isExpanded ? 'Collapse change details' : 'Expand change details'}
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span className="rm-badge rm-badge-neutral rm-mono">
                                {change.issueKey}
                              </span>
                              <span className="rm-muted" style={{ fontSize: 11.5 }}>
                                {change.projectKey}
                              </span>
                            </div>
                            <div style={{ fontWeight: 550, marginTop: 3 }}>{change.issueSummary}</div>
                          </td>
                          <td>
                            <div>{primaryField?.field || change.eventType}</div>
                            {change.changedFields.length > 1 && (
                              <div className="rm-muted" style={{ fontSize: 11.5 }}>
                                +{change.changedFields.length - 1} more field(s)
                              </div>
                            )}
                          </td>
                          <td>
                            {primaryField ? (
                              <div style={{ fontSize: 12 }}>
                                <span className="rm-muted">
                                  {primaryField.previousValue ?? 'Unavailable'}
                                </span>{' '}
                                →{' '}
                                <strong>{primaryField.newValue ?? 'Unavailable'}</strong>
                              </div>
                            ) : (
                              <span className="rm-muted">Unavailable</span>
                            )}
                          </td>
                          <td>{impactStatusBadge(change.impactStatus)}</td>
                          <td>{formatRiskComparison(change)}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {formatTimestamp(change.detectedAt)}
                          </td>
                          <td>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              <button
                                type="button"
                                className="rm-btn rm-btn-sm"
                                onClick={() => onOpenImpactAnalysis(change.issueKey)}
                              >
                                Review
                              </button>
                              <button
                                type="button"
                                className="rm-btn rm-btn-sm"
                                onClick={() =>
                                  onExploreInWhatIf({
                                    issueKey: change.issueKey,
                                    changeSummary: change.changedFields
                                      .map(
                                        (f) =>
                                          `${f.field}: ${f.previousValue ?? 'Unavailable'} → ${f.newValue ?? 'Unavailable'}`
                                      )
                                      .join('; '),
                                    observedRiskText: change.comparison
                                      ? `Risk ${change.comparison.newRiskScore}/100 (${change.comparison.newRiskLevel})`
                                      : 'Pending risk comparison',
                                  })
                                }
                              >
                                What-if
                              </button>
                              {onCreatePassportFromChangeWatch && (
                                <button
                                  type="button"
                                  className="rm-btn rm-btn-sm"
                                  onClick={() => onCreatePassportFromChangeWatch(change)}
                                >
                                  Passport
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr>
                            <td colSpan={8} style={{ background: 'var(--rm-surface-raised)', padding: '12px 16px' }}>
                              <div className="rm-grid-2" style={{ gap: 14 }}>
                                <div>
                                  <div style={{ fontWeight: 650, fontSize: 12.5, marginBottom: 6 }}>
                                    All detected field changes ({change.changedFields.length})
                                  </div>
                                  <div className="rm-list-stack" style={{ gap: 6 }}>
                                    {change.changedFields.map((cf, idx) => (
                                      <div
                                        key={`${change.changeId}-cf-${idx}`}
                                        style={{
                                          fontSize: 12,
                                          padding: '6px 8px',
                                          background: 'var(--rm-glass-secondary)',
                                          border: '1px solid var(--rm-border)',
                                          borderRadius: 'var(--rm-radius-xs)',
                                        }}
                                      >
                                        <strong>{cf.field}</strong>{' '}
                                        <span className="rm-badge rm-badge-neutral">{cf.category}</span>
                                        <div className="rm-muted" style={{ marginTop: 2 }}>
                                          {cf.previousValue ?? 'Unavailable'} →{' '}
                                          {cf.newValue ?? 'Unavailable'}
                                        </div>
                                      </div>
                                    ))}
                                  </div>

                                  {change.errorMessage && (
                                    <div className="rm-alert rm-alert-error" style={{ marginTop: 8 }}>
                                      <AlertTriangle size={14} />
                                      <span>{change.errorMessage}</span>
                                    </div>
                                  )}
                                </div>

                                <div>
                                  <div style={{ fontWeight: 650, fontSize: 12.5, marginBottom: 6 }}>
                                    Risk factor shifts & supporting evidence
                                  </div>
                                  {change.comparison &&
                                    change.comparison.changedRiskContributions.length > 0 && (
                                      <div className="rm-list-stack" style={{ gap: 4, marginBottom: 8 }}>
                                        {change.comparison.changedRiskContributions
                                          .filter((f) => (f.delta ?? 0) !== 0 || change.comparison?.isFirstAssessment)
                                          .slice(0, 4)
                                          .map((f) => (
                                            <div
                                              key={f.factorId}
                                              className="rm-flex-between"
                                              style={{ fontSize: 12 }}
                                            >
                                              <span>{f.factorName}</span>
                                              <span className="rm-mono">
                                                {typeof f.previousWeighted === 'number'
                                                  ? `${f.previousWeighted} → ${f.newWeighted}`
                                                  : `${f.newWeighted}`}
                                                {typeof f.delta === 'number' &&
                                                  f.delta !== 0 &&
                                                  ` (${f.delta > 0 ? `+${f.delta}` : f.delta})`}
                                              </span>
                                            </div>
                                          ))}
                                      </div>
                                    )}

                                  {change.evidenceSummaries.length > 0 && (
                                    <div className="rm-list-stack" style={{ gap: 5 }}>
                                      {change.evidenceSummaries.slice(0, 3).map((ev, i) => (
                                        <div key={`${change.changeId}-ev-${i}`} style={{ fontSize: 12 }}>
                                          <SourceBadge source={ev.sourceSystem} />{' '}
                                          <strong>{ev.title}</strong>{' '}
                                          {!ev.verified && <span className="rm-muted">(inferred) </span>}
                                          — <span className="rm-muted">{ev.summary}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}

                                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                                    <button
                                      type="button"
                                      className="rm-btn rm-btn-sm"
                                      onClick={() => void onRecheckIssueNow(change.issueKey)}
                                      disabled={isLoading}
                                    >
                                      <RefreshCw size={12} />
                                      Re-check impact now
                                    </button>
                                    <button
                                      type="button"
                                      className="rm-btn rm-btn-sm"
                                      onClick={() => openAtlassianUrl(change.issueUrl, change.issueKey)}
                                      disabled={mode === 'demo' && !change.issueUrl}
                                    >
                                      <ExternalLink size={12} />
                                      Open in Jira
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Section B: Watched Items */}
      {activeSection === 'watched' && (
        <div className="rm-grid-2">
          <div className="rm-card">
            <div className="rm-card-header">
              <h3 className="rm-card-title">
                <Plus size={16} color="var(--rm-primary)" />
                Add Change Watch Subscription
              </h3>
            </div>

            <form onSubmit={(e) => void handleSubmitWatch(e)} className="rm-list-stack">
              <div>
                <label className="rm-muted" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                  Watch type
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className={`rm-btn rm-btn-sm ${watchType === 'issue' ? 'rm-btn-primary' : ''}`}
                    onClick={() => {
                      setWatchType('issue');
                      setTargetInput('');
                      setWatchFormError(null);
                    }}
                  >
                    Jira Issue
                  </button>
                  <button
                    type="button"
                    className={`rm-btn rm-btn-sm ${watchType === 'project' ? 'rm-btn-primary' : ''}`}
                    onClick={() => {
                      setWatchType('project');
                      setTargetInput('');
                      setWatchFormError(null);
                    }}
                  >
                    Jira Project
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="cw-target-input"
                  className="rm-muted"
                  style={{ fontSize: 12, display: 'block', marginBottom: 4 }}
                >
                  {watchType === 'issue' ? 'Jira Issue Key' : 'Jira Project Key'}
                </label>
                <input
                  id="cw-target-input"
                  className="rm-input"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  placeholder={watchType === 'issue' ? 'e.g., PAY-104 or CHK-218' : 'e.g., CHECKOUT'}
                />
              </div>

              {watchType === 'issue' && issues.length > 0 && (
                <div>
                  <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 4 }}>
                    Quick pick from workspace issues:
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {issues.slice(0, 6).map((issue) => (
                      <button
                        key={issue.key}
                        type="button"
                        className="rm-btn rm-btn-sm"
                        onClick={() => setTargetInput(issue.key)}
                      >
                        <span className="rm-mono">{issue.key}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {watchType === 'project' && availableProjects.length > 0 && (
                <div>
                  <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 4 }}>
                    Quick pick from detected projects:
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {availableProjects.map((proj) => (
                      <button
                        key={proj}
                        type="button"
                        className="rm-btn rm-btn-sm"
                        onClick={() => setTargetInput(proj)}
                      >
                        <span className="rm-mono">{proj}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {watchFormError && (
                <div className="rm-alert rm-alert-error">{watchFormError}</div>
              )}

              <button
                type="submit"
                className="rm-btn rm-btn-primary"
                disabled={watchSubmitting}
              >
                <Radar size={14} />
                {watchSubmitting
                  ? 'Saving watch...'
                  : watchType === 'issue'
                    ? 'Watch Issue'
                    : 'Watch Project'}
              </button>
            </form>
          </div>

          <div className="rm-card">
            <div className="rm-card-header">
              <h3 className="rm-card-title">
                <Eye size={16} color="var(--rm-primary)" />
                Section B — Watched Items ({data.watches.length})
              </h3>
            </div>

            {data.watches.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12.5 }}>
                You are not watching any Jira issues or projects yet.
              </div>
            ) : (
              <div className="rm-list-stack">
                {data.watches.map((w) => (
                  <div key={w.watchId} className="rm-card-compact">
                    <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="rm-badge rm-badge-primary">
                          {w.watchType === 'issue' ? 'Issue' : 'Project'}
                        </span>
                        <strong className="rm-mono">{w.targetKey}</strong>
                        <span
                          className={`rm-badge ${w.enabled ? 'rm-badge-low' : 'rm-badge-neutral'}`}
                        >
                          {w.enabled ? 'Active' : 'Paused'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <button
                          type="button"
                          className="rm-btn rm-btn-sm"
                          onClick={() => void onToggleWatch(w.watchId, !w.enabled)}
                          title={w.enabled ? 'Pause watch' : 'Resume watch'}
                        >
                          {w.enabled ? <Pause size={12} /> : <Play size={12} />}
                          {w.enabled ? 'Pause' : 'Resume'}
                        </button>
                        {w.watchType === 'issue' && (
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() => onOpenImpactAnalysis(w.targetKey)}
                          >
                            Review
                          </button>
                        )}
                        <button
                          type="button"
                          className="rm-btn rm-btn-sm rm-btn-ghost"
                          onClick={() => void onRemoveWatch(w.watchId)}
                          aria-label={`Remove watch on ${w.targetKey}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {w.targetLabel && (
                      <div style={{ fontSize: 12.5, marginBottom: 4 }}>{w.targetLabel}</div>
                    )}

                    <div className="rm-muted" style={{ fontSize: 11.5, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                      <span>Created: {formatTimestamp(w.createdAt)}</span>
                      <span>Last event: {formatTimestamp(w.lastProcessedEventAt)}</span>
                      <span>Last analysis: {formatTimestamp(w.lastAnalysisAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Section C: Monitoring Activity */}
      {activeSection === 'activity' && (
        <div className="rm-card">
          <div className="rm-card-header">
            <h3 className="rm-card-title">
              <Activity size={16} color="var(--rm-primary)" />
              Section C — Monitoring Activity
            </h3>
            <span className="rm-muted" style={{ fontSize: 12 }}>
              Event receipt, reassessment lifecycle, risk escalations, and error audit trail
            </span>
          </div>

          {data.monitoringActivity.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12.5 }}>
              No monitoring activity recorded yet.
            </div>
          ) : (
            <div className="rm-timeline">
              {data.monitoringActivity.map((ev) => (
                <div key={ev.id} className="rm-timeline-item">
                  <div className="rm-card-compact" style={{ padding: '10px 12px' }}>
                    <div className="rm-flex-between" style={{ marginBottom: 4, gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {monitoringStageBadge(ev.stage)}
                        {ev.issueKey && (
                          <span className="rm-mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--rm-text)' }}>
                            {ev.issueKey}
                          </span>
                        )}
                        {ev.projectKey && (
                          <span className="rm-muted rm-mono" style={{ fontSize: 11 }}>
                            · {ev.projectKey}
                          </span>
                        )}
                      </div>
                      <span className="rm-muted rm-mono" style={{ fontSize: 11 }}>
                        {formatTimestamp(ev.timestamp)}
                      </span>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 2 }}>{ev.title}</div>
                    <div className="rm-muted" style={{ fontSize: 12.5, lineHeight: 1.48 }}>{ev.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section D: Change History & Filters */}
      {activeSection === 'history' && (
        <div className="rm-card">
          <div className="rm-card-header">
            <h3 className="rm-card-title">
              <GitBranch size={16} color="var(--rm-primary)" />
              Section D — Change History
            </h3>
            <span className="rm-muted" style={{ fontSize: 12 }}>
              Showing {filteredHistory.length} of {data.changes.length} recorded event(s)
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(180px, 1.6fr) repeat(5, minmax(110px, 1fr))',
              gap: 8,
              marginBottom: 14,
            }}
          >
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 9,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--rm-muted)',
                }}
              />
              <input
                className="rm-input"
                style={{ paddingLeft: 28 }}
                placeholder="Search issue, field, summary..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <select
              className="rm-select"
              aria-label="Filter by project"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
            >
              <option value="ALL">All projects</option>
              {availableProjects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              className="rm-select"
              aria-label="Filter by issue"
              value={issueFilter}
              onChange={(e) => setIssueFilter(e.target.value)}
            >
              <option value="ALL">All issues</option>
              {availableHistoryIssues.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>

            <select
              className="rm-select"
              aria-label="Filter by date range"
              value={dateRangeFilter}
              onChange={(e) => setDateRangeFilter(e.target.value as 'all' | '24h' | '7d' | '30d')}
            >
              <option value="all">All dates</option>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>

            <select
              className="rm-select"
              aria-label="Filter by change type"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | ChangeCategory)}
            >
              <option value="ALL">All change types</option>
              <option value="structural">Structural</option>
              <option value="dependency">Dependency</option>
              <option value="ownership">Ownership</option>
              <option value="priority">Priority</option>
              <option value="workflow">Workflow</option>
              <option value="documentation">Documentation</option>
              <option value="general">General</option>
            </select>

            <select
              className="rm-select"
              aria-label="Filter by risk level"
              value={riskFilter}
              onChange={(e) => setRiskFilter(e.target.value as 'ALL' | RiskLevel)}
            >
              <option value="ALL">All risk levels</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12.5, padding: '10px 2px' }}>
              No recorded Change Watch events match the current filters.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="rm-table">
                <thead>
                  <tr>
                    <th>Detected</th>
                    <th>Issue</th>
                    <th>Event Type</th>
                    <th>Category</th>
                    <th>Field Changes</th>
                    <th>Status</th>
                    <th>Risk Delta</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((c) => (
                    <tr key={c.changeId}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatTimestamp(c.detectedAt)}</td>
                      <td>
                        <div className="rm-mono" style={{ fontWeight: 650 }}>
                          {c.issueKey}
                        </div>
                        <div className="rm-muted" style={{ fontSize: 11.5 }}>
                          {c.projectKey}
                        </div>
                      </td>
                      <td className="rm-mono" style={{ fontSize: 11.5 }}>
                        {c.eventType}
                      </td>
                      <td>
                        <span className="rm-badge rm-badge-neutral">{c.primaryCategory}</span>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {c.changedFields.slice(0, 2).map((f, idx) => (
                          <div key={`${c.changeId}-h-${idx}`}>
                            <strong>{f.field}:</strong>{' '}
                            <span className="rm-muted">
                              {f.previousValue ?? 'Unavailable'} → {f.newValue ?? 'Unavailable'}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td>{impactStatusBadge(c.impactStatus)}</td>
                      <td>{formatRiskComparison(c)}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() => onOpenImpactAnalysis(c.issueKey)}
                          >
                            Review
                          </button>
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() =>
                              onExploreInWhatIf({
                                issueKey: c.issueKey,
                                changeSummary: c.changedFields
                                  .map(
                                    (f) =>
                                      `${f.field}: ${f.previousValue ?? 'Unavailable'} → ${f.newValue ?? 'Unavailable'}`
                                  )
                                  .join('; '),
                                observedRiskText: c.comparison
                                  ? `Risk ${c.comparison.newRiskScore}/100 (${c.comparison.newRiskLevel})`
                                  : 'Pending comparison',
                              })
                            }
                          >
                            What-if
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
