import React, { useMemo } from 'react';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { openAtlassianUrl } from '../../services/bridgeClient';
import type { Evidence, ImpactAnalysis, ImpactEdge, ImpactNode } from '../../types';

interface ImpactTrailProps {
  analysis: ImpactAnalysis;
  selectedNodeId: string | null;
  onSelectNode: (node: ImpactNode) => void;
  onSelectEdge?: (edge: ImpactEdge) => void;
}

interface TrailStep {
  node: ImpactNode;
  incomingEdge?: ImpactEdge;
  evidence?: Evidence;
}

/**
 * Computes the shortest real path from the analysis root issue to targetNodeId
 * using BFS over the actual undirected graph edges. Never invents hops.
 */
function findPath(
  analysis: ImpactAnalysis,
  rootId: string,
  targetId: string
): TrailStep[] {
  const nodeMap = new Map<string, ImpactNode>(analysis.nodes.map((n) => [n.id, n]));
  const evMap = new Map<string, Evidence>(analysis.evidence.map((e) => [e.id, e]));
  const rootNode = nodeMap.get(rootId);
  if (!rootNode) return [];

  if (targetId === rootId) {
    return [{ node: rootNode, evidence: rootNode.evidenceIds.map((id) => evMap.get(id)).find(Boolean) }];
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
  const queue: string[] = [rootId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === targetId) break;
    for (const neighbor of adj.get(curr) || []) {
      if (!visited.has(neighbor.nextId)) {
        visited.add(neighbor.nextId);
        parent.set(neighbor.nextId, { prevId: curr, edge: neighbor.edge });
        queue.push(neighbor.nextId);
      }
    }
  }

  if (!visited.has(targetId)) {
    const fallbackNode = nodeMap.get(targetId);
    return fallbackNode
      ? [
          { node: rootNode },
          {
            node: fallbackNode,
            evidence: fallbackNode.evidenceIds.map((id) => evMap.get(id)).find(Boolean),
          },
        ]
      : [{ node: rootNode }];
  }

  const chain: TrailStep[] = [];
  let cursor: string | undefined = targetId;
  while (cursor) {
    const node = nodeMap.get(cursor);
    const p = parent.get(cursor);
    if (node) {
      const ev =
        (p?.edge.evidenceId ? evMap.get(p.edge.evidenceId) : undefined) ||
        node.evidenceIds.map((id) => evMap.get(id)).find(Boolean);
      chain.unshift({ node, incomingEdge: p?.edge, evidence: ev });
    }
    cursor = p?.prevId;
  }
  return chain;
}

function sourceLabel(source: ImpactNode['sourceSystem']): string {
  if (source === 'jira') return 'Jira';
  if (source === 'confluence') return 'Confluence';
  if (source === 'teamwork_graph') return 'Teamwork Graph';
  return 'Heuristic';
}

export const ImpactTrail: React.FC<ImpactTrailProps> = ({
  analysis,
  selectedNodeId,
  onSelectNode,
  onSelectEdge,
}) => {
  const rootId = `issue:${analysis.rootIssue.key}`;

  // When root (or nothing) is selected, highlight the highest-risk connected downstream entity
  // so the user immediately sees a real evidence-backed propagation chain.
  const targetId = useMemo(() => {
    if (selectedNodeId && selectedNodeId !== rootId && analysis.nodes.some((n) => n.id === selectedNodeId)) {
      return selectedNodeId;
    }
    const candidates = analysis.nodes
      .filter((n) => n.id !== rootId)
      .sort((a, b) => b.riskScore - a.riskScore);
    return candidates[0]?.id ?? rootId;
  }, [analysis.nodes, rootId, selectedNodeId]);

  const trail = useMemo(() => findPath(analysis, rootId, targetId), [analysis, rootId, targetId]);

  if (trail.length === 0) return null;

  const targetNode = trail[trail.length - 1]?.node;

  return (
    <section className="rm-trail-bar" aria-label="Evidence-backed impact trail">
      <div className="rm-flex-between" style={{ marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div>
          <span className="rm-section-kicker">Evidence-backed impact trail</span>
          <span className="rm-muted" style={{ fontSize: 12, marginLeft: 8 }}>
            {trail.length > 1
              ? `Tracing ${analysis.rootIssue.key} to ${targetNode?.key} (${trail.length - 1} hop${trail.length - 1 === 1 ? '' : 's'}) · select any hop to inspect why it is connected`
              : `No downstream edges returned for ${analysis.rootIssue.key}`}
          </span>
        </div>
        <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
          Confidence: {analysis.risk.confidenceLevel} ({analysis.risk.confidenceScore}%)
        </span>
      </div>

      <div className="rm-trail-chain">
        {trail.map((step, idx) => {
          const isSelected = selectedNodeId === step.node.id;
          const timestamp = step.evidence?.timestamp || step.node.updatedAt;
          const url = step.evidence?.url || step.node.url;
          const edge = step.incomingEdge;

          return (
            <React.Fragment key={step.node.id}>
              {idx > 0 && (
                <button
                  type="button"
                  className="rm-trail-connector"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '4px 2px',
                    cursor: edge && onSelectEdge ? 'pointer' : 'default',
                  }}
                  onClick={() => edge && onSelectEdge?.(edge)}
                  title={edge ? `Inspect ${edge.label} (${edge.verified ? 'Observed' : 'Inferred'})` : undefined}
                >
                  <span
                    style={{
                      color: edge && !edge.verified ? 'var(--rm-warning)' : 'var(--rm-cobalt)',
                      fontWeight: 600,
                      maxWidth: 88,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {edge ? edge.label : 'linked'}
                  </span>
                  <ArrowRight
                    size={14}
                    color={edge && !edge.verified ? 'var(--rm-warning)' : 'var(--rm-cobalt)'}
                  />
                  <span style={{ fontSize: 9.5 }}>
                    {edge ? (edge.verified ? 'OBSERVED' : 'INFERRED') : ''}
                  </span>
                </button>
              )}

              <div
                role="button"
                tabIndex={0}
                className={`rm-trail-node ${isSelected ? 'active' : ''}`}
                onClick={() => onSelectNode(step.node)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(step.node);
                  }
                }}
              >
                <div className="rm-flex-between" style={{ marginBottom: 4, gap: 6 }}>
                  <span className="rm-mono" style={{ fontWeight: 600, fontSize: 12.5 }}>
                    {step.node.key}
                  </span>
                  <span
                    className="rm-mono"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 500,
                      color: step.node.verified ? 'var(--rm-cobalt)' : 'var(--rm-warning)',
                    }}
                  >
                    {step.node.verified ? 'OBSERVED' : 'INFERRED'}
                  </span>
                </div>
                <div
                  style={{
                    fontSize: 12.5,
                    lineHeight: 1.42,
                    color: 'var(--rm-text-secondary)',
                    marginBottom: 6,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {step.node.label}
                </div>
                <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>
                  {sourceLabel(step.node.sourceSystem)}
                  {timestamp ? ` · ${new Date(timestamp).toLocaleDateString()}` : ''}
                </div>
                {url && (
                  <button
                    type="button"
                    className="rm-btn rm-btn-ghost rm-btn-sm"
                    style={{ padding: '2px 0 0', fontSize: 10.5, marginTop: 3 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      openAtlassianUrl(url, step.node.key);
                    }}
                  >
                    <ExternalLink size={10} />
                    <span>Source</span>
                  </button>
                )}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </section>
  );
};
