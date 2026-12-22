import React from 'react';
import { AlertTriangle, Compass, RefreshCw } from 'lucide-react';
import {
  getForgeErrorExplanation,
  type ForgeErrorCategory,
} from '../services/environmentState';
import { RippleMark } from './RippleMark';

interface ForgeConnectionErrorScreenProps {
  category: ForgeErrorCategory;
  errorMessage: string;
  isRetrying: boolean;
  isIssuePanel?: boolean;
  onRetry: () => void;
  onExploreDemo: () => void;
}

export const ForgeConnectionErrorScreen: React.FC<ForgeConnectionErrorScreenProps> = ({
  category,
  errorMessage,
  isRetrying,
  isIssuePanel = false,
  onRetry,
  onExploreDemo,
}) => {
  const explanation = getForgeErrorExplanation(category);

  return (
    <div
      className={isIssuePanel ? 'rm-issue-panel' : 'rm-shell'}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isIssuePanel ? 16 : 32,
        minHeight: isIssuePanel ? 260 : '100vh',
      }}
    >
      <section
        className="rm-glass-hero"
        style={{
          maxWidth: isIssuePanel ? '100%' : 620,
          width: '100%',
        }}
        role="alert"
        aria-labelledby="rm-forge-error-title"
      >
        <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div className="rm-flex-center" style={{ gap: 10 }}>
            <RippleMark size={30} />
            <span className="rm-section-kicker">RippleMap · Forge Runtime</span>
          </div>
          <span className="rm-badge rm-badge-critical rm-mono">
            <AlertTriangle size={11} aria-hidden="true" />
            <span>{explanation.label}</span>
          </span>
        </div>

        <h1
          id="rm-forge-error-title"
          className="rm-editorial-heading"
          style={{ fontSize: isIssuePanel ? 22 : 30, marginBottom: 8 }}
        >
          {explanation.title}
        </h1>

        <p
          style={{
            fontSize: 13.5,
            lineHeight: 1.58,
            color: 'var(--rm-text-secondary)',
            marginTop: 0,
            marginBottom: 14,
          }}
        >
          {explanation.guidance}
        </p>

        <div
          className="rm-card-compact rm-mono"
          style={{
            fontSize: 12,
            color: 'var(--rm-danger)',
            borderColor: 'var(--rm-danger-border)',
            background: 'var(--rm-danger-bg)',
            marginBottom: 16,
            wordBreak: 'break-word',
          }}
        >
          {errorMessage || 'Unknown Forge runtime connection error.'}
        </div>

        <div
          className="rm-muted"
          style={{ fontSize: 12, marginBottom: 16, lineHeight: 1.5 }}
        >
          RippleMap has <strong>not</strong> switched to a live connection or substituted sample data automatically. Retry once the Jira Forge bridge or permissions are ready.
        </div>

        <div className="rm-flex-center" style={{ gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="rm-btn rm-btn-primary"
            onClick={onRetry}
            disabled={isRetrying}
          >
            <RefreshCw size={14} />
            <span>{isRetrying ? 'Retrying connection...' : 'Retry Connection'}</span>
          </button>
          <button
            type="button"
            className="rm-btn"
            onClick={onExploreDemo}
            disabled={isRetrying}
          >
            <Compass size={14} />
            <span>Explore Sample Data (Demo)</span>
          </button>
        </div>
      </section>
    </div>
  );
};
