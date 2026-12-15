import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileCheck2,
  GitBranch,
  HelpCircle,
  Play,
  Radar,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { RiskBadge } from '../../components/StatusBadge';
import { openAtlassianUrl, openRovoReleaseReadinessChat } from '../../services/bridgeClient';
import type {
  ReadinessClassification,
  ReadinessRuleConfig,
  RecommendedAction,
  ReleaseProjectOption,
  ReleaseReadinessReport,
  ReleaseScopeVersion,
} from '../../types';

interface ReleaseReadinessPageProps {
  mode: 'live' | 'demo';
  projects: ReleaseProjectOption[];
  versionsByProject: Record<string, ReleaseScopeVersion[]>;
  selectedProjectKey: string;
  selectedReleaseName: string;
  report: ReleaseReadinessReport | null;
  isLoadingProjects: boolean;
  isLoadingVersions: boolean;
  isAssessing: boolean;
  error: string | null;
  rovoEnabled: boolean;
  onSelectProject: (projectKey: string) => void;
  onSelectRelease: (releaseName: string) => void;
  onRunReview: (params: {
    projectKey: string;
    releaseName: string;
    ruleConfig: Partial<ReadinessRuleConfig>;
  }) => void;
  onInspectIssue: (issueKey: string) => void;
  onRequestCreateTask: (action: RecommendedAction) => void;
  onOpenPassports: () => void;
  onOpenChangeWatch: () => void;
}

function classificationBadgeClass(classification: ReadinessClassification): string {
  if (classification === 'READY') return 'rm-badge-low';
  if (classification === 'AT_RISK') return 'rm-badge-medium';
  if (classification === 'NOT_READY') return 'rm-badge-critical';
  return 'rm-badge-neutral';
}

function classificationLabel(classification: ReadinessClassification): string {
  switch (classification) {
    case 'READY':
      return 'READY';
    case 'AT_RISK':
      return 'AT RISK';
    case 'NOT_READY':
      return 'NOT READY';
    case 'INSUFFICIENT_DATA':
      return 'INSUFFICIENT DATA';
  }
}

export const ReleaseReadinessPage: React.FC<ReleaseReadinessPageProps> = ({
  mode,
  projects,
  versionsByProject,
  selectedProjectKey,
  selectedReleaseName,
  report,
  isLoadingProjects,
  isLoadingVersions,
  isAssessing,
  error,
  rovoEnabled,
  onSelectProject,
  onSelectRelease,
  onRunReview,
  onInspectIssue,
  onRequestCreateTask,
  onOpenPassports,
  onOpenChangeWatch,
}) => {
  const [customReleaseInput, setCustomReleaseInput] = useState(selectedReleaseName);
  const [requireConfluenceDocs, setRequireConfluenceDocs] = useState(false);
  const [requireApprovedPassportForHighRisk, setRequireApprovedPassportForHighRisk] =
    useState(true);
  const [rovoFeedback, setRovoFeedback] = useState<{
    message: string;
    prompt?: string;
  } | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const versions = versionsByProject[selectedProjectKey] || [];

  useEffect(() => {
    setCustomReleaseInput(selectedReleaseName);
  }, [selectedReleaseName]);

  const handleSubmitReview = (e: React.FormEvent) => {
    e.preventDefault();
    const targetRelease = customReleaseInput.trim() || selectedReleaseName;
    if (!selectedProjectKey || !targetRelease) return;
    onRunReview({
      projectKey: selectedProjectKey,
      releaseName: targetRelease,
      ruleConfig: {
        requireConfluenceDocumentation: requireConfluenceDocs,
        requireApprovedPassportForHighRisk,
      },
    });
  };

  const handleOpenInRovo = async () => {
    setRovoFeedback(null);
    const releaseTarget = customReleaseInput.trim() || selectedReleaseName || 'current release';
    const prompt = `Assess release readiness for project ${selectedProjectKey || 'PAYMENTS'} release "${releaseTarget}". Identify critical blockers, Change Review Passport status, Change Watch alerts, documentation gaps, and next steps.`;
    const res = await openRovoReleaseReadinessChat({
      projectKey: selectedProjectKey || 'PAYMENTS',
      releaseName: releaseTarget,
      prompt,
    });
    if (res.opened) {
      setRovoFeedback({
        message: 'Opened RippleMap Release Readiness Agent in Atlassian Rovo.',
      });
    } else {
      setRovoFeedback({
        message:
          res.reason ||
          'Rovo chat could not be launched directly from this browser context.',
        prompt: res.promptUsed,
      });
    }
  };

  const handleCopyText = async (text: string, markReport = false) => {
    try {
      await navigator.clipboard.writeText(text);
      if (markReport) {
        setCopiedReport(true);
        setTimeout(() => setCopiedReport(false), 2500);
      } else {
        setRovoFeedback((prev) =>
          prev
            ? { ...prev, message: 'Copied Rovo prompt to clipboard.' }
            : { message: 'Copied prompt to clipboard.' }
        );
      }
    } catch {
      // Clipboard may be blocked in headless contexts
    }
  };

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Scope Selection & Action Bar */}
      <section className="rm-card" aria-labelledby="rm-rr-heading">
        <div className="rm-flex-between" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="rm-flex-center" style={{ gap: 8 }}>
              <h2 id="rm-rr-heading" className="rm-card-title" style={{ fontSize: 15 }}>
                Release Readiness Assessment
              </h2>
              <span className={`rm-badge ${mode === 'demo' ? 'rm-badge-primary' : 'rm-badge-low'}`}>
                {mode === 'demo' ? 'DEMO DATA' : 'LIVE ATLASSIAN'}
              </span>
            </div>
            <div className="rm-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              Evaluate Jira release scope, blocking links, deterministic risk scores, Change Watch alerts, Change Review Passports, and Confluence readiness.
            </div>
          </div>

          <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={handleOpenInRovo}
              title={
                rovoEnabled
                  ? 'Launch RippleMap Agent inside Rovo'
                  : 'Prepare Release Readiness prompt for Rovo Agent'
              }
            >
              <Bot size={14} />
              Open in Rovo
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmitReview}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(180px, 240px) minmax(200px, 260px) minmax(180px, 1fr) auto',
            gap: 8,
            alignItems: 'center',
          }}
        >
          <select
            className="rm-select"
            value={selectedProjectKey}
            disabled={isLoadingProjects || projects.length === 0}
            onChange={(e) => onSelectProject(e.target.value)}
            aria-label="Select Jira project"
          >
            {projects.length === 0 ? (
              <option value="">{isLoadingProjects ? 'Loading projects...' : 'No projects found'}</option>
            ) : (
              projects.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.key} — {p.name}
                </option>
              ))
            )}
          </select>

          <select
            className="rm-select"
            value={versions.some((v) => v.name === customReleaseInput) ? customReleaseInput : ''}
            disabled={isLoadingVersions || !selectedProjectKey}
            onChange={(e) => {
              if (e.target.value) {
                setCustomReleaseInput(e.target.value);
                onSelectRelease(e.target.value);
              }
            }}
            aria-label="Select Jira release version"
          >
            <option value="">
              {isLoadingVersions
                ? 'Loading versions...'
                : versions.length > 0
                  ? 'Select Fix Version...'
                  : 'No Fix Versions returned'}
            </option>
            {versions.map((v) => (
              <option key={v.id || v.name} value={v.name}>
                {v.name}
                {v.released ? ' (Released)' : v.releaseDate ? ` (Due ${v.releaseDate})` : ''}
              </option>
            ))}
          </select>

          <input
            className="rm-input"
            placeholder="Release / Fix Version name (e.g. Payment Platform v2.4)"
            value={customReleaseInput}
            onChange={(e) => setCustomReleaseInput(e.target.value)}
            aria-label="Release or Fix Version name"
          />

          <button
            type="submit"
            className="rm-btn rm-btn-primary"
            disabled={isAssessing || !selectedProjectKey || !customReleaseInput.trim()}
          >
            <Play size={14} />
            {isAssessing ? 'Assessing...' : 'Run readiness review'}
          </button>
        </form>

        <div
          className="rm-flex-between"
          style={{ marginTop: 10, flexWrap: 'wrap', gap: 10, fontSize: 12 }}
        >
          <div className="rm-flex-center" style={{ gap: 14, flexWrap: 'wrap' }}>
            <label className="rm-flex-center" style={{ gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={requireApprovedPassportForHighRisk}
                onChange={(e) => setRequireApprovedPassportForHighRisk(e.target.checked)}
              />
              <span>Require Passport for High/Critical issues</span>
            </label>
            <label className="rm-flex-center" style={{ gap: 6, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={requireConfluenceDocs}
                onChange={(e) => setRequireConfluenceDocs(e.target.checked)}
              />
              <span>Block when Confluence release docs missing</span>
            </label>
          </div>
          {mode === 'demo' && (
            <span className="rm-muted">
              Demo tip: compare <strong>PAYMENTS / Payment Platform v2.4</strong> (NOT READY) vs{' '}
              <strong>Payment Platform v2.3</strong> (READY).
            </span>
          )}
        </div>

        {error && (
          <div className="rm-alert rm-alert-error" style={{ marginTop: 10 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        {rovoFeedback && (
          <div className="rm-alert rm-alert-info" style={{ marginTop: 10, flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            <div className="rm-flex-between">
              <span>{rovoFeedback.message}</span>
              {rovoFeedback.prompt && (
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => void handleCopyText(rovoFeedback.prompt!)}
                >
                  <Copy size={12} /> Copy prompt
                </button>
              )}
            </div>
            {rovoFeedback.prompt && (
              <div className="rm-mono" style={{ fontSize: 11.5, opacity: 0.9 }}>
                {rovoFeedback.prompt}
              </div>
            )}
          </div>
        )}
      </section>

      {!report ? (
        <section className="rm-card" style={{ padding: 24, textAlign: 'center' }}>
          <div style={{ fontWeight: 650, marginBottom: 6 }}>
            Select a Jira project and release version to evaluate readiness
          </div>
          <div className="rm-muted" style={{ fontSize: 12.5 }}>
            RippleMap aggregates real Jira issues, blocking links, deterministic Risk Engine scores, Change Watch alerts, Change Review Passports, and Confluence documentation without auto-modifying any Jira or Confluence records.
          </div>
        </section>
      ) : (
        <>
          {/* Classification Result Banner */}
          <section className="rm-card">
            <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 12, marginBottom: 10 }}>
              <div className="rm-flex-center" style={{ gap: 10, flexWrap: 'wrap' }}>
                <span
                  className={`rm-badge ${classificationBadgeClass(report.classification)}`}
                  style={{ fontSize: 12.5, padding: '4px 10px', fontWeight: 700 }}
                >
                  {classificationLabel(report.classification)}
                </span>
                <strong style={{ fontSize: 15 }}>
                  {report.projectKey} · {report.releaseName}
                </strong>
                {report.overallRiskScore !== null && report.overallRiskLevel && (
                  <RiskBadge level={report.overallRiskLevel} score={report.overallRiskScore} />
                )}
                {report.isDemoData && (
                  <span className="rm-badge rm-badge-primary">DEMO DATA</span>
                )}
              </div>

              <div className="rm-flex-center" style={{ gap: 8 }}>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  Assessed {new Date(report.assessedAt).toLocaleString()}
                </span>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => void handleCopyText(report.formattedReport, true)}
                >
                  <Copy size={12} />
                  {copiedReport ? 'Copied 10-section report' : 'Copy report'}
                </button>
              </div>
            </div>

            <p style={{ margin: '0 0 10px', fontSize: 13 }}>{report.readinessSummary}</p>

            <div className="rm-summary-strip" style={{ marginBottom: 10 }}>
              <div className="rm-card-compact">
                <div className="rm-stat-label">Release scope</div>
                <div className="rm-stat-value">
                  {report.dimensions.issueCompletion.completedIssues}/{report.dimensions.issueCompletion.totalIssues}
                </div>
                <div className="rm-stat-foot">
                  {report.dimensions.issueCompletion.unresolvedIssues} unresolved ·{' '}
                  {report.dimensions.issueCompletion.openHighPriorityIssues} high priority
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">Critical blockers</div>
                <div
                  className="rm-stat-value"
                  style={{
                    color:
                      report.blockingConditions.length > 0
                        ? 'var(--rm-danger)'
                        : 'var(--rm-text)',
                  }}
                >
                  {report.blockingConditions.length}
                </div>
                <div className="rm-stat-foot">
                  {report.nonBlockingConcerns.length} non-blocking concern(s)
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">Change Review Passports</div>
                <div className="rm-stat-value">
                  {report.dimensions.changeReviewPassports.approvedCount +
                    report.dimensions.changeReviewPassports.verifiedCount}
                  /{report.dimensions.changeReviewPassports.totalPassportsForScope}
                </div>
                <div className="rm-stat-foot">
                  {report.dimensions.changeReviewPassports.missingPassportIssueKeys.length} high-risk missing ·{' '}
                  {report.dimensions.changeReviewPassports.requiringReassessmentCount} stale
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">Evidence coverage</div>
                <div className="rm-stat-value">{report.evidenceCoverage.coveragePercent}%</div>
                <div className="rm-stat-foot">
                  {report.evidenceCoverage.verifiedEvidenceCount} verified /{' '}
                  {report.evidenceCoverage.evidenceSourcesCount} sources
                </div>
              </div>
            </div>

            <div className="rm-alert rm-alert-info" style={{ fontSize: 12 }}>
              <HelpCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{report.disclaimer}</span>
            </div>
          </section>

          {/* Blockers & Concerns */}
          <div className="rm-grid-2">
            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <ShieldAlert size={15} color="var(--rm-danger)" /> Critical blockers (
                  {report.blockingConditions.length})
                </h3>
              </div>
              {report.blockingConditions.length === 0 ? (
                <div className="rm-flex-center rm-muted" style={{ gap: 6, fontSize: 12.5 }}>
                  <CheckCircle2 size={14} color="var(--rm-success)" />
                  <span>No configured release blockers found in retrieved evidence.</span>
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {report.blockingConditions.map((blk) => (
                    <div key={blk.id} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 4, gap: 8 }}>
                        <strong style={{ fontSize: 12.5 }}>{blk.title}</strong>
                        <span className="rm-badge rm-badge-critical rm-mono">{blk.ruleId}</span>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12, marginBottom: 6 }}>
                        {blk.detail}
                      </div>
                      {blk.sourceKeys.length > 0 && (
                        <div className="rm-flex-center" style={{ gap: 6, flexWrap: 'wrap' }}>
                          {blk.sourceKeys.map((k) => (
                            <button
                              key={k}
                              type="button"
                              className="rm-btn rm-btn-sm rm-mono"
                              onClick={() => onInspectIssue(k)}
                            >
                              {k}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <AlertTriangle size={15} color="var(--rm-warning)" /> Non-blocking concerns &amp; gaps (
                  {report.nonBlockingConcerns.length})
                </h3>
              </div>
              {report.nonBlockingConcerns.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No additional release concerns flagged.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {report.nonBlockingConcerns.map((con) => (
                    <div key={con.id} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 4, gap: 8 }}>
                        <strong style={{ fontSize: 12.5 }}>{con.title}</strong>
                        <span
                          className={`rm-badge ${
                            con.severity === 'unavailable' ? 'rm-badge-neutral' : 'rm-badge-medium'
                          }`}
                        >
                          {con.severity === 'unavailable' ? 'Unavailable' : 'Concern'}
                        </span>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        {con.detail}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* 7-Dimension Readiness Signals */}
          <div className="rm-grid-3">
            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <GitBranch size={15} color="var(--rm-primary)" /> Dependency &amp; Team Readiness
                </h3>
              </div>
              <div className="rm-list-stack" style={{ gap: 6, fontSize: 12.5 }}>
                <div>
                  Linked dependencies: <strong>{report.dimensions.dependencyReadiness.totalLinkedDependencies}</strong>{' '}
                  ({report.dimensions.dependencyReadiness.blockingIssuesCount} active blocking)
                </div>
                <div>
                  Cross-project exposure:{' '}
                  {report.dimensions.dependencyReadiness.crossProjectDependencies.length > 0
                    ? report.dimensions.dependencyReadiness.crossProjectDependencies
                        .map((c) => `${c.projectKey} (${c.issueKeys.join(', ')})`)
                        .join(' · ')
                    : 'None'}
                </div>
                <div>
                  Unassigned issues:{' '}
                  {report.dimensions.teamReadiness.unassignedIssueKeys.length > 0
                    ? report.dimensions.teamReadiness.unassignedIssueKeys.join(', ')
                    : 'None'}
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  Teams: {report.dimensions.teamReadiness.affectedTeams.length} total (
                  {report.dimensions.teamReadiness.inferredOwnershipCount} inferred)
                </div>
              </div>
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <Radar size={15} color="var(--rm-primary)" /> Change Watch
                </h3>
                <button type="button" className="rm-btn rm-btn-sm" onClick={onOpenChangeWatch}>
                  Open
                </button>
              </div>
              <div className="rm-list-stack" style={{ gap: 6, fontSize: 12.5 }}>
                <div>
                  Analyzed changes: <strong>{report.dimensions.changeWatch.recentChangesCount}</strong> · Risk escalations:{' '}
                  <strong>{report.dimensions.changeWatch.riskEscalationsCount}</strong>
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  Queued / processing (not counted as analyzed): {report.dimensions.changeWatch.queuedEventsCount} queued,{' '}
                  {report.dimensions.changeWatch.failedEventsCount} failed
                </div>
                {report.dimensions.changeWatch.items.slice(0, 3).map((cw) => (
                  <div key={cw.changeId} className="rm-card-compact" style={{ padding: '6px 8px' }}>
                    <span className="rm-mono" style={{ fontWeight: 700 }}>{cw.issueKey}</span> ·{' '}
                    {cw.impactStatus.replace('_', ' ')}
                    {cw.riskDelta !== undefined ? ` (${cw.riskDelta >= 0 ? '+' : ''}${cw.riskDelta} pts)` : ''}
                  </div>
                ))}
              </div>
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <FileCheck2 size={15} color="var(--rm-primary)" /> Passports &amp; Docs
                </h3>
                <button type="button" className="rm-btn rm-btn-sm" onClick={onOpenPassports}>
                  Open
                </button>
              </div>
              <div className="rm-list-stack" style={{ gap: 6, fontSize: 12.5 }}>
                <div>
                  Passports in scope: <strong>{report.dimensions.changeReviewPassports.totalPassportsForScope}</strong>{' '}
                  (Approved: {report.dimensions.changeReviewPassports.approvedCount + report.dimensions.changeReviewPassports.verifiedCount},{' '}
                  Changes Req: {report.dimensions.changeReviewPassports.changesRequestedCount})
                </div>
                <div className="rm-flex-center" style={{ gap: 6 }}>
                  <BookOpen size={13} />
                  <span>
                    Docs status: <strong>{report.dimensions.documentationReadiness.status.replace('_', ' ')}</strong>
                  </span>
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  {report.dimensions.documentationReadiness.detail}
                </div>
              </div>
            </section>
          </div>

          {/* Outstanding Actions (Read-only default; task creation requires confirmation modal) */}
          <section className="rm-card">
            <div className="rm-card-header">
              <h3 className="rm-card-title">
                <ClipboardCheck size={15} color="var(--rm-primary)" /> Outstanding actions (
                {report.outstandingActions.length})
              </h3>
              <span className="rm-muted" style={{ fontSize: 11.5 }}>
                Read-only by default · Jira writes require explicit confirmation
              </span>
            </div>

            {report.outstandingActions.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12.5 }}>
                No outstanding remediation or review actions remain.
              </div>
            ) : (
              <div className="rm-list-stack" style={{ gap: 8 }}>
                {report.outstandingActions.map((act) => (
                  <div key={act.id} className="rm-card-compact rm-flex-between" style={{ gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div className="rm-flex-center" style={{ gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
                        <span
                          className={`rm-badge ${
                            act.priority === 'Critical'
                              ? 'rm-badge-critical'
                              : act.priority === 'High'
                                ? 'rm-badge-high'
                                : 'rm-badge-medium'
                          }`}
                        >
                          {act.priority}
                        </span>
                        <strong style={{ fontSize: 12.5 }}>{act.title}</strong>
                        {act.relatedKey && (
                          <span className="rm-badge rm-badge-neutral rm-mono">{act.relatedKey}</span>
                        )}
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        Owner: {act.owner} · {act.reason}
                      </div>
                    </div>

                    {act.canCreateJiraTask && act.suggestedTask && (
                      <button
                        type="button"
                        className="rm-btn rm-btn-sm"
                        onClick={() =>
                          onRequestCreateTask({
                            id: act.id,
                            title: act.title,
                            explanation: act.reason,
                            reason: act.reason,
                            category: 'release_review',
                            priority: act.priority,
                            targetOwnerOrTeam: act.owner,
                            relatedKey: act.relatedKey,
                            relatedUrl: act.relatedUrl,
                            suggestedNextStep: act.reason,
                            evidenceIds: [],
                            canCreateJiraTask: true,
                            suggestedTask: act.suggestedTask,
                          })
                        }
                      >
                        Create Jira Task
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Release Scope Issues Table & Evidence Coverage */}
          <div className="rm-grid-2">
            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">Release scope issues ({report.issues.length})</h3>
              </div>
              {report.issues.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No Jira issues retrieved for this release scope.
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="rm-table">
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Summary</th>
                        <th>Status</th>
                        <th>Priority</th>
                        <th>Owner</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.issues.map((issue) => (
                        <tr key={issue.key}>
                          <td>
                            <button
                              type="button"
                              className="rm-btn rm-btn-sm rm-mono"
                              onClick={() => onInspectIssue(issue.key)}
                            >
                              {issue.key}
                            </button>
                          </td>
                          <td>{issue.summary}</td>
                          <td>
                            <span
                              className={`rm-badge ${
                                issue.resolved ? 'rm-badge-low' : 'rm-badge-medium'
                              }`}
                            >
                              {issue.status}
                            </span>
                          </td>
                          <td>{issue.priority}</td>
                          <td>{issue.assigneeName || 'Unassigned'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  Supporting evidence &amp; rule audit ({report.sourceReferences.length} sources)
                </h3>
              </div>
              <div className="rm-list-stack" style={{ gap: 8 }}>
                <div>
                  <strong style={{ fontSize: 12 }}>Sources checked:</strong>{' '}
                  <span className="rm-muted" style={{ fontSize: 12 }}>
                    {report.evidenceCoverage.checkedSources.join(', ') || 'None'}
                  </span>
                </div>
                {report.evidenceCoverage.unavailableSources.length > 0 && (
                  <div className="rm-alert rm-alert-error" style={{ fontSize: 12 }}>
                    <div>
                      <strong>Unavailable / unauthorized sources:</strong>{' '}
                      {report.evidenceCoverage.unavailableSources
                        .map((u) => `${u.source} (${u.reason})`)
                        .join('; ')}
                    </div>
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {report.sourceReferences.slice(0, 12).map((ref) => (
                    <button
                      key={`${ref.system}:${ref.key}`}
                      type="button"
                      className="rm-btn rm-btn-sm"
                      onClick={() => {
                        if (ref.url) openAtlassianUrl(ref.url, ref.key);
                      }}
                      disabled={!ref.url}
                      title={ref.label}
                    >
                      <span className="rm-mono">{ref.key}</span>
                      <span className="rm-muted">
                        ({ref.verified ? ref.system : 'inferred'})
                      </span>
                      {ref.url && <ExternalLink size={11} />}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
