import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { NodeDetailsDrawer } from '../../components/NodeDetailsDrawer';
import { RiskMeter } from '../../components/RiskMeter';
import {
  ConfidenceBadge,
  RiskBadge,
  SourceBadge,
  TierBadge,
} from '../../components/StatusBadge';
import { openAtlassianUrl } from '../../services/bridgeClient';
import type {
  ImpactAnalysis,
  ImpactNode,
  IssueSummaryItem,
  RecommendedAction,
} from '../../types';
import { DependencyGraph } from './DependencyGraph';

interface ImpactExplorerPageProps {
  mode: 'live' | 'demo';
  issues: IssueSummaryItem[];
  selectedIssueKey: string;
  analysis: ImpactAnalysis | null;
  isAnalyzing: boolean;
  error: string | null;
  selectedNodeIdExternal?: string | null;
  onSelectAndAnalyze: (issueKey: string, forceRefresh?: boolean) => void;
  onRequestCreateTask: (rec: RecommendedAction) => void;
  onOpenNewReview: () => void;
  onCreatePassportFromIssue?: (issueKey: string) => void;
}

export const ImpactExplorerPage: React.FC<ImpactExplorerPageProps> = ({
  mode,
  issues,
  selectedIssueKey,
  analysis,
  isAnalyzing,
  error,
  onSelectAndAnalyze,
  onRequestCreateTask,
  onOpenNewReview,
  onCreatePassportFromIssue,
}) => {
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [selectedNode, setSelectedNode] = useState<ImpactNode | null>(null);
  const [drawerNode, setDrawerNode] = useState<ImpactNode | null>(null);
  const [rightTab, setRightTab] = useState<'inspect' | 'evidence' | 'actions'>('inspect');
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);

  const projects = useMemo(
    () => ['ALL', ...Array.from(new Set(issues.map((i) => i.projectKey)))],
    [issues]
  );

  const filteredIssues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return issues.filter((i) => {
      if (projectFilter !== 'ALL' && i.projectKey !== projectFilter) return false;
      if (q && !`${i.key} ${i.summary} ${i.assigneeName || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [issues, projectFilter, search]);

  const linkedIssueNodes = useMemo(
    () =>
      (analysis?.nodes ?? []).filter(
        (n) => n.entityType === 'issue' && n.key !== analysis?.rootIssue.key
      ),
    [analysis]
  );

  const highestRiskDependency = useMemo(() => {
    if (!analysis) return null;
    const nonRoot = analysis.nodes.filter((n) => n.id !== `issue:${analysis.rootIssue.key}`);
    return [...nonRoot].sort((a, b) => b.riskScore - a.riskScore)[0] ?? null;
  }, [analysis]);

  const activeInspectionNode = useMemo(() => {
    if (!analysis) return null;
    if (selectedNode && analysis.nodes.some((n) => n.id === selectedNode.id)) {
      return selectedNode;
    }
    return analysis.nodes.find((n) => n.id === `issue:${analysis.rootIssue.key}`) ?? null;
  }, [analysis, selectedNode]);

  const matchedEvidenceForActive = useMemo(() => {
    if (!analysis || !activeInspectionNode) return [];
    return analysis.evidence.filter((ev) => activeInspectionNode.evidenceIds.includes(ev.id));
  }, [activeInspectionNode, analysis]);

  return (
    <div className="rm-explorer-layout">
      {/* LEFT PANEL — Issue context & controls */}
      <section className="rm-card rm-panel-scroll" aria-label="Issue context and controls">
        <div className="rm-card-header">
          <h2 className="rm-card-title">Issue Context</h2>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={onOpenNewReview}
          >
            Lookup
          </button>
        </div>

        {analysis ? (
          <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)', marginBottom: 12 }}>
            <div className="rm-flex-between" style={{ marginBottom: 4 }}>
              <strong className="rm-mono" style={{ fontSize: 13.5 }}>
                {analysis.rootIssue.key}
              </strong>
              <span className="rm-badge rm-badge-neutral">{analysis.rootIssue.status}</span>
            </div>
            <div style={{ fontWeight: 600, fontSize: 12.5, marginBottom: 6 }}>
              {analysis.rootIssue.summary}
            </div>
            <div className="rm-muted" style={{ fontSize: 11.5, display: 'grid', gap: 2 }}>
              <div>Project: {analysis.rootIssue.projectName}</div>
              <div>Priority: {analysis.rootIssue.priority}</div>
              <div>Assignee: {analysis.rootIssue.assigneeName || 'Unassigned'}</div>
              <div>Linked issues: {linkedIssueNodes.length}</div>
            </div>
            {analysis.rootIssue.description && (
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--rm-text-secondary)',
                  marginTop: 7,
                  paddingTop: 7,
                  borderTop: '1px solid var(--rm-border)',
                }}
              >
                {analysis.rootIssue.description.slice(0, 140)}
                {analysis.rootIssue.description.length > 140 ? '…' : ''}
              </div>
            )}
            <button
              type="button"
              className="rm-btn rm-btn-primary rm-btn-sm"
              style={{ width: '100%', marginTop: 9 }}
              disabled={isAnalyzing}
              onClick={() => onSelectAndAnalyze(analysis.rootIssue.key, true)}
            >
              <RefreshCw size={12} />
              {isAnalyzing ? 'Refreshing review...' : 'Re-run change review'}
            </button>
            {onCreatePassportFromIssue && (
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                style={{ width: '100%', marginTop: 6 }}
                onClick={() => onCreatePassportFromIssue(analysis.rootIssue.key)}
              >
                <FileCheck2 size={12} />
                Create Change Review Passport
              </button>
            )}
          </div>
        ) : null}

        <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 6 }}>
          Switch workspace issue
        </div>
        <div className="rm-list-stack" style={{ gap: 7, marginBottom: 10 }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 9, top: 10, color: 'var(--rm-muted)' }}
            />
            <input
              className="rm-input"
              style={{ paddingLeft: 27 }}
              placeholder="Filter issues..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="rm-select"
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
        </div>

        <div className="rm-list-stack" style={{ gap: 6 }}>
          {filteredIssues.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12 }}>
              No matching issues listed. Use Lookup above to review any Jira issue key.
            </div>
          ) : (
            filteredIssues.map((issue) => (
              <button
                key={issue.key}
                type="button"
                className={`rm-issue-row ${selectedIssueKey === issue.key ? 'selected' : ''}`}
                style={{ textAlign: 'left', width: '100%' }}
                onClick={() => onSelectAndAnalyze(issue.key)}
              >
                <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                  <span className="rm-mono" style={{ fontWeight: 700, fontSize: 12 }}>
                    {issue.key}
                  </span>
                  <span className="rm-badge rm-badge-neutral">{issue.priority}</span>
                </div>
                <div style={{ fontSize: 12, fontWeight: 500 }}>{issue.summary}</div>
              </button>
            ))
          )}
        </div>
      </section>

      {/* CENTER — Interactive Dependency Graph */}
      <section aria-label="Interactive dependency graph">
        {error && (
          <div className="rm-alert rm-alert-error" style={{ marginBottom: 10 }}>
            <ShieldAlert size={15} />
            <span>{error}</span>
          </div>
        )}
        {isAnalyzing ? (
          <div className="rm-card" style={{ minHeight: 580, padding: 24 }}>
            <div className="rm-skeleton" style={{ height: 22, width: 240, marginBottom: 14 }} />
            <div className="rm-skeleton" style={{ height: 480, width: '100%' }} />
          </div>
        ) : !analysis ? (
          <div
            className="rm-card"
            style={{ minHeight: 580, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <div style={{ textAlign: 'center', maxWidth: 400 }}>
              <h3 style={{ marginTop: 0 }}>Select or look up a Jira issue</h3>
              <p className="rm-muted">
                RippleMap traverses verified Jira links, Confluence specs, and Teamwork Graph connections to visualize downstream impact.
              </p>
              <button type="button" className="rm-btn rm-btn-primary" onClick={onOpenNewReview}>
                New Impact Review
              </button>
            </div>
          </div>
        ) : (
          <DependencyGraph
            analysis={analysis}
            selectedNodeId={activeInspectionNode?.id ?? null}
            onSelectNode={(node) => {
              setSelectedNode(node);
              setRightTab('inspect');
            }}
          />
        )}
      </section>

      {/* RIGHT PANEL — Impact Inspection, Evidence & Suggested Next Steps */}
      <section className="rm-card rm-panel-scroll" aria-label="Impact inspection and evidence panel">
        {!analysis ? (
          <div className="rm-muted">No impact review loaded.</div>
        ) : (
          <div className="rm-list-stack" style={{ gap: 12 }}>
            <RiskMeter risk={analysis.risk} compact />

            {/* Compact Impact Summary Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                gap: 6,
              }}
            >
              <div className="rm-card-compact" style={{ padding: '6px 8px', textAlign: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{analysis.stats.directCount}</div>
                <div className="rm-muted" style={{ fontSize: 10.5 }}>Direct</div>
              </div>
              <div className="rm-card-compact" style={{ padding: '6px 8px', textAlign: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{analysis.stats.indirectCount}</div>
                <div className="rm-muted" style={{ fontSize: 10.5 }}>Indirect</div>
              </div>
              <div className="rm-card-compact" style={{ padding: '6px 8px', textAlign: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{analysis.stats.inferredCount}</div>
                <div className="rm-muted" style={{ fontSize: 10.5 }}>Inferred</div>
              </div>
              <div className="rm-card-compact" style={{ padding: '6px 8px', textAlign: 'center' }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{analysis.stats.affectedTeamsCount}</div>
                <div className="rm-muted" style={{ fontSize: 10.5 }}>Teams</div>
              </div>
            </div>

            {highestRiskDependency && (
              <div
                className="rm-card-compact"
                style={{ cursor: 'pointer', background: 'var(--rm-surface-subtle)' }}
                onClick={() => setSelectedNode(highestRiskDependency)}
              >
                <div className="rm-muted" style={{ fontSize: 11 }}>Highest-risk dependency</div>
                <div className="rm-flex-between" style={{ marginTop: 2 }}>
                  <strong style={{ fontSize: 12.5 }}>{highestRiskDependency.key}</strong>
                  <RiskBadge level={highestRiskDependency.riskLevel} score={highestRiskDependency.riskScore} />
                </div>
              </div>
            )}

            {/* Tabs */}
            <div className="rm-flex-center" style={{ gap: 5, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`rm-btn rm-btn-sm ${rightTab === 'inspect' ? 'rm-btn-primary' : ''}`}
                onClick={() => setRightTab('inspect')}
              >
                Inspection
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn-sm ${rightTab === 'evidence' ? 'rm-btn-primary' : ''}`}
                onClick={() => setRightTab('evidence')}
              >
                Impact evidence ({analysis.evidence.length})
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn-sm ${rightTab === 'actions' ? 'rm-btn-primary' : ''}`}
                onClick={() => setRightTab('actions')}
              >
                Next steps ({analysis.recommendations.length})
              </button>
            </div>

            {rightTab === 'inspect' && activeInspectionNode && (
              <div className="rm-list-stack" style={{ gap: 10 }}>
                <div className="rm-card-compact">
                  <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                    <span className="rm-muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>
                      {activeInspectionNode.entityType.replace('_', ' ')}
                    </span>
                    <button
                      type="button"
                      className="rm-btn rm-btn-ghost rm-btn-sm"
                      onClick={() => setDrawerNode(activeInspectionNode)}
                    >
                      Expand drawer
                    </button>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                    {activeInspectionNode.label}
                  </div>
                  <div className="rm-flex-center" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                    <RiskBadge level={activeInspectionNode.riskLevel} score={activeInspectionNode.riskScore} />
                    <TierBadge tier={activeInspectionNode.tier} verified={activeInspectionNode.verified} />
                    <SourceBadge source={activeInspectionNode.sourceSystem} />
                  </div>
                  <div style={{ fontSize: 12, marginBottom: 6 }}>
                    <strong>Source relationship:</strong> {activeInspectionNode.relationshipToRoot}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)', marginBottom: 8 }}>
                    {activeInspectionNode.impactExplanation}
                  </div>
                  <div className="rm-flex-between" style={{ fontSize: 12, marginBottom: 8 }}>
                    <span>
                      <strong>Owner:</strong> {activeInspectionNode.ownerName || 'Not known'}
                    </span>
                    <ConfidenceBadge
                      level={activeInspectionNode.verified ? analysis.risk.confidenceLevel : 'Low'}
                    />
                  </div>

                  <button
                    type="button"
                    className="rm-btn rm-btn-sm"
                    style={{ width: '100%' }}
                    disabled={!activeInspectionNode.url}
                    title={
                      activeInspectionNode.url
                        ? 'Open source in Atlassian'
                        : mode === 'demo'
                          ? 'Sample demo entities do not link to a live Atlassian URL'
                          : 'No source URL returned by backend'
                    }
                    onClick={() => openAtlassianUrl(activeInspectionNode.url)}
                  >
                    <ExternalLink size={12} />
                    Open source in Atlassian
                  </button>
                </div>

                {/* Inline evidence for selected node */}
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    Evidence for {activeInspectionNode.key} ({matchedEvidenceForActive.length})
                  </div>
                  {matchedEvidenceForActive.map((ev) => (
                    <div key={ev.id} className="rm-card-compact" style={{ marginBottom: 6 }}>
                      <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                        <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                        <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                          {ev.verified ? 'Verified' : 'Inferred'}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                        {ev.summary}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rightTab === 'evidence' && (
              <div className="rm-list-stack" style={{ gap: 7 }}>
                {analysis.evidence.map((ev) => {
                  const isOpen = expandedEvidenceId === ev.id;
                  return (
                    <div key={ev.id} className="rm-card-compact">
                      <button
                        type="button"
                        className="rm-flex-between"
                        style={{
                          width: '100%',
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                        onClick={() => setExpandedEvidenceId(isOpen ? null : ev.id)}
                      >
                        <div className="rm-flex-center">
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                        </div>
                        <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                          {ev.verified ? 'Verified' : 'Inferred'}
                        </span>
                      </button>
                      {isOpen && (
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--rm-border)', fontSize: 12 }}>
                          <div><strong>Origin:</strong> {ev.sourceType} ({ev.sourceSystem})</div>
                          <div><strong>Source key:</strong> <span className="rm-mono">{ev.sourceKey}</span></div>
                          <div style={{ marginTop: 4, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                          {ev.url && (
                            <button
                              type="button"
                              className="rm-btn rm-btn-sm"
                              style={{ marginTop: 6 }}
                              onClick={() => openAtlassianUrl(ev.url)}
                            >
                              <ExternalLink size={12} /> Open source in Atlassian
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {rightTab === 'actions' && (
              <div className="rm-list-stack" style={{ gap: 9 }}>
                {analysis.recommendations.map((rec) => (
                  <div key={rec.id} className="rm-card-compact">
                    <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                      <span className="rm-badge rm-badge-primary">{rec.priority}</span>
                      <span className="rm-muted" style={{ fontSize: 11 }}>
                        {rec.targetOwnerOrTeam || 'Team'}
                      </span>
                    </div>
                    <div style={{ fontWeight: 650, fontSize: 12.5, marginBottom: 4 }}>{rec.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)', marginBottom: 7 }}>
                      {rec.explanation}
                    </div>
                    {rec.executedIssueKey ? (
                      <div className="rm-alert rm-alert-success" style={{ padding: '6px 9px', fontSize: 12 }}>
                        Created Jira task <strong>{rec.executedIssueKey}</strong>
                      </div>
                    ) : rec.canCreateJiraTask ? (
                      <button
                        type="button"
                        className="rm-btn rm-btn-primary rm-btn-sm"
                        onClick={() => onRequestCreateTask(rec)}
                      >
                        <PlusCircle size={13} />
                        Create Jira Task
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <NodeDetailsDrawer
        node={drawerNode}
        evidenceList={analysis?.evidence ?? []}
        confidenceLevel={analysis?.risk.confidenceLevel ?? 'Medium'}
        confidenceScore={analysis?.risk.confidenceScore ?? 50}
        mode={mode}
        onClose={() => setDrawerNode(null)}
        onAnalyzeIssue={(key) => {
          setDrawerNode(null);
          onSelectAndAnalyze(key, true);
        }}
      />
    </div>
  );
};
