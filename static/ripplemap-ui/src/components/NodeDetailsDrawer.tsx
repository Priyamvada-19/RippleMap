import React from 'react';
import { ArrowRight, ExternalLink, X } from 'lucide-react';
import { openAtlassianUrl } from '../services/bridgeClient';
import type { ConfidenceLevel, Evidence, ImpactEdge, ImpactNode } from '../types';
import { ConfidenceBadge, RiskBadge, SourceBadge, TierBadge } from './StatusBadge';

interface NodeDetailsDrawerProps {
  node: ImpactNode | null;
  edge?: ImpactEdge | null;
  allNodes?: ImpactNode[];
  evidenceList: Evidence[];
  confidenceLevel: ConfidenceLevel;
  confidenceScore: number;
  mode: 'live' | 'demo';
  onClose: () => void;
  onAnalyzeIssue?: (issueKey: string) => void;
}

export const NodeDetailsDrawer: React.FC<NodeDetailsDrawerProps> = ({
  node,
  edge,
  allNodes = [],
  evidenceList,
  confidenceLevel,
  confidenceScore,
  mode,
  onClose,
  onAnalyzeIssue,
}) => {
  if (!node && !edge) return null;

  if (edge && !node) {
    const srcNode = allNodes.find((n) => n.id === edge.source);
    const tgtNode = allNodes.find((n) => n.id === edge.target);
    const edgeEvidence = evidenceList.filter((ev) => ev.id === edge.evidenceId);

    return (
      <aside className="rm-drawer" aria-label="Relationship inspection drawer">
        <div className="rm-flex-between" style={{ marginBottom: 14 }}>
          <div>
            <div className="rm-section-kicker">Relationship</div>
            <h3 className="rm-mono" style={{ margin: '3px 0 0', fontSize: 17, fontWeight: 500 }}>
              {edge.label}
            </h3>
          </div>
          <button
            type="button"
            className="rm-btn rm-btn-ghost rm-btn-sm"
            onClick={onClose}
            aria-label="Close inspection drawer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="rm-list-stack" style={{ gap: 12 }}>
          <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
            <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
              <strong className="rm-mono">{srcNode?.key || edge.source}</strong>
              <ArrowRight size={13} className="rm-muted" />
              <strong className="rm-mono">{tgtNode?.key || edge.target}</strong>
            </div>
            <div className="rm-muted" style={{ fontSize: 12, marginTop: 6 }}>
              {srcNode?.label} to {tgtNode?.label}
            </div>
          </div>

          <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
            <TierBadge tier={edge.tier} verified={edge.verified} />
            <SourceBadge source={edge.sourceSystem} />
            {edge.isHypothetical && (
              <span className="rm-badge rm-badge-hypothetical">Hypothetical assumption</span>
            )}
          </div>

          <div className="rm-muted" style={{ fontSize: 12 }}>
            Relationship type: <span className="rm-mono">{edge.relationship}</span> · Status:{' '}
            <strong>{edge.verified ? 'Observed in source system' : 'Inferred / unverified'}</strong>
          </div>

          <div>
            <div style={{ fontSize: 12.5, fontWeight: 650, marginBottom: 8 }}>
              Supporting evidence ({edgeEvidence.length})
            </div>
            {edgeEvidence.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12 }}>
                No standalone evidence record attached to this link beyond the graph traversal metadata.
              </div>
            ) : (
              <div className="rm-list-stack" style={{ gap: 8 }}>
                {edgeEvidence.map((ev) => (
                  <div key={ev.id} className="rm-card-compact">
                    <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                      <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                      <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                        {ev.verified ? 'Observed' : 'Inferred'}
                      </span>
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                    {ev.timestamp && (
                      <div className="rm-muted rm-mono" style={{ fontSize: 11.5, marginTop: 5 }}>
                        Recorded: {new Date(ev.timestamp).toLocaleString()}
                      </div>
                    )}
                    {ev.url && (
                      <button
                        type="button"
                        className="rm-btn rm-btn-ghost rm-btn-sm"
                        style={{ padding: '3px 0', marginTop: 4 }}
                        onClick={() => openAtlassianUrl(ev.url)}
                      >
                        <ExternalLink size={12} /> Open evidence source
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>
    );
  }

  if (!node) return null;

  const matchedEvidence = evidenceList.filter((ev) => node.evidenceIds.includes(ev.id));
  const hasRealSourceUrl = Boolean(node.url);

  return (
    <aside className="rm-drawer" aria-label="Entity inspection drawer">
      <div className="rm-flex-between" style={{ marginBottom: 14 }}>
        <div>
          <div className="rm-section-kicker">
            {node.entityType.replace('_', ' ')}
          </div>
          <h3 className="rm-mono" style={{ margin: '3px 0 0', fontSize: 18, fontWeight: 500 }}>
            {node.key}
          </h3>
        </div>
        <button
          type="button"
          className="rm-btn rm-btn-ghost rm-btn-sm"
          onClick={onClose}
          aria-label="Close inspection drawer"
        >
          <X size={16} />
        </button>
      </div>

      <div className="rm-list-stack" style={{ gap: 12 }}>
        <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.18 }}>{node.label}</div>

        <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
          <RiskBadge level={node.riskLevel} score={node.riskScore} />
          <TierBadge tier={node.tier} verified={node.verified} />
          <SourceBadge source={node.sourceSystem} />
          <ConfidenceBadge
            level={node.verified ? confidenceLevel : 'Low'}
            score={node.verified ? confidenceScore : undefined}
          />
        </div>

        <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
          <div className="rm-section-kicker" style={{ marginBottom: 2 }}>
            Source relationship
          </div>
          <div style={{ fontWeight: 500, fontSize: 14, marginBottom: 10 }}>{node.relationshipToRoot}</div>
          <div className="rm-section-kicker" style={{ marginBottom: 3 }}>
            Impact explanation
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.54, color: 'var(--rm-text-secondary)' }}>{node.impactExplanation}</div>
        </div>

        <div className="rm-grid-2" style={{ gap: 8 }}>
          <div className="rm-card-compact">
            <div className="rm-muted" style={{ fontSize: 11 }}>Relevant owner</div>
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{node.ownerName || 'Not known from source'}</div>
          </div>
          <div className="rm-card-compact">
            <div className="rm-muted" style={{ fontSize: 11 }}>Status / Project</div>
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>
              {node.status || node.projectKey || 'Unavailable'}
            </div>
          </div>
        </div>

        {node.updatedAt && (
          <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>
            Last updated in source: {new Date(node.updatedAt).toLocaleString()}
          </div>
        )}

        <div>
          <div style={{ fontSize: 12.5, fontWeight: 650, marginBottom: 8 }}>
            Supporting evidence ({matchedEvidence.length})
          </div>
          {matchedEvidence.length === 0 ? (
            <div className="rm-muted" style={{ fontSize: 12 }}>
              Connected via structural relationship in current graph.
            </div>
          ) : (
            <div className="rm-list-stack" style={{ gap: 8 }}>
              {matchedEvidence.map((ev) => (
                <div key={ev.id} className="rm-card-compact">
                  <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                    <strong style={{ fontSize: 12 }}>{ev.sourceType}</strong>
                    <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                      {ev.verified ? 'Observed' : 'Inferred'}
                    </span>
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                  {ev.timestamp && (
                    <div className="rm-muted rm-mono" style={{ fontSize: 11.5, marginTop: 5 }}>
                      {new Date(ev.timestamp).toLocaleString()}
                    </div>
                  )}
                  {ev.url && (
                    <button
                      type="button"
                      className="rm-btn rm-btn-ghost rm-btn-sm"
                      style={{ padding: '3px 0', marginTop: 4 }}
                      onClick={() => openAtlassianUrl(ev.url)}
                    >
                      <ExternalLink size={12} /> Open evidence source
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rm-list-stack" style={{ gap: 8, marginTop: 4 }}>
          {node.entityType === 'issue' && onAnalyzeIssue && (
            <button
              type="button"
              className="rm-btn rm-btn-primary"
              onClick={() => onAnalyzeIssue(node.key)}
            >
              Review impact for {node.key}
            </button>
          )}
          <button
            type="button"
            className="rm-btn"
            disabled={!hasRealSourceUrl}
            title={
              hasRealSourceUrl
                ? 'Open original Atlassian resource'
                : mode === 'demo'
                  ? 'Sample demo entities do not link to a live Atlassian site'
                  : 'Source URL unavailable for this entity'
            }
            onClick={() => openAtlassianUrl(node.url)}
          >
            <ExternalLink size={14} />
            Open source in Atlassian
          </button>
        </div>
      </div>
    </aside>
  );
};
