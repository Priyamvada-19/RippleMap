import React, { useMemo, useState } from 'react';
import { AlertTriangle, FileWarning, Layers, Users } from 'lucide-react';
import { RiskMeter } from '../../components/RiskMeter';
import { RiskBadge, SourceBadge, TierBadge } from '../../components/StatusBadge';
import type {
  AnalysisHistoryItem,
  ImpactAnalysis,
  RecommendedAction,
  RiskLevel,
  SettingsConfig,
} from '../../types';

interface RiskAnalysisPageProps {
  analysis: ImpactAnalysis | null;
  history: AnalysisHistoryItem[];
  settings: SettingsConfig;
  initialSeverityFilter?: 'ALL' | 'HIGH_CRIT';
  onInspectIssue: (issueKey: string) => void;
  onRequestCreateTask: (rec: RecommendedAction) => void;
}

export const RiskAnalysisPage: React.FC<RiskAnalysisPageProps> = ({
  analysis,
  history,
  settings,
  initialSeverityFilter = 'ALL',
  onInspectIssue,
  onRequestCreateTask,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | 'HIGH_CRIT'>(initialSeverityFilter);
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [ownerFilter, setOwnerFilter] = useState('ALL');

  const nodes = analysis?.nodes ?? [];

  const filterOptions = useMemo(() => {
    const projects = Array.from(
      new Set([
        ...history.map((h) => h.projectKey),
        ...nodes.map((n) => n.projectKey).filter((x): x is string => Boolean(x)),
      ])
    );
    const owners = Array.from(
      new Set(nodes.map((n) => n.ownerName).filter((x): x is string => Boolean(x)))
    );
    return { projects, owners };
  }, [history, nodes]);

  const filteredHistory = useMemo(() => {
    return history.filter((h) => {
      if (projectFilter !== 'ALL' && h.projectKey !== projectFilter) return false;
      if (severityFilter === 'HIGH_CRIT' && h.riskLevel !== 'High' && h.riskLevel !== 'Critical') {
        return false;
      }
      return true;
    });
  }, [history, projectFilter, severityFilter]);

  const filteredNodes = useMemo(() => {
    return nodes.filter((n) => {
      if (projectFilter !== 'ALL' && n.projectKey !== projectFilter) return false;
      if (ownerFilter !== 'ALL' && n.ownerName !== ownerFilter) return false;
      if (severityFilter === 'HIGH_CRIT' && n.riskLevel !== 'High' && n.riskLevel !== 'Critical') {
        return false;
      }
      return true;
    });
  }, [nodes, ownerFilter, projectFilter, severityFilter]);

  if (!analysis && history.length === 0) {
    return (
      <div className="rm-card">
        <h2 className="rm-card-title">Risk & Dependencies</h2>
        <p className="rm-muted">
          No impact reviews have been recorded yet. Start a change review from Overview or Impact Explorer to inspect risk calculations and dependencies.
        </p>
      </div>
    );
  }

  const criticalChangesCount = history.filter((h) => h.riskLevel === 'Critical').length;
  const highRiskChangesCount = history.filter((h) => h.riskLevel === 'High').length;
  const unresolvedDepsCount = (analysis?.edges ?? []).filter(
    (e) => e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY'
  ).length;
  const crossTeamCount = analysis?.teams.length ?? 0;
  const docNodes = nodes.filter((n) => n.entityType === 'confluence_page');
  const missingReviewRecs = (analysis?.recommendations ?? []).filter(
    (r) => r.category === 'security_review' || r.category === 'qa_testing'
  );

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      {/* Summary Strip */}
      <div className="rm-summary-strip">
        <div className="rm-card-compact">
          <div className="rm-stat-label">Critical changes</div>
          <div className="rm-stat-value" style={{ color: criticalChangesCount > 0 ? 'var(--rm-danger)' : undefined }}>
            {criticalChangesCount}
          </div>
          <div className="rm-stat-foot">Application score 80–100</div>
        </div>
        <div className="rm-card-compact">
          <div className="rm-stat-label">High-risk changes</div>
          <div className="rm-stat-value" style={{ color: highRiskChangesCount > 0 ? 'var(--rm-high)' : undefined }}>
            {highRiskChangesCount}
          </div>
          <div className="rm-stat-foot">Application score 60–79</div>
        </div>
        <div className="rm-card-compact">
          <div className="rm-stat-label">Blocking links (active review)</div>
          <div className="rm-stat-value">{unresolvedDepsCount}</div>
          <div className="rm-stat-foot">{crossTeamCount} teams in scope</div>
        </div>
        <div className="rm-card-compact">
          <div className="rm-stat-label">Review & doc gaps</div>
          <div className="rm-stat-value">{missingReviewRecs.length + docNodes.length}</div>
          <div className="rm-stat-foot">
            {missingReviewRecs.length} missing review(s) · {docNodes.length} doc(s)
          </div>
        </div>
      </div>

      {/* Reviewed Changes Risk Table */}
      <section className="rm-card">
        <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
          <h2 className="rm-editorial-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Layers size={17} color="var(--rm-primary)" /> Reviewed Changes &amp; Risk Register
          </h2>
          <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
            <select
              className="rm-select"
              style={{ width: 150 }}
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label="Filter by project"
            >
              <option value="ALL">All Projects</option>
              {filterOptions.projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              className="rm-select"
              style={{ width: 170 }}
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'ALL' | 'HIGH_CRIT')}
              aria-label="Filter by severity"
            >
              <option value="ALL">All Severities</option>
              <option value="HIGH_CRIT">High & Critical only</option>
            </select>
            <select
              className="rm-select"
              style={{ width: 160 }}
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              aria-label="Filter by owner"
            >
              <option value="ALL">All Owners</option>
              {filterOptions.owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredHistory.length === 0 ? (
          <div className="rm-muted">No reviews match the selected filters.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="rm-table">
              <thead>
                <tr>
                  <th>Issue</th>
                  <th>Risk score</th>
                  <th>Severity</th>
                  <th>Affected components</th>
                  <th>Affected teams</th>
                  <th>Top contributing factors</th>
                  <th>Recommended action</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistory.map((item) => {
                  const isSelected = analysis?.rootIssue.key === item.issueKey;
                  const topFactors = isSelected
                    ? [...analysis.risk.factors]
                        .sort((a, b) => b.weightedContribution - a.weightedContribution)
                        .slice(0, 2)
                        .map((f) => f.name)
                        .join(', ')
                    : 'Click row to inspect factors';
                  const topRec = isSelected ? analysis.recommendations[0] : undefined;

                  return (
                    <tr
                      key={item.analysisId}
                      className={isSelected ? 'selected-row' : ''}
                      style={{ cursor: 'pointer' }}
                      onClick={() => onInspectIssue(item.issueKey)}
                    >
                      <td>
                        <span className="rm-mono" style={{ fontWeight: 700 }}>
                          {item.issueKey}
                        </span>
                        <div className="rm-muted" style={{ fontSize: 11.5, maxWidth: 220 }}>
                          {item.issueSummary}
                        </div>
                      </td>
                      <td>
                        <strong>{item.overallScore}</strong>/100
                      </td>
                      <td>
                        <RiskBadge level={item.riskLevel} />
                      </td>
                      <td>
                        {isSelected
                          ? analysis.rootIssue.components.join(', ') || 'None'
                          : `${item.connectedEntities} connected`}
                      </td>
                      <td>{item.affectedTeams}</td>
                      <td style={{ maxWidth: 210 }}>{topFactors}</td>
                      <td>
                        {topRec ? (
                          <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12 }}>{topRec.title}</span>
                            {topRec.canCreateJiraTask && !topRec.executedIssueKey && (
                              <button
                                type="button"
                                className="rm-btn rm-btn-sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onRequestCreateTask(topRec);
                                }}
                              >
                                Create task
                              </button>
                            )}
                          </div>
                        ) : (
                          <button type="button" className="rm-btn rm-btn-sm">
                            Inspect calculation
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Explainable Risk Calculation for Selected Review */}
      {analysis && (
        <>
          <div className="rm-grid-2">
            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-editorial-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <AlertTriangle size={17} color="var(--rm-high)" /> Explainable Risk Calculation
                </h2>
              </div>
              <RiskMeter risk={analysis.risk} />
              <p className="rm-editorial-lead" style={{ marginTop: 12, marginBottom: 8 }}>{analysis.risk.summary}</p>
              <div className="rm-muted" style={{ fontSize: 12.5, marginBottom: 10 }}>
                {analysis.risk.classificationNotice}
              </div>
              {analysis.risk.missingEvidenceNotes.length > 0 && (
                <div className="rm-alert rm-alert-warn" style={{ fontSize: 12 }}>
                  <div>
                    <strong>Uncertainty & missing data:</strong>{' '}
                    {analysis.risk.missingEvidenceNotes.join(' ')}
                  </div>
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-editorial-heading">Configured Factor Weights</h2>
              </div>
              <div className="rm-list-stack" style={{ gap: 9 }}>
                {analysis.risk.factors.map((f) => {
                  const color =
                    f.rawScore >= 75
                      ? 'var(--rm-danger)'
                      : f.rawScore >= 50
                        ? 'var(--rm-warning)'
                        : 'var(--rm-success)';
                  return (
                    <div key={f.id}>
                      <div className="rm-flex-between" style={{ fontSize: 12, marginBottom: 3 }}>
                        <span>
                          <strong>{f.name}</strong> (weight {f.weight}%)
                          {!f.dataAvailable && (
                            <span className="rm-muted"> · partial/missing data</span>
                          )}
                        </span>
                        <span>
                          Raw {f.rawScore}/100 · <strong>+{f.weightedContribution}</strong>
                        </span>
                      </div>
                      <div className="rm-meter-track">
                        <div className="rm-meter-fill" style={{ width: `${f.rawScore}%`, background: color }} />
                      </div>
                      <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        {f.explanation}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="rm-muted" style={{ fontSize: 11, marginTop: 10 }}>
                Active configured weights sum to{' '}
                {settings.weights.directDependencyImpact +
                  settings.weights.crossTeamImpact +
                  settings.weights.priorityAndSeverity +
                  settings.weights.releaseAndDeadlineProximity +
                  settings.weights.documentationAndReviewGaps +
                  settings.weights.dependencyStaleness}
                %. Adjust in Settings.
              </div>
            </section>
          </div>

          {/* Connected Dependencies + Cross-team & Doc gaps */}
          <div className="rm-grid-2">
            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-card-title">
                  <Users size={15} /> Cross-Team Exposure ({analysis.teams.length})
                </h2>
              </div>
              {analysis.teams.length === 0 ? (
                <div className="rm-muted">No cross-team dependencies identified.</div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {analysis.teams.map((t) => (
                    <div
                      key={t.id}
                      className="rm-flex-between"
                      style={{ paddingBottom: 8, borderBottom: '1px solid var(--rm-border)' }}
                    >
                      <div>
                        <div className="rm-flex-center">
                          <strong>{t.name}</strong>
                          <span className={`rm-badge ${t.verified ? 'rm-badge-primary' : 'rm-badge-medium'}`}>
                            {t.verified ? 'Verified' : 'Inferred'}
                          </span>
                        </div>
                        <div className="rm-muted" style={{ fontSize: 12 }}>{t.reason}</div>
                      </div>
                      <RiskBadge level={t.highestRisk} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rm-card">
              <div className="rm-card-header">
                <h2 className="rm-card-title">
                  <FileWarning size={15} /> Documentation & Review Gaps
                </h2>
              </div>
              {docNodes.length === 0 && missingReviewRecs.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No documentation matches or missing review flags recorded on this issue.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {docNodes.map((doc) => (
                    <div key={doc.id} className="rm-card-compact">
                      <div className="rm-flex-between">
                        <strong style={{ fontSize: 12.5 }}>{doc.label}</strong>
                        <RiskBadge level={doc.riskLevel} />
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12, marginTop: 3 }}>
                        {doc.impactExplanation}
                      </div>
                    </div>
                  ))}
                  {missingReviewRecs.map((rec) => (
                    <div key={rec.id} className="rm-card-compact">
                      <div className="rm-flex-between">
                        <strong style={{ fontSize: 12.5 }}>{rec.title}</strong>
                        <span className="rm-badge rm-badge-medium">{rec.priority}</span>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 12, marginTop: 3 }}>
                        {rec.explanation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Filtered Entity Dependency Details */}
          <section className="rm-card">
            <div className="rm-card-header">
              <h2 className="rm-card-title">
                Connected Entities for {analysis.rootIssue.key} ({filteredNodes.length})
              </h2>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="rm-table">
                <thead>
                  <tr>
                    <th>Entity</th>
                    <th>Verification & Source</th>
                    <th>Relationship</th>
                    <th>Owner</th>
                    <th>Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredNodes.map((n) => (
                    <tr key={n.id}>
                      <td>
                        <strong>{n.key}</strong>
                        <div className="rm-muted" style={{ fontSize: 11.5 }}>{n.impactExplanation}</div>
                      </td>
                      <td>
                        <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
                          <TierBadge tier={n.tier} verified={n.verified} />
                          <SourceBadge source={n.sourceSystem} />
                        </div>
                      </td>
                      <td>{n.relationshipToRoot}</td>
                      <td>{n.ownerName || 'Unknown'}</td>
                      <td>
                        <RiskBadge level={n.riskLevel as RiskLevel} score={n.riskScore} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
