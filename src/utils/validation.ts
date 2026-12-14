import type { RiskWeights, SettingsConfig } from '../models/index';

export const DEFAULT_RISK_WEIGHTS: RiskWeights = {
  directDependencyImpact: 30,
  crossTeamImpact: 20,
  priorityAndSeverity: 15,
  releaseAndDeadlineProximity: 15,
  documentationAndReviewGaps: 10,
  dependencyStaleness: 10,
};

export const DEFAULT_SETTINGS: SettingsConfig = {
  weights: { ...DEFAULT_RISK_WEIGHTS },
  includeInferredSignals: true,
  staleDependencyDays: 14,
  confluenceSearchLimit: 6,
  maxGraphDepth: 2,
};

const ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,19}-\d{1,7}$/;
const PROJECT_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,19}$/;

export function isValidIssueKey(value: unknown): value is string {
  return typeof value === 'string' && ISSUE_KEY_REGEX.test(value.trim().toUpperCase());
}

export function normalizeIssueKey(value: string): string {
  return value.trim().toUpperCase();
}

export function isValidProjectKey(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_KEY_REGEX.test(value.trim().toUpperCase());
}

export function sanitizeText(value: unknown, maxLength = 2000): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function normalizeWeights(input?: Partial<RiskWeights>): RiskWeights {
  const merged: RiskWeights = {
    directDependencyImpact: clamp(Number(input?.directDependencyImpact ?? DEFAULT_RISK_WEIGHTS.directDependencyImpact), 0, 100),
    crossTeamImpact: clamp(Number(input?.crossTeamImpact ?? DEFAULT_RISK_WEIGHTS.crossTeamImpact), 0, 100),
    priorityAndSeverity: clamp(Number(input?.priorityAndSeverity ?? DEFAULT_RISK_WEIGHTS.priorityAndSeverity), 0, 100),
    releaseAndDeadlineProximity: clamp(Number(input?.releaseAndDeadlineProximity ?? DEFAULT_RISK_WEIGHTS.releaseAndDeadlineProximity), 0, 100),
    documentationAndReviewGaps: clamp(Number(input?.documentationAndReviewGaps ?? DEFAULT_RISK_WEIGHTS.documentationAndReviewGaps), 0, 100),
    dependencyStaleness: clamp(Number(input?.dependencyStaleness ?? DEFAULT_RISK_WEIGHTS.dependencyStaleness), 0, 100),
  };

  const total =
    merged.directDependencyImpact +
    merged.crossTeamImpact +
    merged.priorityAndSeverity +
    merged.releaseAndDeadlineProximity +
    merged.documentationAndReviewGaps +
    merged.dependencyStaleness;

  if (total <= 0) {
    return { ...DEFAULT_RISK_WEIGHTS };
  }

  if (Math.abs(total - 100) < 0.01) {
    return merged;
  }

  const scale = 100 / total;
  const scaled: RiskWeights = {
    directDependencyImpact: Math.round(merged.directDependencyImpact * scale),
    crossTeamImpact: Math.round(merged.crossTeamImpact * scale),
    priorityAndSeverity: Math.round(merged.priorityAndSeverity * scale),
    releaseAndDeadlineProximity: Math.round(merged.releaseAndDeadlineProximity * scale),
    documentationAndReviewGaps: Math.round(merged.documentationAndReviewGaps * scale),
    dependencyStaleness: Math.round(merged.dependencyStaleness * scale),
  };

  // Fix rounding drift on largest weight
  const newSum =
    scaled.directDependencyImpact +
    scaled.crossTeamImpact +
    scaled.priorityAndSeverity +
    scaled.releaseAndDeadlineProximity +
    scaled.documentationAndReviewGaps +
    scaled.dependencyStaleness;
  scaled.directDependencyImpact += 100 - newSum;

  return scaled;
}

export function safeErrorMessage(error: unknown, fallback = 'Unexpected error occurred'): string {
  if (error instanceof Error) {
    return sanitizeText(error.message, 300) || fallback;
  }
  if (typeof error === 'string') {
    return sanitizeText(error, 300) || fallback;
  }
  return fallback;
}

export function extractPlainTextFromAdf(node: unknown): string {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map(extractPlainTextFromAdf).filter(Boolean).join(' ');
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const ownText = typeof record.text === 'string' ? record.text : '';
    const contentText = record.content ? extractPlainTextFromAdf(record.content) : '';
    return [ownText, contentText].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}
