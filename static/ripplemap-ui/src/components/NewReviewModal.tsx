import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Search, X } from 'lucide-react';
import { lookupLiveIssue } from '../services/bridgeClient';
import type { IssueSummaryItem } from '../types';

interface NewReviewModalProps {
  mode: 'live' | 'demo';
  issues: IssueSummaryItem[];
  onClose: () => void;
  onStartReview: (issueKey: string) => void;
  onExploreSample: () => void;
}

export const NewReviewModal: React.FC<NewReviewModalProps> = ({
  mode,
  issues,
  onClose,
  onStartReview,
  onExploreSample,
}) => {
  const [issueKeyInput, setIssueKeyInput] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [verifiedIssue, setVerifiedIssue] = useState<IssueSummaryItem | null>(null);

  const projects = useMemo(
    () => ['ALL', ...Array.from(new Set(issues.map((i) => i.projectKey)))],
    [issues]
  );

  const filteredIssues = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return issues.filter((i) => {
      if (projectFilter !== 'ALL' && i.projectKey !== projectFilter) return false;
      if (q && !`${i.key} ${i.summary} ${i.assigneeName || ''}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [issues, projectFilter, searchQuery]);

  const handleVerifyKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = issueKeyInput.trim().toUpperCase();
    setLookupError(null);
    setVerifiedIssue(null);

    if (!/^[A-Z][A-Z0-9_]{0,19}-\d{1,7}$/.test(key)) {
      setLookupError('Enter a valid Jira issue key (example: PAY-104).');
      return;
    }

    if (mode === 'demo') {
      const found = issues.find((i) => i.key === key);
      if (!found) {
        setLookupError(
          `Issue ${key} was not found in the Demo Workspace (available: ${issues.map((i) => i.key).join(', ')}).`
        );
        return;
      }
      setVerifiedIssue(found);
      return;
    }

    setIsLookingUp(true);
    try {
      const retrieved = await lookupLiveIssue(key);
      setVerifiedIssue(retrieved);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : `Could not retrieve Jira issue ${key}.`
      );
    } finally {
      setIsLookingUp(false);
    }
  };

  return (
    <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rm-new-review-title">
      <div className="rm-modal" style={{ maxWidth: 640 }}>
        <div className="rm-flex-between" style={{ marginBottom: 12 }}>
          <div>
            <h2 id="rm-new-review-title" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
              New Impact Review
            </h2>
            <div className="rm-muted" style={{ fontSize: 12 }}>
              Retrieve and verify a Jira issue before mapping its downstream dependencies.
            </div>
          </div>
          <button type="button" className="rm-btn rm-btn-ghost rm-btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleVerifyKey} className="rm-flex-center" style={{ marginBottom: 12 }}>
          <input
            className="rm-input rm-mono"
            placeholder="Enter Jira issue key (e.g. PAY-104)"
            value={issueKeyInput}
            onChange={(e) => {
              setIssueKeyInput(e.target.value.toUpperCase());
              setVerifiedIssue(null);
              setLookupError(null);
            }}
            aria-label="Jira issue key"
          />
          <button type="submit" className="rm-btn" disabled={isLookingUp || !issueKeyInput.trim()}>
            {isLookingUp ? 'Retrieving...' : 'Lookup Issue'}
          </button>
        </form>

        {lookupError && (
          <div className="rm-alert rm-alert-error" style={{ marginBottom: 12 }}>
            <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{lookupError}</span>
          </div>
        )}

        {verifiedIssue && (
          <div className="rm-alert rm-alert-success" style={{ marginBottom: 12, justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div className="rm-mono" style={{ fontWeight: 700 }}>
                  {verifiedIssue.key} · {verifiedIssue.status} · {verifiedIssue.priority}
                </div>
                <div>{verifiedIssue.summary}</div>
              </div>
            </div>
            <button
              type="button"
              className="rm-btn rm-btn-primary rm-btn-sm"
              onClick={() => {
                onStartReview(verifiedIssue.key);
                onClose();
              }}
            >
              Review change <ArrowRight size={13} />
            </button>
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--rm-border)', paddingTop: 12, marginTop: 4 }}>
          <div className="rm-flex-between" style={{ marginBottom: 8, gap: 8 }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={14} style={{ position: 'absolute', left: 9, top: 10, color: 'var(--rm-muted)' }} />
              <input
                className="rm-input"
                style={{ paddingLeft: 28 }}
                placeholder="Filter workspace issues..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select
              className="rm-select"
              style={{ width: 160 }}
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

          <div className="rm-list-stack" style={{ maxHeight: 240, overflowY: 'auto', gap: 6 }}>
            {filteredIssues.length === 0 ? (
              <div className="rm-muted" style={{ fontSize: 12.5, padding: 10 }}>
                No matching issues listed. Use Lookup Issue above to fetch any accessible Jira issue by key.
              </div>
            ) : (
              filteredIssues.map((issue) => (
                <button
                  key={issue.key}
                  type="button"
                  className="rm-issue-row"
                  style={{ textAlign: 'left', width: '100%' }}
                  onClick={() => {
                    onStartReview(issue.key);
                    onClose();
                  }}
                >
                  <div className="rm-flex-between">
                    <span className="rm-mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                      {issue.key}
                    </span>
                    <span className="rm-badge rm-badge-neutral">{issue.projectKey} · {issue.status}</span>
                  </div>
                  <div style={{ fontSize: 12.5, marginTop: 2 }}>{issue.summary}</div>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rm-flex-between" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--rm-border)' }}>
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={() => {
              onExploreSample();
              onClose();
            }}
          >
            Explore sample scenario (PAY-104)
          </button>
          <button type="button" className="rm-btn rm-btn-sm" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
