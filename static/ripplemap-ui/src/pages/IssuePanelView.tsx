import React from 'react';
import { ExternalLink, FileCheck2, PlusCircle, RefreshCw } from 'lucide-react';
import { RippleMark } from '../components/RippleMark';
import { RiskMeter } from '../components/RiskMeter';
import { RiskBadge, TierBadge } from '../components/StatusBadge';
import { openAtlassianUrl } from '../services/bridgeClient';
import { LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP } from '../services/environmentState';
import type { ImpactAnalysis, RecommendedAction } from '../types';

interface IssuePanelViewProps {
  issueKey: string;
  mode: 'live' | 'demo';
  inForgeRuntime?: boolean;
  analysis: ImpactAnalysis | null;
  isAnalyzing: boolean;
  error: string | null;
  siteUrl?: string;
  onAnalyze: (forceRefresh?: boolean) => void;
  onRequestCreateTask: (rec: RecommendedAction) => void;
  onCreatePassport?: (issueKey: string) => Promise<void> | void;
  onToggleMode: () => void;
}

export const IssuePanelView: React.FC<IssuePanelViewProps> = ({
  issueKey,
  mode,
  inForgeRuntime = true,
  analysis,
  isAnalyzing,
  error,
  siteUrl,
  onAnalyze,
  onRequestCreateTask,
  onCreatePassport,
  onToggleMode,
}) => {
  const directDependencies = (analysis?.nodes ?? []).filter(
    (n) => n.id !== `issue:${analysis?.rootIssue.key}` && n.tier === 'direct'
  );

  return (
    <div className="rm-issue-panel">
      <div className="rm-list-stack" style={{ gap: 10 }}>
        {/* Header Bar */}
        <div className="rm-dark-panel" style={{ padding: '14px 16px' }}>
          <div className="rm-flex-between" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
            <div className="rm-flex-center">
              <RippleMark size={24} variant="dark" />
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 18, lineHeight: 1.08, color: '#F2F1E9' }}>RippleMap Change Review</div>
                <div className="rm-muted rm-mono" style={{ fontSize: 11.5, color: '#B8C9BE' }}>
                  {issueKey || 'Current Issue'}
                  {mode === 'demo' ? ' · DEMO DATA' : ''}
                </div>
              </div>
            </div>
            <div className="rm-flex-center">
              <span title={mode === 'demo' && !inForgeRuntime ? LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP : undefined}>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  disabled={mode === 'demo' && !inForgeRuntime}
                  title={mode === 'demo' && !inForgeRuntime ? LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP : undefined}
                  onClick={() => {
                    if (mode === 'live' || inForgeRuntime) onToggleMode();
                  }}
                >
                  {mode === 'demo' ? 'Live' : 'Demo'}
                </button>
              </span>
              <button
                type="button"
                className="rm-btn rm-btn-primary rm-btn-sm"
                onClick={() => onAnalyze(true)}
                disabled={isAnalyzing}
              >
                {isAnalyzing && <RefreshCw size={12} />}
                {isAnalyzing ? 'Reviewing...' : 'Review downstream impact'}
              </button>
              {onCreatePassport && analysis && (
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => void onCreatePassport(analysis.rootIssue.key)}
                >
                  <FileCheck2 size={12} />
                  Create Passport
                </button>
              )}
            </div>
          </div>
        </div>

        {(error || analysis) && (
          <div className="rm-card-compact">
            {error && (
              <div className="rm-alert rm-alert-error" style={{ fontSize: 12, marginBottom: analysis ? 8 : 0 }}>
                {error}
              </div>
            )}

            {analysis && (
              <div>
                <RiskMeter risk={analysis.risk} compact />
                <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)', marginTop: 8 }}>
                  {analysis.fourQuestions.whatAffected}
                </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 6,
                  marginTop: 8,
                }}
              >
                <div className="rm-card-compact" style={{ padding: '6px 6px', textAlign: 'center' }}>
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.05 }}>{analysis.stats.directCount}</div>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Direct</div>
                </div>
                <div className="rm-card-compact" style={{ padding: '6px 6px', textAlign: 'center' }}>
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.05 }}>{analysis.stats.indirectCount}</div>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Indirect</div>
                </div>
                <div className="rm-card-compact" style={{ padding: '6px 6px', textAlign: 'center' }}>
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.05 }}>{analysis.stats.inferredCount}</div>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Inferred</div>
                </div>
                <div className="rm-card-compact" style={{ padding: '6px 6px', textAlign: 'center' }}>
                  <div className="rm-serif" style={{ fontWeight: 600, fontSize: 21, lineHeight: 1.05 }}>{analysis.stats.affectedTeamsCount}</div>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Teams</div>
                </div>
              </div>
            </div>
            )}
          </div>
        )}

        {analysis && (
          <>
            {/* Potentially Impacted Teams */}
            <div className="rm-card-compact">
              <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                Potentially impacted teams ({analysis.teams.length})
              </div>
              {analysis.teams.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12 }}>
                  No additional teams identified.
                </div>
              ) : (
                <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {analysis.teams.map((t) => (
                    <span key={t.id} className="rm-badge rm-badge-neutral">
                      {t.name} ({t.verified ? 'Verified' : 'Inferred'})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Direct Dependencies */}
            <div className="rm-card-compact">
              <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                Direct dependencies ({directDependencies.length})
              </div>
              {directDependencies.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12 }}>
                  No direct downstream dependencies found for {analysis.rootIssue.key}.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 6 }}>
                  {directDependencies.slice(0, 5).map((node) => (
                    <div
                      key={node.id}
                      style={{
                        padding: '7px 9px',
                        border: '1px solid var(--rm-border)',
                        borderRadius: 6,
                      }}
                    >
                      <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                        <strong style={{ fontSize: 12 }}>{node.key}</strong>
                        <RiskBadge level={node.riskLevel} />
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--rm-text-secondary)', marginBottom: 4 }}>
                        {node.impactExplanation}
                      </div>
                      <div className="rm-flex-between">
                        <TierBadge tier={node.tier} verified={node.verified} />
                        {node.url && (
                          <button
                            type="button"
                            className="rm-btn rm-btn-ghost rm-btn-sm"
                            style={{ padding: '2px 4px', fontSize: 11 }}
                            onClick={() => openAtlassianUrl(node.url)}
                          >
                            <ExternalLink size={11} /> Open source
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Suggested Next Steps */}
            <div className="rm-card-compact">
              <div style={{ fontWeight: 700, fontSize: 12.5, marginBottom: 6 }}>
                Suggested next steps ({analysis.recommendations.length})
              </div>
              <div className="rm-list-stack" style={{ gap: 6 }}>
                {analysis.recommendations.slice(0, 4).map((rec) => (
                  <div
                    key={rec.id}
                    style={{
                      padding: '7px 9px',
                      border: '1px solid var(--rm-border)',
                      borderRadius: 6,
                    }}
                  >
                    <div className="rm-flex-between" style={{ marginBottom: 2 }}>
                      <strong style={{ fontSize: 12 }}>{rec.title}</strong>
                      <span className="rm-badge rm-badge-primary">{rec.priority}</span>
                    </div>
                    <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 5 }}>
                      {rec.explanation}
                    </div>
                    {rec.executedIssueKey ? (
                      <div className="rm-alert rm-alert-success" style={{ padding: '4px 8px', fontSize: 11.5 }}>
                        Created {rec.executedIssueKey}
                      </div>
                    ) : rec.canCreateJiraTask ? (
                      <button
                        type="button"
                        className="rm-btn rm-btn-primary rm-btn-sm"
                        onClick={() => onRequestCreateTask(rec)}
                      >
                        <PlusCircle size={12} />
                        Create Jira Task
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* Link guidance to full Impact Explorer */}
            <div className="rm-card-compact rm-flex-between" style={{ background: 'var(--rm-surface-subtle)' }}>
              <span className="rm-muted" style={{ fontSize: 11.5 }}>
                Open <strong>Apps → RippleMap</strong> in Jira for the full interactive graph and risk breakdown.
              </span>
              {siteUrl && (
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => openAtlassianUrl(`${siteUrl.replace(/\/$/, '')}/jira`)}
                >
                  <ExternalLink size={11} /> Jira Apps
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
