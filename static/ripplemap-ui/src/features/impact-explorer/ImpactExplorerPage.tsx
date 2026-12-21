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
import { RippleMark } from '../../components/RippleMark';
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
  ImpactEdge,
  ImpactNode,
  IssueSummaryItem,
  RecommendedAction,
} from '../../types';
import { DependencyGraph } from './DependencyGraph';
import { ImpactTrail } from './ImpactTrail';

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
  const [selectedEdge, setSelectedEdge] = useState<ImpactEdge | null>(null);
  const [drawerNode, setDrawerNode] = useState<ImpactNode | null>(null);
  const [drawerEdge, setDrawerEdge] = useState<ImpactEdge | null>(null);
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

  const handleSelectEdge = (edge: ImpactEdge) => {
    setSelectedEdge(edge);
    setRightTab('inspect');
  };

  return (
    <div className="rm-explorer-layout">
      {/* LEFT PANEL — Issue context & selector */}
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
            <div className="rm-flex-between" style={{ marginBottom: 5 }}>
              <strong className="rm-mono" style={{ fontSize: 13.5, fontWeight: 600 }}>
                {analysis.rootIssue.key}
              </strong>
              <span className="rm-badge rm-badge-neutral">{analysis.rootIssue.status}</span>
            </div>
            <div style={{ fontWeight: 500, fontSize: 13.5, lineHeight: 1.4, marginBottom: 7 }}>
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
              <span>{isAnalyzing ? 'Refreshing...' : 'Re-run review'}</span>
            </button>
            {onCreatePassportFromIssue && (
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                style={{ width: '100%', marginTop: 6 }}
                onClick={() => onCreatePassportFromIssue(analysis.rootIssue.key)}
              >
                <FileCheck2 size={12} />
                <span>Create Passport</span>
              </button>
            )}
          </div>
        ) : null}

        <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
          Workspace issues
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
                onClick={() => {
                  setSelectedNode(null);
                  setSelectedEdge(null);
                  onSelectAndAnalyze(issue.key);
                }}
              >
                <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                  <span className="rm-mono" style={{ fontWeight: 700, fontSize: 12 }}>
                    {issue.key}
                  </span>
                  <span className="rm-muted rm-mono" style={{ fontSize: 10.5 }}>{issue.priority}</span>
                </div>
                <div style={{ fontSize: 12, fontWeight: 500 }}>{issue.summary}</div>
              </button>
            ))
          )}
        </div>
      </section>

      {/* CENTER — Signature Dark Graph Canvas + Evidence-Backed Impact Trail */}
      <section className="rm-list-stack" style={{ gap: 12, minWidth: 0 }} aria-label="Interactive dependency graph">
        {error && (
          <div className="rm-alert rm-alert-error">
            <ShieldAlert size={15} />
            <span>{error}</span>
          </div>
        )}
        {isAnalyzing ? (
          <div className="rm-card" style={{ minHeight: 540, padding: 24 }}>
            <div className="rm-flex-center" style={{ gap: 10, marginBottom: 16 }}>
              <RippleMark size={28} animated />
              <span className="rm-section-kicker">Tracing verified &amp; inferred impact ripples…</span>
            </div>
            <div className="rm-skeleton" style={{ height: 22, width: 240, marginBottom: 14 }} />
            <div className="rm-skeleton" style={{ height: 430, width: '100%' }} />
          </div>
        ) : !analysis ? (
          <div
            className="rm-card"
            style={{ minHeight: 540, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <div style={{ textAlign: 'center', maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <RippleMark size={52} animated />
              <h3 className="rm-editorial-heading" style={{ marginTop: 4 }}>Select or look up a Jira issue</h3>
              <p className="rm-muted" style={{ fontSize: 14, lineHeight: 1.55, margin: 0 }}>
                RippleMap traverses verified Jira links, Confluence specs, and Teamwork Graph connections to visualize downstream impact.
              </p>
              <button type="button" className="rm-btn rm-btn-primary" style={{ marginTop: 4 }} onClick={onOpenNewReview}>
                New Impact Review
              </button>
            </div>
          </div>
        ) : (
          <>
            <DependencyGraph
              analysis={analysis}
              selectedNodeId={activeInspectionNode?.id ?? null}
              selectedEdgeId={selectedEdge?.id ?? null}
              onSelectNode={(node) => {
                setSelectedEdge(null);
                setSelectedNode(node);
                setRightTab('inspect');
              }}
              onSelectEdge={handleSelectEdge}
            />
            <ImpactTrail
              analysis={analysis}
              selectedNodeId={activeInspectionNode?.id ?? null}
              onSelectNode={(node) => {
                setSelectedEdge(null);
                setSelectedNode(node);
                setRightTab('inspect');
              }}
              onSelectEdge={handleSelectEdge}
            />
          </>
        )}
      </section>

      {/* RIGHT PANEL — Contextual Inspection, Evidence & Actions */}
      <section className="rm-card rm-panel-scroll" aria-label="Impact inspection and evidence panel">
        {!analysis ? (
          <div className="rm-muted">No impact review loaded.</div>
        ) : (
          <div className="rm-list-stack" style={{ gap: 12 }}>
            <RiskMeter risk={analysis.risk} compact />

            {/* Compact hairline impact counters */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                border: '1px solid var(--rm-border)',
                borderRadius: 'var(--rm-radius-sm)',
                background: 'var(--rm-surface-raised)',
                overflow: 'hidden',
              }}
            >
              {[
                { label: 'Direct', val: analysis.stats.directCount },
                { label: 'Indirect', val: analysis.stats.indirectCount },
                { label: 'Inferred', val: analysis.stats.inferredCount },
                { label: 'Teams', val: analysis.stats.affectedTeamsCount },
              ].map((stat, idx) => (
                <div
                  key={stat.label}
                  style={{
                    padding: '7px 6px',
                    textAlign: 'center',
                    borderRight: idx < 3 ? '1px solid var(--rm-border)' : undefined,
                  }}
                >
                  <div className="rm-serif" style={{ fontWeight: 400, fontSize: 22, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>
                    {stat.val}
                  </div>
                  <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {highestRiskDependency && (
              <div
                className="rm-card-compact"
                style={{ cursor: 'pointer', background: 'var(--rm-surface-subtle)' }}
                onClick={() => {
                  setSelectedEdge(null);
                  setSelectedNode(highestRiskDependency);
                  setRightTab('inspect');
                }}
              >
                <div className="rm-section-kicker">Highest-risk dependency</div>
                <div className="rm-flex-between" style={{ marginTop: 3 }}>
                  <strong className="rm-mono" style={{ fontSize: 12.5 }}>{highestRiskDependency.key}</strong>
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
                Evidence ({analysis.evidence.length})
              </button>
              <button
                type="button"
                className={`rm-btn rm-btn-sm ${rightTab === 'actions' ? 'rm-btn-primary' : ''}`}
                onClick={() => setRightTab('actions')}
              >
                Next steps ({analysis.recommendations.length})
              </button>
            </div>

            {rightTab === 'inspect' && selectedEdge && (
              <div className="rm-card-compact">
                <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                  <span className="rm-section-kicker">Selected Relationship</span>
                  <button
                    type="button"
                    className="rm-btn rm-btn-ghost rm-btn-sm"
                    onClick={() => {
                      setDrawerNode(null);
                      setDrawerEdge(selectedEdge);
                    }}
                  >
                    Expand
                  </button>
                </div>
                <div className="rm-mono" style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>
                  {selectedEdge.label}
                </div>
                <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                  <TierBadge tier={selectedEdge.tier} verified={selectedEdge.verified} />
                  <SourceBadge source={selectedEdge.sourceSystem} />
                </div>
                <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)', marginBottom: 8 }}>
                  {analysis.nodes.find((n) => n.id === selectedEdge.source)?.key || selectedEdge.source}{' '}
                  →{' '}
                  {analysis.nodes.find((n) => n.id === selectedEdge.target)?.key || selectedEdge.target}
                </div>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => setSelectedEdge(null)}
                >
                  Back to node inspection
                </button>
              </div>
            )}

            {rightTab === 'inspect' && !selectedEdge && activeInspectionNode && (
              <div className="rm-list-stack" style={{ gap: 10 }}>
                <div className="rm-card-compact">
                  <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                    <span className="rm-section-kicker">
                      {activeInspectionNode.entityType.replace('_', ' ')}
                    </span>
                    <button
                      type="button"
                      className="rm-btn rm-btn-ghost rm-btn-sm"
                      onClick={() => {
                        setDrawerEdge(null);
                        setDrawerNode(activeInspectionNode);
                      }}
                    >
                      Expand drawer
                    </button>
                  </div>
                  <div className="rm-serif" style={{ fontWeight: 400, fontSize: 21, lineHeight: 1.18, marginBottom: 8 }}>
                    {activeInspectionNode.label}
                  </div>
                  <div className="rm-flex-center" style={{ flexWrap: 'wrap', marginBottom: 9 }}>
                    <RiskBadge level={activeInspectionNode.riskLevel} score={activeInspectionNode.riskScore} />
                    <TierBadge tier={activeInspectionNode.tier} verified={activeInspectionNode.verified} />
                    <SourceBadge source={activeInspectionNode.sourceSystem} />
                  </div>
                  <div style={{ fontSize: 13.5, marginBottom: 6 }}>
                    <strong>Relationship:</strong> {activeInspectionNode.relationshipToRoot}
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.52, color: 'var(--rm-text-secondary)', marginBottom: 9 }}>
                    {activeInspectionNode.impactExplanation}
                  </div>
                  <div className="rm-flex-between" style={{ fontSize: 12, marginBottom: 6 }}>
                    <span>
                      <strong>Owner:</strong> {activeInspectionNode.ownerName || 'Not known'}
                    </span>
                    <ConfidenceBadge
                      level={activeInspectionNode.verified ? analysis.risk.confidenceLevel : 'Low'}
                    />
                  </div>
                  {activeInspectionNode.updatedAt && (
                    <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginBottom: 8 }}>
                      Last updated: {new Date(activeInspectionNode.updatedAt).toLocaleString()}
                    </div>
                  )}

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
                    <span>Open source in Atlassian</span>
                  </button>
                </div>

                <div>
                  <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
                    Evidence for {activeInspectionNode.key} ({matchedEvidenceForActive.length})
                  </div>
                  {matchedEvidenceForActive.length === 0 ? (
                    <div className="rm-muted" style={{ fontSize: 12 }}>
                      No standalone evidence records attached beyond graph structure.
                    </div>
                  ) : (
                    matchedEvidenceForActive.map((ev) => (
                      <div key={ev.id} className="rm-card-compact" style={{ marginBottom: 6 }}>
                        <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                          <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                          <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                            {ev.verified ? 'Observed' : 'Inferred'}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                          {ev.summary}
                        </div>
                        {ev.timestamp && (
                          <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginTop: 4 }}>
                            {new Date(ev.timestamp).toLocaleString()}
                          </div>
                        )}
                      </div>
                    ))
                  )}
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
                          {ev.verified ? 'Observed' : 'Inferred'}
                        </span>
                      </button>
                      {isOpen && (
                        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--rm-border)', fontSize: 12 }}>
                          <div><strong>Origin:</strong> {ev.sourceType} ({ev.sourceSystem})</div>
                          <div><strong>Source key:</strong> <span className="rm-mono">{ev.sourceKey}</span></div>
                          {ev.timestamp && (
                            <div className="rm-mono rm-muted" style={{ fontSize: 11 }}>
                              Recorded: {new Date(ev.timestamp).toLocaleString()}
                            </div>
                          )}
                          <div style={{ marginTop: 4, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                          {ev.url && (
                            <button
                              type="button"
                              className="rm-btn rm-btn-sm"
                              style={{ marginTop: 6 }}
                              onClick={() => openAtlassianUrl(ev.url)}
                            >
                              <ExternalLink size={12} /> Open source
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
                        Completed: created Jira task <strong className="rm-mono">{rec.executedIssueKey}</strong>
                      </div>
                    ) : rec.canCreateJiraTask ? (
                      <button
                        type="button"
                        className="rm-btn rm-btn-primary rm-btn-sm"
                        onClick={() => onRequestCreateTask(rec)}
                      >
                        <PlusCircle size={13} />
                        <span>Review & create task</span>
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
        edge={drawerEdge}
        allNodes={analysis?.nodes ?? []}
        evidenceList={analysis?.evidence ?? []}
        confidenceLevel={analysis?.risk.confidenceLevel ?? 'Medium'}
        confidenceScore={analysis?.risk.confidenceScore ?? 50}
        mode={mode}
        onClose={() => {
          setDrawerNode(null);
          setDrawerEdge(null);
        }}
        onAnalyzeIssue={(key) => {
          setDrawerNode(null);
          setDrawerEdge(null);
          onSelectAndAnalyze(key, true);
        }}
      />
    </div>
  );
};
