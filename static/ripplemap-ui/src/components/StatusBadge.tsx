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
      <span>
        {level}
        {typeof score === 'number' ? ` · ${score}` : ''}
      </span>
    </span>
  );
};

export const ConfidenceBadge: React.FC<{ level: ConfidenceLevel; score?: number }> = ({
  level,
  score,
}) => {
  const cls =
    level === 'High'
      ? 'rm-badge-primary'
      : level === 'Medium'
        ? 'rm-badge-medium'
        : 'rm-badge-neutral';
  return (
    <span className={`rm-badge ${cls}`}>
      {level} confidence{typeof score === 'number' ? ` (${score}%)` : ''}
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
        Inferred · Unverified
      </span>
    );
  }
  if (tier === 'direct') {
    return <span className="rm-badge rm-badge-primary">Verified · Direct</span>;
  }
  return <span className="rm-badge rm-badge-neutral">Verified · 2nd Hop</span>;
};

export const SourceBadge: React.FC<{ source: SourceSystem }> = ({ source }) => {
  const label =
    source === 'jira'
      ? 'Jira Cloud'
      : source === 'confluence'
        ? 'Confluence'
        : source === 'teamwork_graph'
          ? 'Teamwork Graph'
          : 'Heuristic Inference';
  return <span className="rm-badge rm-badge-neutral">{label}</span>;
};

export const HealthBadge: React.FC<{ status: IntegrationHealthState }> = ({ status }) => {
  if (status === 'connected') {
    return (
      <span className="rm-badge rm-badge-low">
        <CheckCircle2 size={11} aria-hidden="true" />
        Connected
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="rm-badge rm-badge-medium">
        <AlertCircle size={11} aria-hidden="true" />
        Partially available
      </span>
    );
  }
  if (status === 'awaiting_authorization') {
    return (
      <span className="rm-badge rm-badge-medium">
        <Clock size={11} aria-hidden="true" />
        Authorization required
      </span>
    );
  }
  if (status === 'manifest_configured') {
    return (
      <span className="rm-badge rm-badge-neutral">
        <HelpCircle size={11} aria-hidden="true" />
        Manifest configured, not verified
      </span>
    );
  }
  return (
    <span className="rm-badge rm-badge-critical">
      <AlertTriangle size={11} aria-hidden="true" />
      Unavailable
    </span>
  );
};
