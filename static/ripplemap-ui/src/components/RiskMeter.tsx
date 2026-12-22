import React from 'react';
import type { RiskAssessment } from '../types';
import { ConfidenceBadge, RiskBadge } from './StatusBadge';

export const RiskMeter: React.FC<{ risk: RiskAssessment; compact?: boolean }> = ({
  risk,
  compact = false,
}) => {
  const color =
    risk.riskLevel === 'Critical'
      ? 'var(--rm-danger)'
      : risk.riskLevel === 'High'
        ? 'var(--rm-high)'
        : risk.riskLevel === 'Medium'
          ? 'var(--rm-warning)'
          : 'var(--rm-success)';

  return (
    <div className="rm-list-stack" style={{ gap: compact ? 8 : 11 }}>
      <div className="rm-flex-between" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <div className="rm-section-kicker" style={{ marginBottom: 3 }}>
            Calculated Risk Score
          </div>
          <div className="rm-flex-center">
            <span
              className="rm-serif"
              style={{
                fontSize: compact ? 28 : 36,
                fontWeight: 600,
                lineHeight: 0.96,
                letterSpacing: '-0.025em',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {risk.overallScore}
              <span
                className="rm-mono rm-muted"
                style={{ fontSize: 13, fontWeight: 400, marginLeft: 3 }}
              >
                /100
              </span>
            </span>
            <RiskBadge level={risk.riskLevel} />
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="rm-section-kicker" style={{ marginBottom: 4 }}>
            Evidence Confidence
          </div>
          <ConfidenceBadge level={risk.confidenceLevel} score={risk.confidenceScore} />
        </div>
      </div>

      <div className="rm-meter-track" aria-label={`Risk score ${risk.overallScore} out of 100`}>
        <div
          className="rm-meter-fill"
          style={{ width: `${risk.overallScore}%`, background: color }}
        />
      </div>

      {!compact && (
        <div className="rm-muted" style={{ fontSize: 13, lineHeight: 1.5, maxWidth: '58ch' }}>
          {risk.confidenceReason}
        </div>
      )}
    </div>
  );
};
