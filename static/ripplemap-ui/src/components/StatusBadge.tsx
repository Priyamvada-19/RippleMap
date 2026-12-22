import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
} from 'lucide-react';
import type {
  ConfidenceLevel,
  ConnectionTier,
  IntegrationHealthState,
  RiskLevel,
  SourceSystem,
} from '../types';

export const RiskBadge: React.FC<{ level: RiskLevel; score?: number }> = ({ level, score }) => {
  const cls =
    level === 'Critical'
      ? 'rm-badge-critical'
      : level === 'High'
        ? 'rm-badge-high'
        : level === 'Medium'
          ? 'rm-badge-medium'
          : 'rm-badge-low';

  const Icon =
    level === 'Critical'
      ? ShieldAlert
      : level === 'High'
        ? AlertTriangle
        : level === 'Medium'
          ? AlertCircle
          : CheckCircle2;

  return (
    <span className={`rm-badge ${cls}`}>
      <Icon size={11} aria-hidden="true" />
      <span>{level}</span>
      {typeof score === 'number' && (
        <span className="rm-mono" style={{ opacity: 0.9 }}>
          {score}
        </span>
      )}
    </span>
  );
};

export const ConfidenceBadge: React.FC<{ level: ConfidenceLevel; score?: number }> = ({
  level,
  score,
}) => {
  const cls =
    level === 'High'
      ? 'rm-badge-cobalt'
      : level === 'Medium'
        ? 'rm-badge-medium'
        : 'rm-badge-neutral';
  return (
    <span className={`rm-badge ${cls}`}>
      <span>{level} confidence</span>
      {typeof score === 'number' && <span className="rm-mono">{score}%</span>}
    </span>
  );
};

export const TierBadge: React.FC<{ tier: ConnectionTier; verified: boolean }> = ({
  tier,
  verified,
}) => {
  if (!verified || tier === 'inferred') {
    return (
      <span className="rm-badge rm-badge-medium">
        <HelpCircle size={11} aria-hidden="true" />
        <span>Inferred</span>
      </span>
    );
  }
  if (tier === 'direct') {
    return <span className="rm-badge rm-badge-cobalt">Observed · Direct</span>;
  }
  return <span className="rm-badge rm-badge-neutral">Observed · 2nd Hop</span>;
};

export const SourceBadge: React.FC<{ source: SourceSystem }> = ({ source }) => {
  const label =
    source === 'jira'
      ? 'Jira'
      : source === 'confluence'
        ? 'Confluence'
        : source === 'teamwork_graph'
          ? 'Teamwork Graph'
          : 'Heuristic';
  return <span className="rm-badge rm-badge-neutral">{label}</span>;
};

export const HealthBadge: React.FC<{ status: IntegrationHealthState }> = ({ status }) => {
  if (status === 'connected') {
    return (
      <span className="rm-badge rm-badge-low">
        <CheckCircle2 size={11} aria-hidden="true" />
        <span>Connected</span>
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="rm-badge rm-badge-medium">
        <AlertCircle size={11} aria-hidden="true" />
        <span>Partial / limited</span>
      </span>
    );
  }
  if (status === 'awaiting_authorization') {
    return (
      <span className="rm-badge rm-badge-high">
        <Clock size={11} aria-hidden="true" />
        <span>Permission missing</span>
      </span>
    );
  }
  if (status === 'manifest_configured') {
    return (
      <span className="rm-badge rm-badge-neutral">
        <HelpCircle size={11} aria-hidden="true" />
        <span>Available / not configured</span>
      </span>
    );
  }
  if (status === 'not_connected') {
    return (
      <span className="rm-badge rm-badge-neutral">
        <Clock size={11} aria-hidden="true" />
        <span>Not connected</span>
      </span>
    );
  }
  return (
    <span className="rm-badge rm-badge-critical">
      <AlertTriangle size={11} aria-hidden="true" />
      <span>Request failed / unavailable</span>
    </span>
  );
};
