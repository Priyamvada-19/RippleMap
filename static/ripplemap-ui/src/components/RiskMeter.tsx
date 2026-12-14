import React from 'react';
import type { RiskAssessment } from '../types';
import { ConfidenceBadge, RiskBadge } from './StatusBadge';

export const RiskMeter: React.FC<{ risk: RiskAssessment; compact?: boolean }> = ({
  risk,
  compact = false,
}) => {
  const color =
    risk.riskLevel === 'Critical'
      ? 'var(--rm-risk-critical)'
      : risk.riskLevel === 'High'
        ? 'var(--rm-risk-high)'
        : risk.riskLevel === 'Medium'
          ? 'var(--rm-risk-medium)'
          : 'var(--rm-risk-low)';

  return (
    <div className="rm-list-stack" style={{ gap: compact ? 8 : 12 }}>
      <div className="rm-flex-between" style={{ flexWrap: 'wrap' }}>
        <div>
          <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 2 }}>
            Application Risk Score
          </div>
          <div className="rm-flex-center">
            <span style={{ fontSize: compact ? 22 : 26, fontWeight: 750 }}>
              {risk.overallScore}
              <span className="rm-muted" style={{ fontSize: 13, fontWeight: 500 }}>
                /100
              </span>
            </span>
            <RiskBadge level={risk.riskLevel} />
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 4 }}>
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
        <div className="rm-muted" style={{ fontSize: 12 }}>
          {risk.confidenceReason}
        </div>
      )}
    </div>
  );
};
