import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import type { CreateTaskInput, RecommendedAction } from '../types';

interface ConfirmTaskModalProps {
  recommendation: RecommendedAction;
  rootIssueKey: string;
  defaultProjectKey: string;
  mode: 'live' | 'demo';
  isSubmitting: boolean;
  onCancel: () => void;
  onConfirm: (input: CreateTaskInput) => Promise<void>;
}

export const ConfirmTaskModal: React.FC<ConfirmTaskModalProps> = ({
  recommendation,
  rootIssueKey,
  defaultProjectKey,
  mode,
  isSubmitting,
  onCancel,
  onConfirm,
}) => {
  const suggested = recommendation.suggestedTask;
  const [projectKey, setProjectKey] = useState(suggested?.projectKey || defaultProjectKey);
  const [issueType, setIssueType] = useState(suggested?.issueType || 'Task');
  const [summary, setSummary] = useState(
    suggested?.summary || `[RippleMap] ${recommendation.title}`
  );
  const [description, setDescription] = useState(
    suggested?.description || `${recommendation.explanation}\n\nNext step: ${recommendation.suggestedNextStep}`
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConfirm({
      projectKey: projectKey.trim().toUpperCase(),
      issueType: issueType.trim() || 'Task',
      summary: summary.trim(),
      description: description.trim(),
      parentIssueKey: rootIssueKey,
      labels: suggested?.labels || ['ripplemap-remediation'],
      recommendationId: recommendation.id,
      confirmed: true,
    });
  };

  return (
    <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rm-confirm-title">
      <div className="rm-modal">
        <div className="rm-flex-between" style={{ marginBottom: 12 }}>
          <h2 id="rm-confirm-title" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
            Confirm Remediation Jira Task
          </h2>
          <button type="button" className="rm-btn rm-btn-ghost rm-btn-sm" onClick={onCancel} aria-label="Close confirmation dialog">
            <X size={16} />
          </button>
        </div>

        {mode === 'demo' ? (
          <div className="rm-alert rm-alert-warn" style={{ marginBottom: 14 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Demo simulation only:</strong> Confirming here records a sample event in Demo Activity without calling Jira. Switch to Live Mode in an installed Jira workspace to create a real issue.
            </div>
          </div>
        ) : (
          <div className="rm-alert rm-alert-info" style={{ marginBottom: 14 }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              Confirm the project and details below. RippleMap will create this issue in Jira using your authenticated user permissions and link it to <strong>{rootIssueKey}</strong>.
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="rm-list-stack" style={{ gap: 11 }}>
          <div className="rm-grid-2" style={{ gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Target Project Key
              </label>
              <input
                className="rm-input rm-mono"
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Issue Type
              </label>
              <input
                className="rm-input"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Summary
            </label>
            <input
              className="rm-input"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              maxLength={250}
              required
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              Description & Evidence Rationale
            </label>
            <textarea
              className="rm-textarea"
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="rm-muted" style={{ fontSize: 12 }}>
            Link: <span className="rm-mono">Relates to {rootIssueKey}</span> · Suggested owner:{' '}
            <strong>{recommendation.targetOwnerOrTeam || 'Unassigned'}</strong>
          </div>

          <div className="rm-flex-between" style={{ marginTop: 6 }}>
            <button type="button" className="rm-btn" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </button>
            <button
              type="submit"
              className="rm-btn rm-btn-primary"
              disabled={isSubmitting || !projectKey.trim() || !summary.trim()}
            >
              {isSubmitting
                ? 'Creating Jira Task...'
                : mode === 'demo'
                  ? 'Confirm Demo Simulation'
                  : 'Confirm & Create Jira Task'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
