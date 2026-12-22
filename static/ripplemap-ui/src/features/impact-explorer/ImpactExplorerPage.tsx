import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  GitBranch,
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
  Evidence,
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

function countConnectedComponents(nodes: ImpactNode[], edges: ImpactEdge[]): number {
  if (nodes.length === 0) return 0;
  const nodeIds = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const id of nodeIds) adj.set(id, []);
  for (const e of edges) {
    if (nodeIds.has(e.source) && nodeIds.has(e.target)) {
      adj.get(e.source)!.push(e.target);
      adj.get(e.target)!.push(e.source);
    }
  }
  const visited = new Set<string>();
  let components = 0;
  for (const id of nodeIds) {
    if (visited.has(id)) continue;
    components += 1;
    const queue = [id];
    visited.add(id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
  }
  return components;
}

interface ConnectionStep {
  node: ImpactNode;
  edge?: ImpactEdge;
  evidence?: Evidence;
}

function findRealConnectionPath(
  analysis: ImpactAnalysis,
  targetNodeId: string
): { reachable: boolean; steps: ConnectionStep[] } {
  const rootId = `issue:${analysis.rootIssue.key}`;
  const nodeMap = new Map(analysis.nodes.map((n) => [n.id, n]));
  const evMap = new Map(analysis.evidence.map((e) => [e.id, e]));
  const rootNode = nodeMap.get(rootId);
  if (!rootNode) return { reachable: false, steps: [] };
  if (targetNodeId === rootId) {
    return { reachable: true, steps: [{ node: rootNode }] };
  }

  const adj = new Map<string, Array<{ nextId: string; edge: ImpactEdge }>>();
  for (const e of analysis.edges) {
    if (!adj.has(e.source)) adj.set(e.source, []);
    if (!adj.has(e.target)) adj.set(e.target, []);
    adj.get(e.source)!.push({ nextId: e.target, edge: e });
    adj.get(e.target)!.push({ nextId: e.source, edge: e });
  }

  const visited = new Set<string>([rootId]);
  const parent = new Map<string, { prevId: string; edge: ImpactEdge }>();
  const queue = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === targetNodeId) break;
    for (const neighbor of adj.get(curr) || []) {
      if (!visited.has(neighbor.nextId)) {
        visited.add(neighbor.nextId);
        parent.set(neighbor.nextId, { prevId: curr, edge: neighbor.edge });
        queue.push(neighbor.nextId);
      }
    }
  }

  if (!visited.has(targetNodeId)) {
    const targetNode = nodeMap.get(targetNodeId);
    return {
      reachable: false,
      steps: targetNode ? [{ node: targetNode }] : [],
    };
  }

  const steps: ConnectionStep[] = [];
  let cursor: string | undefined = targetNodeId;
  while (cursor) {
    const node = nodeMap.get(cursor);
    const p = parent.get(cursor);
    if (node) {
      const evidence =
        (p?.edge.evidenceId ? evMap.get(p.edge.evidenceId) : undefined) ||
        node.evidenceIds.map((id) => evMap.get(id)).find(Boolean);
      steps.unshift({ node, edge: p?.edge, evidence });
    }
    cursor = p?.prevId;
  }
  return { reachable: true, steps };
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
  const [hopFilter, setHopFilter] = useState<'all' | 'direct' | 'indirect'>('all');
  const [tierFilter, setTierFilter] = useState<'all' | 'verified' | 'inferred'>('all');
  const [selectedNode, setSelectedNode] = useState<ImpactNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<ImpactEdge | null>(null);
  const [drawerNode, setDrawerNode] = useState<ImpactNode | null>(null);
  const [drawerEdge, setDrawerEdge] = useState<ImpactEdge | null>(null);
  const [rightTab, setRightTab] = useState<'inspect' | 'evidence' | 'actions'>('inspect');
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);
  const [showWhyConnected, setShowWhyConnected] = useState(false);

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

  const connectedComponentsCount = useMemo(
    () => (analysis ? countConnectedComponents(analysis.nodes, analysis.edges) : 0),
    [analysis]
  );

  const lastVerifiedTimestamp = useMemo(() => {
    if (!analysis) return null;
    const verifiedTimes = analysis.evidence
      .filter((ev) => ev.verified && ev.timestamp)
      .map((ev) => Date.parse(ev.timestamp!))
      .filter((t) => Number.isFinite(t));
    if (verifiedTimes.length > 0) {
      return new Date(Math.max(...verifiedTimes)).toISOString();
    }
    return analysis.analyzedAt || null;
  }, [analysis]);

  const connectionPath = useMemo(() => {
    if (!analysis || !activeInspectionNode) return null;
    return findRealConnectionPath(analysis, activeInspectionNode.id);
  }, [activeInspectionNode, analysis]);

  const edgeEvidence = useMemo(() => {
    if (!analysis || !selectedEdge) return [];
    return analysis.evidence.filter((ev) => ev.id === selectedEdge.evidenceId);
  }, [analysis, selectedEdge]);

  const handleSelectEdge = (edge: ImpactEdge) => {
    setSelectedEdge(edge);
    setShowWhyConnected(false);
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

        <div style={{ marginBottom: 14 }}>
          <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
            Graph filters
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            <div className="rm-filter-chips" role="group" aria-label="Filter graph by hop distance">
              {(
                [
                  { id: 'all', label: 'All hops' },
                  { id: 'direct', label: 'Direct' },
                  { id: 'indirect', label: 'Indirect' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`rm-filter-chip ${hopFilter === opt.id ? 'active' : ''}`}
                  aria-pressed={hopFilter === opt.id}
                  onClick={() => setHopFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="rm-filter-chips" role="group" aria-label="Filter graph by evidence tier">
              {(
                [
                  { id: 'all', label: 'All tiers' },
                  { id: 'verified', label: 'Observed' },
                  { id: 'inferred', label: 'Inferred' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`rm-filter-chip ${tierFilter === opt.id ? 'active' : ''}`}
                  aria-pressed={tierFilter === opt.id}
                  onClick={() => setTierFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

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
                  setShowWhyConnected(false);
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
              <RippleMark size={28} animated variant="light" />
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
              <RippleMark size={52} animated variant="light" />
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
              externalHopFilter={hopFilter}
              externalTierFilter={tierFilter}
              onTierFilterChange={setTierFilter}
              onSelectNode={(node) => {
                setSelectedEdge(null);
                setSelectedNode(node);
                setShowWhyConnected(false);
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
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>
                    {stat.val}
                  </div>
                  <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            <div className="rm-meta-line rm-mono" style={{ fontSize: 11, color: 'var(--rm-muted)' }}>
              <span>{connectedComponentsCount} connected component{connectedComponentsCount === 1 ? '' : 's'}</span>
              {lastVerifiedTimestamp && (
                <span>Verified {new Date(lastVerifiedTimestamp).toLocaleString()}</span>
              )}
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
                  className="rm-why-btn"
                  style={{ marginBottom: showWhyConnected ? 8 : 8 }}
                  onClick={() => setShowWhyConnected((prev) => !prev)}
                  aria-expanded={showWhyConnected}
                >
                  <GitBranch size={13} />
                  <span>WHY IS THIS CONNECTED?</span>
                </button>
                {showWhyConnected && (
                  <div className="rm-why-panel" style={{ marginBottom: 10 }}>
                    <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
                      Direct link evidence
                    </div>
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, marginBottom: 6 }}>
                      Source: <strong className="rm-mono">{selectedEdge.sourceSystem}</strong> ·{' '}
                      Tier: <strong>{selectedEdge.verified ? 'Observed' : 'Inferred'}</strong> ·{' '}
                      Relationship: <span className="rm-mono">{selectedEdge.relationship}</span>
                    </div>
                    {edgeEvidence.length === 0 ? (
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        No standalone evidence record attached beyond this graph edge metadata.
                      </div>
                    ) : (
                      <div className="rm-list-stack" style={{ gap: 6 }}>
                        {edgeEvidence.map((ev) => (
                          <div key={ev.id} className="rm-card-compact" style={{ padding: '7px 9px' }}>
                            <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                              <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                              <span className="rm-mono rm-muted" style={{ fontSize: 10.5 }}>
                                {ev.verified ? 'Observed' : 'Inferred'}
                              </span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                            {ev.timestamp && (
                              <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginTop: 3 }}>
                                {new Date(ev.timestamp).toLocaleString()}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => {
                    setSelectedEdge(null);
                    setShowWhyConnected(false);
                  }}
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
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 20, lineHeight: 1.18, marginBottom: 8 }}>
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

                  {activeInspectionNode.id !== `issue:${analysis.rootIssue.key}` && (
                    <>
                      <button
                        type="button"
                        className="rm-why-btn"
                        style={{ marginBottom: 8 }}
                        onClick={() => setShowWhyConnected((prev) => !prev)}
                        aria-expanded={showWhyConnected}
                      >
                        <GitBranch size={13} />
                        <span>WHY IS THIS CONNECTED?</span>
                      </button>

                      {showWhyConnected && connectionPath && (
                        <div className="rm-why-panel" style={{ marginBottom: 9 }}>
                          <div className="rm-section-kicker" style={{ marginBottom: 6 }}>
                            Verified BFS path from {analysis.rootIssue.key}
                          </div>
                          {!connectionPath.reachable ? (
                            <div className="rm-muted" style={{ fontSize: 12 }}>
                              No direct edge chain returned from {analysis.rootIssue.key} to{' '}
                              <span className="rm-mono">{activeInspectionNode.key}</span> in the current graph snapshot.
                            </div>
                          ) : (
                            <div className="rm-list-stack" style={{ gap: 6 }}>
                              {connectionPath.steps.map((step, idx) => (
                                <div key={`why-${step.node.id}`} style={{ fontSize: 12 }}>
                                  {idx > 0 && step.edge && (
                                    <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginBottom: 3, display: 'flex', alignItems: 'center', gap: 5 }}>
                                      <ArrowRight size={11} />
                                      <span>{step.edge.label}</span>
                                      <span>· {step.edge.verified ? 'Observed' : 'Inferred'}</span>
                                      <span>· {step.edge.sourceSystem}</span>
                                    </div>
                                  )}
                                  <div className="rm-card-compact" style={{ padding: '6px 8px' }}>
                                    <div className="rm-flex-between" style={{ gap: 6 }}>
                                      <strong className="rm-mono" style={{ fontSize: 11.5 }}>{step.node.key}</strong>
                                      <span className="rm-muted rm-mono" style={{ fontSize: 10.5 }}>
                                        {step.node.verified ? 'Observed' : 'Inferred'}
                                      </span>
                                    </div>
                                    {step.evidence ? (
                                      <div style={{ fontSize: 11.5, color: 'var(--rm-text-secondary)', marginTop: 3 }}>
                                        {step.evidence.summary}
                                        {step.evidence.timestamp && (
                                          <div className="rm-muted rm-mono" style={{ fontSize: 10, marginTop: 2 }}>
                                            {new Date(step.evidence.timestamp).toLocaleString()}
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="rm-muted" style={{ fontSize: 11, marginTop: 2 }}>
                                        Linked via graph structure ({step.node.sourceSystem}).
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                              <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginTop: 2 }}>
                                Analysis confidence: {analysis.risk.confidenceLevel} ({analysis.risk.confidenceScore}%)
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </>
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
