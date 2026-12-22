import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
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
} from 'lucide-react';
import { RippleMark } from '../../components/RippleMark';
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
  referenceAfterReport?: ReleaseReadinessReport | null;
  completedTaskCount?: number;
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
  referenceAfterReport = null,
  completedTaskCount = 0,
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

  // Concrete, deterministic conditions computed solely from the actual report
  const readinessConditions = useMemo(() => {
    if (!report) return [];
    const items: Array<{ label: string; detail: string; met: boolean; sourceKeys?: string[] }> = [];

    items.push({
      label: 'Clear blocking rule violations',
      detail:
        report.blockingConditions.length === 0
          ? 'No active blocking rules triggered.'
          : `${report.blockingConditions.length} active blocker(s) must be resolved or formally waived.`,
      met: report.blockingConditions.length === 0,
      sourceKeys: Array.from(new Set(report.blockingConditions.flatMap((b) => b.sourceKeys))),
    });

    const missingPassports = report.dimensions.changeReviewPassports.missingPassportIssueKeys;
    const stalePassports = report.dimensions.changeReviewPassports.requiringReassessmentCount;
    const changesReq = report.dimensions.changeReviewPassports.changesRequestedCount;
    const passportsMet = missingPassports.length === 0 && stalePassports === 0 && changesReq === 0;
    items.push({
      label: 'Complete Change Review Passports',
      detail: passportsMet
        ? 'No missing, stale, or rejected Passports in release scope.'
        : [
            missingPassports.length > 0 ? `${missingPassports.length} high-risk issue(s) missing a Passport` : null,
            stalePassports > 0 ? `${stalePassports} Passport(s) awaiting reassessment` : null,
            changesReq > 0 ? `${changesReq} Passport(s) with changes requested` : null,
          ]
            .filter(Boolean)
            .join(' · '),
      met: passportsMet,
      sourceKeys: missingPassports,
    });

    const unresolvedBlockingDeps = report.dimensions.dependencyReadiness.blockingIssuesCount;
    items.push({
      label: 'Resolve active blocking dependencies',
      detail:
        unresolvedBlockingDeps === 0
          ? 'No active blocking dependency links detected.'
          : `${unresolvedBlockingDeps} blocking dependency link(s) remain open.`,
      met: unresolvedBlockingDeps === 0,
    });

    const docsStatus = report.dimensions.documentationReadiness.status;
    items.push({
      label: 'Verify release documentation in Confluence',
      detail:
        docsStatus === 'connected'
          ? report.dimensions.documentationReadiness.detail
          : `Current status: ${docsStatus.replace('_', ' ')} — ${report.dimensions.documentationReadiness.detail}`,
      met: docsStatus === 'connected',
    });

    const unavailSources = report.evidenceCoverage.unavailableSources;
    items.push({
      label: 'Ensure full evidence coverage',
      detail:
        unavailSources.length === 0
          ? `All ${report.evidenceCoverage.checkedSources.length} checked source(s) responded.`
          : `Unavailable source(s): ${unavailSources.map((s) => s.source).join(', ')}.`,
      met: unavailSources.length === 0,
    });

    return items;
  }, [report]);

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

  const handleOpenInRovo = async (intent: 'assess' | 'blockers' | 'remediation' = 'assess') => {
    setRovoFeedback(null);
    const releaseTarget = customReleaseInput.trim() || selectedReleaseName || 'current release';
    const projectTarget = selectedProjectKey || 'PAYMENTS';
    const promptByIntent = {
      assess: `Assess release readiness for project ${projectTarget} release "${releaseTarget}". Identify critical blockers, Change Review Passport status, Change Watch alerts, documentation gaps, and next steps.`,
      blockers: `Explain every blocking condition currently preventing project ${projectTarget} release "${releaseTarget}" from reaching READY, citing exact Jira issue keys, dependencies, and evidence.`,
      remediation: `Review remediation tasks required for project ${projectTarget} release "${releaseTarget}" and suggest prioritized Jira actions (read-only proposals only — do not create issues automatically).`,
    };
    const prompt = promptByIntent[intent];
    const res = await openRovoReleaseReadinessChat({
      projectKey: projectTarget,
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

  const showReferenceComparison =
    Boolean(report) &&
    Boolean(referenceAfterReport) &&
    referenceAfterReport!.releaseName !== report!.releaseName;

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Scope Selection & Action Bar */}
      <section className="rm-card" aria-labelledby="rm-rr-heading">
        <div className="rm-flex-between" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
              <h2 id="rm-rr-heading" className="rm-editorial-heading">
                Release Readiness Assessment
              </h2>
              <span className={`rm-badge ${mode === 'demo' ? 'rm-badge-cobalt' : 'rm-badge-low'}`}>
                {mode === 'demo' ? 'DEMO DATA' : 'LIVE RETRIEVED DATA'}
              </span>
            </div>
            <div className="rm-muted" style={{ fontSize: 13.5, marginTop: 4, maxWidth: '64ch' }}>
              Evaluate Jira release scope, blocking links, deterministic risk scores, Change Watch alerts, Change Review Passports, and Confluence readiness.
            </div>
          </div>

          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() => void handleOpenInRovo('assess')}
            title={
              rovoEnabled
                ? 'Launch RippleMap Agent inside Rovo'
                : 'Prepare Release Readiness prompt for Rovo Agent'
            }
          >
            <Bot size={14} />
            <span>Open in Rovo</span>
          </button>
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
            <span>{isAssessing ? 'Assessing...' : 'Run review'}</span>
          </button>
        </form>

        <div
          className="rm-flex-between"
          style={{ marginTop: 11, flexWrap: 'wrap', gap: 10, fontSize: 12 }}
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
              Demo comparison: <strong>Payment Platform v2.4</strong> (NOT READY) vs{' '}
              <strong>Payment Platform v2.3</strong> (READY)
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
        <section className="rm-card" style={{ padding: 36, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <RippleMark size={48} animated variant="light" />
          <div className="rm-editorial-heading" style={{ fontSize: 22 }}>
            Select a Jira project and release version to evaluate readiness
          </div>
          <div className="rm-muted" style={{ fontSize: 13.5, maxWidth: 620, margin: '0 auto', lineHeight: 1.55 }}>
            RippleMap aggregates real Jira issues, blocking links, deterministic Risk Engine scores, Change Watch alerts, Change Review Passports, and Confluence documentation without auto-modifying any Atlassian records.
          </div>
        </section>
      ) : (
        <>
          {/* Classification Result Hero Decision Panel */}
          <section className="rm-glass-hero">
            <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>
              <div className="rm-flex-center" style={{ gap: 12, flexWrap: 'wrap' }}>
                <span
                  className={`rm-badge rm-mono ${classificationBadgeClass(report.classification)}`}
                  style={{ fontSize: 11.5, padding: '4px 11px', fontWeight: 600 }}
                >
                  {classificationLabel(report.classification)}
                </span>
                <div className="rm-decision-verdict">
                  {report.releaseName}{' '}
                  <span className="rm-mono rm-muted" style={{ fontSize: 13, fontWeight: 400 }}>
                    {report.projectKey}
                  </span>
                </div>
                {report.overallRiskScore !== null && report.overallRiskLevel && (
                  <RiskBadge level={report.overallRiskLevel} score={report.overallRiskScore} />
                )}
              </div>

              <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
                <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
                  Assessed {new Date(report.assessedAt).toLocaleString()}
                </span>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => void handleCopyText(report.formattedReport, true)}
                >
                  <Copy size={12} />
                  <span>{copiedReport ? 'Copied report' : 'Copy 10-section report'}</span>
                </button>
              </div>
            </div>

            <p className="rm-editorial-lead" style={{ marginBottom: 16 }}>
              {report.readinessSummary}
            </p>

            {/* Layered Risk Score Visual Bar */}
            {report.overallRiskScore !== null && (
              <div style={{ marginBottom: 16 }}>
                <div className="rm-flex-between" style={{ marginBottom: 6 }}>
                  <span className="rm-section-kicker">Composite release risk score</span>
                  <span className="rm-mono" style={{ fontSize: 12, color: '#F2F1E9' }}>
                    {report.overallRiskScore} / 100
                  </span>
                </div>
                <div
                  style={{
                    height: 7,
                    borderRadius: 999,
                    background: 'rgba(184, 201, 190, 0.16)',
                    overflow: 'hidden',
                    border: '1px solid rgba(184, 201, 190, 0.18)',
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(4, Math.min(100, report.overallRiskScore))}%`,
                      borderRadius: 999,
                      background:
                        report.overallRiskScore >= 75
                          ? 'linear-gradient(90deg, #D6A968 0%, #C77968 65%, #D88A78 100%)'
                          : report.overallRiskScore >= 45
                            ? 'linear-gradient(90deg, #72A894 0%, #D6A968 100%)'
                            : 'linear-gradient(90deg, #72A894 0%, #76A8A0 100%)',
                      transition: 'width 420ms cubic-bezier(0.22, 0.61, 0.36, 1)',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Hairline Metric Ledger */}
            <div className="rm-summary-strip" style={{ marginBottom: 12 }}>
              <div className="rm-card-compact">
                <div className="rm-stat-label">
                  <span className="rm-stat-dot" style={{ background: '#76A8A0' }} />
                  Release scope
                </div>
                <div className="rm-stat-value">
                  {report.dimensions.issueCompletion.completedIssues}/{report.dimensions.issueCompletion.totalIssues}
                </div>
                <div className="rm-stat-foot">
                  {report.dimensions.issueCompletion.unresolvedIssues} unresolved ·{' '}
                  {report.dimensions.issueCompletion.openHighPriorityIssues} high priority
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">
                  <span
                    className="rm-stat-dot"
                    style={{
                      background:
                        report.blockingConditions.length > 0 ? '#C77968' : '#72A894',
                    }}
                  />
                  Critical blockers
                </div>
                <div
                  className="rm-stat-value"
                  style={{
                    color:
                      report.blockingConditions.length > 0
                        ? '#F0A99A'
                        : '#89C4AE',
                  }}
                >
                  {report.blockingConditions.length}
                </div>
                <div className="rm-stat-foot">
                  {report.nonBlockingConcerns.length} non-blocking concern(s)
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">
                  <span className="rm-stat-dot" style={{ background: '#D6A968' }} />
                  Change Review Passports
                </div>
                <div className="rm-stat-value">
                  {report.dimensions.changeReviewPassports.approvedCount +
                    report.dimensions.changeReviewPassports.verifiedCount}
                  /{report.dimensions.changeReviewPassports.totalPassportsForScope}
                </div>
                <div className="rm-stat-foot">
                  {report.dimensions.changeReviewPassports.missingPassportIssueKeys.length} missing ·{' '}
                  {report.dimensions.changeReviewPassports.requiringReassessmentCount} stale
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-stat-label">
                  <span className="rm-stat-dot" style={{ background: '#72A894' }} />
                  Evidence coverage
                </div>
                <div className="rm-stat-value">{report.evidenceCoverage.coveragePercent}%</div>
                <div className="rm-stat-foot">
                  {report.evidenceCoverage.verifiedEvidenceCount} verified /{' '}
                  {report.evidenceCoverage.evidenceSourcesCount} sources
                </div>
              </div>
            </div>

            {report.classification === 'INSUFFICIENT_DATA' && (
              <div
                className="rm-alert"
                style={{
                  marginBottom: 10,
                  background: 'rgba(214, 169, 104, 0.16)',
                  borderColor: 'rgba(214, 169, 104, 0.48)',
                  color: '#F4DFBC',
                }}
              >
                <HelpCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>Insufficient data is not Ready:</strong> RippleMap could not retrieve enough verified scope or dependency evidence to classify this release safely.
                </div>
              </div>
            )}

            <div className="rm-muted" style={{ fontSize: 12 }}>
              {report.disclaimer}
            </div>
          </section>

          {/* THE RELEASE OUTLOOK — Decision Synthesis Centre */}
          <section className="rm-outlook-panel" aria-labelledby="rm-outlook-heading">
            <div className="rm-card-header" style={{ flexWrap: 'wrap', marginBottom: 16 }}>
              <div>
                <div className="rm-section-kicker" style={{ color: 'var(--rm-turquoise)' }}>
                  THE RELEASE OUTLOOK
                </div>
                <h3 id="rm-outlook-heading" className="rm-editorial-heading" style={{ marginTop: 3 }}>
                  Decision brief for {report.releaseName}
                </h3>
              </div>
              <span className={`rm-badge rm-mono ${classificationBadgeClass(report.classification)}`}>
                {classificationLabel(report.classification)}
              </span>
            </div>

            <div className="rm-grid-2" style={{ gap: 14 }}>
              <div className="rm-card-compact">
                <div className="rm-section-kicker" style={{ color: 'var(--rm-danger)', marginBottom: 6 }}>
                  What is blocking readiness
                </div>
                {report.blockingConditions.length === 0 ? (
                  <div className="rm-muted" style={{ fontSize: 12.5 }}>
                    No blocking conditions triggered in retrieved evidence.
                  </div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12.5, lineHeight: 1.55, color: 'var(--rm-text-secondary)' }}>
                    {report.blockingConditions.slice(0, 4).map((b) => (
                      <li key={`out-b-${b.id}`}>
                        <strong style={{ color: 'var(--rm-text)' }}>{b.title}</strong>
                        {b.sourceKeys.length > 0 && (
                          <span className="rm-mono rm-muted"> ({b.sourceKeys.join(', ')})</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rm-card-compact">
                <div className="rm-section-kicker" style={{ color: 'var(--rm-warning)', marginBottom: 6 }}>
                  Dependencies requiring attention
                </div>
                <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--rm-text-secondary)' }}>
                  <div>
                    <strong className="rm-mono" style={{ color: 'var(--rm-text)' }}>
                      {report.dimensions.dependencyReadiness.blockingIssuesCount}
                    </strong>{' '}
                    blocking link(s) across{' '}
                    <strong className="rm-mono" style={{ color: 'var(--rm-text)' }}>
                      {report.dimensions.dependencyReadiness.totalLinkedDependencies}
                    </strong>{' '}
                    total linked dependencies.
                  </div>
                  {report.dimensions.dependencyReadiness.crossProjectDependencies.length > 0 ? (
                    <div style={{ marginTop: 4 }}>
                      Cross-project:{' '}
                      <span className="rm-mono" style={{ color: 'var(--rm-text)' }}>
                        {report.dimensions.dependencyReadiness.crossProjectDependencies
                          .map((c) => c.projectKey)
                          .join(', ')}
                      </span>
                    </div>
                  ) : (
                    <div className="rm-muted" style={{ marginTop: 4 }}>
                      No cross-project dependencies detected.
                    </div>
                  )}
                </div>
              </div>

              <div className="rm-card-compact">
                <div className="rm-section-kicker" style={{ color: 'var(--rm-high)', marginBottom: 6 }}>
                  Highest-impact issues
                </div>
                {report.issues.filter((i) => !i.resolved).length === 0 ? (
                  <div className="rm-muted" style={{ fontSize: 12.5 }}>
                    No unresolved issues remain in scope.
                  </div>
                ) : (
                  <div className="rm-flex-center" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {report.issues
                      .filter((i) => !i.resolved)
                      .slice(0, 6)
                      .map((issue) => (
                        <button
                          key={`out-i-${issue.key}`}
                          type="button"
                          className="rm-btn rm-btn-sm rm-mono"
                          onClick={() => onInspectIssue(issue.key)}
                        >
                          {issue.key}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              <div className="rm-card-compact">
                <div className="rm-section-kicker" style={{ color: 'var(--rm-primary)', marginBottom: 6 }}>
                  Actions to improve readiness
                </div>
                {report.outstandingActions.length === 0 ? (
                  <div className="rm-muted" style={{ fontSize: 12.5 }}>
                    No further actions required for current release criteria.
                  </div>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12.5, lineHeight: 1.55, color: 'var(--rm-text-secondary)' }}>
                    {report.outstandingActions.slice(0, 3).map((act) => (
                      <li key={`out-a-${act.id}`}>
                        <strong style={{ color: 'var(--rm-text)' }}>{act.title}</strong>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          {/* Action-Oriented Rovo Strip */}
          <section className="rm-rovo-strip" aria-label="Rovo release readiness actions">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Bot size={16} color="var(--rm-primary)" style={{ flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--rm-text)' }}>
                  Rovo Release Agent
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  {rovoEnabled
                    ? 'Launches contextual read-only analysis · Jira writes always require your approval'
                    : 'Prepares contextual prompt for Rovo · read-only recommendations'}
                </div>
              </div>
            </div>
            <div className="rm-flex-center" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="rm-filter-chip"
                onClick={() => void handleOpenInRovo('assess')}
              >
                Assess release readiness
              </button>
              <button
                type="button"
                className="rm-filter-chip"
                onClick={() => void handleOpenInRovo('blockers')}
              >
                Explain blockers
              </button>
              <button
                type="button"
                className="rm-filter-chip"
                onClick={() => void handleOpenInRovo('remediation')}
              >
                Review remediation tasks
              </button>
            </div>
          </section>

          {/* Action-Oriented Rovo Workflow Stage Strip */}
          <section aria-label="Rovo release intelligence workflow stages">
            <div className="rm-workflow-stages">
              <div className="rm-workflow-stage">
                <span className="rm-section-kicker">1. Retrieved facts</span>
                <strong className="rm-mono" style={{ fontSize: 13 }}>
                  {report.evidenceCoverage.checkedSources.length} source(s)
                </strong>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  {report.evidenceCoverage.verifiedEvidenceCount} verified record(s)
                </span>
              </div>
              <div className="rm-workflow-stage">
                <span className="rm-section-kicker">2. Calculated risk</span>
                <strong className="rm-mono" style={{ fontSize: 13 }}>
                  {report.overallRiskScore !== null ? `${report.overallRiskScore}/100` : 'Unavailable'}
                </strong>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  {classificationLabel(report.classification)}
                </span>
              </div>
              <div className="rm-workflow-stage">
                <span className="rm-section-kicker">3. Recommendations</span>
                <strong className="rm-mono" style={{ fontSize: 13 }}>
                  {report.outstandingActions.length} action(s)
                </strong>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  Read-only proposals
                </span>
              </div>
              <div className="rm-workflow-stage">
                <span className="rm-section-kicker">4. Awaiting approval</span>
                <strong className="rm-mono" style={{ fontSize: 13 }}>
                  {report.outstandingActions.filter((a) => a.canCreateJiraTask).length} write(s)
                </strong>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  Explicit confirmation required
                </span>
              </div>
              <div className="rm-workflow-stage">
                <span className="rm-section-kicker">5. Completed</span>
                <strong className="rm-mono" style={{ fontSize: 13 }}>
                  {completedTaskCount} confirmed
                </strong>
                <span className="rm-muted" style={{ fontSize: 11.5 }}>
                  Verified in session log
                </span>
              </div>
            </div>
          </section>

          {/* Signature Strengthening: Why Attention + What Would Make This Release Ready */}
          <div className="rm-grid-2">
            <section className="rm-card">
              <div className="rm-card-header">
                <div>
                  <div className="rm-section-kicker" style={{ color: 'var(--rm-danger)' }}>
                    WHAT IS BLOCKING THIS RELEASE?
                  </div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <ShieldAlert size={17} color="var(--rm-danger)" />
                    Blocking conditions ({report.blockingConditions.length})
                  </h3>
                </div>
              </div>
              {report.blockingConditions.length === 0 ? (
                <div className="rm-flex-center rm-muted" style={{ gap: 6, fontSize: 12.5 }}>
                  <CheckCircle2 size={15} color="var(--rm-success)" />
                  <span>
                    {report.classification === 'INSUFFICIENT_DATA'
                      ? 'No blocking rules fired, but insufficient evidence prevents marking Ready.'
                      : 'No configured release blockers found in retrieved evidence.'}
                  </span>
                </div>
              ) : (
                <div>
                  {report.blockingConditions.map((blk) => (
                    <div key={blk.id} className="rm-ledger-row">
                      <div className="rm-flex-between" style={{ marginBottom: 4, gap: 8 }}>
                        <strong style={{ fontSize: 13 }}>{blk.title}</strong>
                        <span className="rm-badge rm-badge-critical rm-mono">{blk.ruleId}</span>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 6 }}>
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
                <div>
                  <div className="rm-section-kicker">Exit Criteria</div>
                  <h3 className="rm-editorial-heading" style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CheckCircle2 size={17} color="var(--rm-primary)" />
                    What would make this release ready?
                  </h3>
                </div>
              </div>
              <div>
                {readinessConditions.map((cond) => (
                  <div key={cond.label} className="rm-ledger-row">
                    <div className="rm-flex-between" style={{ gap: 8, marginBottom: 2 }}>
                      <strong style={{ fontSize: 12.5 }}>{cond.label}</strong>
                      <span className={`rm-badge ${cond.met ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                        {cond.met ? 'Met' : 'Open'}
                      </span>
                    </div>
                    <div className="rm-muted" style={{ fontSize: 12 }}>
                      {cond.detail}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Before-and-After Remediation View (Strictly Real Data or Clearly Labeled Comparison) */}
          <section className="rm-card">
            <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="rm-section-kicker">
                  {showReferenceComparison ? 'Release Comparison (Demo Baseline)' : 'Remediation Target Delta'}
                </div>
                <h3 className="rm-editorial-heading" style={{ marginTop: 2 }}>
                  {showReferenceComparison
                    ? `Before vs. after: ${report.releaseName} vs. ${referenceAfterReport!.releaseName}`
                    : 'Before vs. after remediation requirements'}
                </h3>
              </div>
              <span className="rm-badge rm-badge-neutral rm-mono">
                {showReferenceComparison
                  ? 'DEMO COMPARISON RECORD'
                  : 'TARGET STATE — NOT A LIVE MEASUREMENT'}
              </span>
            </div>

            {showReferenceComparison && referenceAfterReport ? (
              <div className="rm-grid-2" style={{ gap: 14 }}>
                <div className="rm-card-compact" style={{ background: 'var(--rm-danger-bg)', borderColor: 'var(--rm-danger-border)' }}>
                  <div className="rm-section-kicker" style={{ color: 'var(--rm-danger)', marginBottom: 4 }}>
                    Before · {report.releaseName}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                    {classificationLabel(report.classification)}
                    {report.overallRiskScore !== null ? ` · Risk ${report.overallRiskScore}/100` : ''}
                  </div>
                  <div className="rm-list-stack" style={{ gap: 3, fontSize: 12.5 }}>
                    <div>Blockers: <strong className="rm-mono">{report.blockingConditions.length}</strong></div>
                    <div>Blocking dependencies: <strong className="rm-mono">{report.dimensions.dependencyReadiness.blockingIssuesCount}</strong></div>
                    <div>Unresolved issues: <strong className="rm-mono">{report.dimensions.issueCompletion.unresolvedIssues}</strong></div>
                    <div>Missing Passports: <strong className="rm-mono">{report.dimensions.changeReviewPassports.missingPassportIssueKeys.length}</strong></div>
                  </div>
                </div>

                <div className="rm-card-compact" style={{ background: 'var(--rm-success-bg)', borderColor: 'var(--rm-success-border)' }}>
                  <div className="rm-section-kicker" style={{ color: 'var(--rm-success)', marginBottom: 4 }}>
                    Reference Ready · {referenceAfterReport.releaseName}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                    {classificationLabel(referenceAfterReport.classification)}
                    {referenceAfterReport.overallRiskScore !== null
                      ? ` · Risk ${referenceAfterReport.overallRiskScore}/100`
                      : ''}
                  </div>
                  <div className="rm-list-stack" style={{ gap: 3, fontSize: 12.5 }}>
                    <div>Blockers: <strong className="rm-mono">{referenceAfterReport.blockingConditions.length}</strong></div>
                    <div>Blocking dependencies: <strong className="rm-mono">{referenceAfterReport.dimensions.dependencyReadiness.blockingIssuesCount}</strong></div>
                    <div>Unresolved issues: <strong className="rm-mono">{referenceAfterReport.dimensions.issueCompletion.unresolvedIssues}</strong></div>
                    <div>Missing Passports: <strong className="rm-mono">{referenceAfterReport.dimensions.changeReviewPassports.missingPassportIssueKeys.length}</strong></div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rm-table-wrap">
                <table className="rm-table">
                  <thead>
                    <tr>
                      <th>Readiness Signal</th>
                      <th>Before (Current Retrieved)</th>
                      <th style={{ width: 28 }}></th>
                      <th>After (Target to Clear)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Active blocking rules</td>
                      <td className="rm-mono">{report.blockingConditions.length}</td>
                      <td><ArrowRight size={13} className="rm-muted" /></td>
                      <td className="rm-mono">0</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Blocking dependency links</td>
                      <td className="rm-mono">{report.dimensions.dependencyReadiness.blockingIssuesCount}</td>
                      <td><ArrowRight size={13} className="rm-muted" /></td>
                      <td className="rm-mono">0</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>High-risk issues missing Passports</td>
                      <td className="rm-mono">{report.dimensions.changeReviewPassports.missingPassportIssueKeys.length}</td>
                      <td><ArrowRight size={13} className="rm-muted" /></td>
                      <td className="rm-mono">0</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Passports requiring reassessment</td>
                      <td className="rm-mono">{report.dimensions.changeReviewPassports.requiringReassessmentCount}</td>
                      <td><ArrowRight size={13} className="rm-muted" /></td>
                      <td className="rm-mono">0</td>
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Classification</td>
                      <td className="rm-mono">{classificationLabel(report.classification)}</td>
                      <td><ArrowRight size={13} className="rm-muted" /></td>
                      <td className="rm-mono">READY (after re-running review)</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Non-blocking Concerns & 7-Dimension Signals */}
          <div className="rm-grid-3">
            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <GitBranch size={15} color="var(--rm-primary)" /> Dependencies &amp; Teams
                </h3>
              </div>
              <div className="rm-list-stack" style={{ gap: 6, fontSize: 12.5 }}>
                <div>
                  Linked dependencies:{' '}
                  <strong className="rm-mono">{report.dimensions.dependencyReadiness.totalLinkedDependencies}</strong>{' '}
                  ({report.dimensions.dependencyReadiness.blockingIssuesCount} blocking)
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
                  Analyzed changes:{' '}
                  <strong className="rm-mono">{report.dimensions.changeWatch.recentChangesCount}</strong> · Risk escalations:{' '}
                  <strong className="rm-mono">{report.dimensions.changeWatch.riskEscalationsCount}</strong>
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  Queued / processing (excluded from analyzed count):{' '}
                  {report.dimensions.changeWatch.queuedEventsCount} queued,{' '}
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
                  Passports:{' '}
                  <strong className="rm-mono">{report.dimensions.changeReviewPassports.totalPassportsForScope}</strong>{' '}
                  (Approved: {report.dimensions.changeReviewPassports.approvedCount + report.dimensions.changeReviewPassports.verifiedCount},{' '}
                  Changes Req: {report.dimensions.changeReviewPassports.changesRequestedCount})
                </div>
                <div className="rm-flex-center" style={{ gap: 6 }}>
                  <BookOpen size={13} />
                  <span>
                    Docs: <strong>{report.dimensions.documentationReadiness.status.replace('_', ' ')}</strong>
                  </span>
                </div>
                <div className="rm-muted" style={{ fontSize: 11.5 }}>
                  {report.dimensions.documentationReadiness.detail}
                </div>
              </div>
            </section>
          </div>

          {report.nonBlockingConcerns.length > 0 && (
            <section className="rm-card">
              <div className="rm-card-header">
                <h3 className="rm-card-title">
                  <AlertTriangle size={15} color="var(--rm-warning)" /> Non-blocking concerns &amp; gaps (
                  {report.nonBlockingConcerns.length})
                </h3>
              </div>
              <div>
                {report.nonBlockingConcerns.map((con) => (
                  <div key={con.id} className="rm-ledger-row">
                    <div className="rm-flex-between" style={{ marginBottom: 2, gap: 8 }}>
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
            </section>
          )}

          {/* Outstanding Actions */}
          <section className="rm-card rm-reading-surface">
            <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="rm-section-kicker" style={{ color: 'var(--rm-primary)' }}>
                  WHAT NEEDS TO HAPPEN NEXT?
                </div>
                <h3 className="rm-card-title" style={{ marginTop: 2 }}>
                  <ClipboardCheck size={15} color="var(--rm-primary)" /> Outstanding actions (
                  {report.outstandingActions.length})
                </h3>
              </div>
              <span className="rm-muted" style={{ fontSize: 11.5 }}>
                Read-only recommendations · Jira writes require explicit confirmation
              </span>
            </div>

            {report.outstandingActions.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12.5 }}>
                No outstanding remediation or review actions remain.
              </div>
            ) : (
              <div>
                {report.outstandingActions.map((act) => (
                  <div
                    key={act.id}
                    className="rm-ledger-row rm-flex-between"
                    style={{ gap: 12, flexWrap: 'wrap' }}
                  >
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
                        <strong style={{ fontSize: 13 }}>{act.title}</strong>
                        {act.relatedKey && (
                          <span className="rm-mono rm-muted" style={{ fontSize: 11.5 }}>
                            {act.relatedKey}
                          </span>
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
                        Review &amp; create task
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Release Scope Issues & Evidence Coverage */}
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
                <div className="rm-table-wrap">
                  <table className="rm-table">
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Summary</th>
                        <th>Status</th>
                        <th>Owner</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.issues.map((issue) => (
                        <tr key={issue.key}>
                          <td>
                            <button
                              type="button"
                              className="rm-btn rm-btn-ghost rm-btn-sm rm-mono"
                              style={{ padding: 0 }}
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
                  Source references ({report.sourceReferences.length})
                </h3>
              </div>
              <div className="rm-list-stack" style={{ gap: 10 }}>
                <div style={{ fontSize: 12.5 }}>
                  <strong>Sources checked:</strong>{' '}
                  <span className="rm-muted">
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
