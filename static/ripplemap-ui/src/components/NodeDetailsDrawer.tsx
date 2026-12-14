import React from 'react';
import { ExternalLink, X } from 'lucide-react';
import { openAtlassianUrl } from '../services/bridgeClient';
import type { ConfidenceLevel, Evidence, ImpactNode } from '../types';
import { ConfidenceBadge, RiskBadge, SourceBadge, TierBadge } from './StatusBadge';

interface NodeDetailsDrawerProps {
  node: ImpactNode | null;
  evidenceList: Evidence[];
  confidenceLevel: ConfidenceLevel;
  confidenceScore: number;
  mode: 'live' | 'demo';
  onClose: () => void;
  onAnalyzeIssue?: (issueKey: string) => void;
}

export const NodeDetailsDrawer: React.FC<NodeDetailsDrawerProps> = ({
  node,
  evidenceList,
  confidenceLevel,
  confidenceScore,
  mode,
  onClose,
  onAnalyzeIssue,
}) => {
  if (!node) return null;

  const matchedEvidence = evidenceList.filter((ev) => node.evidenceIds.includes(ev.id));
  const hasRealSourceUrl = Boolean(node.url);

  return (
    <aside className="rm-drawer" aria-label="Entity inspection drawer">
      <div className="rm-flex-between" style={{ marginBottom: 12 }}>
        <div>
          <div className="rm-muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {node.entityType.replace('_', ' ')}
          </div>
          <h3 style={{ margin: '2px 0 0', fontSize: 16, fontWeight: 700 }}>{node.key}</h3>
        </div>
        <button type="button" className="rm-btn rm-btn-ghost rm-btn-sm" onClick={onClose} aria-label="Close inspection drawer">
          <X size={16} />
        </button>
      </div>

      <div className="rm-list-stack" style={{ gap: 12 }}>
        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{node.label}</div>

        <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
          <RiskBadge level={node.riskLevel} score={node.riskScore} />
          <TierBadge tier={node.tier} verified={node.verified} />
          <SourceBadge source={node.sourceSystem} />
          <ConfidenceBadge level={node.verified ? confidenceLevel : 'Low'} score={node.verified ? confidenceScore : undefined} />
        </div>

        <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
          <div className="rm-muted" style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>
            Source relationship
          </div>
          <div style={{ fontWeight: 650, marginBottom: 8 }}>{node.relationshipToRoot}</div>
          <div className="rm-muted" style={{ fontSize: 11, fontWeight: 600, marginBottom: 2 }}>
            Impact explanation
          </div>
          <div style={{ fontSize: 12.5 }}>{node.impactExplanation}</div>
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
                      {ev.verified ? 'Verified' : 'Inferred'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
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
