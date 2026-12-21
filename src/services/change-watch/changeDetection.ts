import type {
  ChangeCategory,
  ChangeImpactStatus,
  ChangeWatchEvidenceItem,
  ChangeWatchNotification,
  ChangeWatchRecord,
  DetectedFieldChange,
  ImpactAnalysis,
  ImpactComparisonDelta,
  WatchSubscription,
} from '../../models/index';
import { sanitizeText } from '../../utils/validation';

export interface ForgeChangelogItem {
  field?: string;
  fieldId?: string;
  fieldtype?: string;
  from?: string | null;
  fromString?: string | null;
  to?: string | null;
  toString?: string | null;
}

export interface JiraEventIssuePayload {
  id?: string;
  key?: string;
  self?: string;
  fields?: {
    summary?: string;
    status?: { name?: string };
    priority?: { name?: string };
    project?: { id?: string; key?: string; name?: string };
    assignee?: { accountId?: string; displayName?: string } | null;
    components?: Array<{ id?: string; name?: string }>;
    fixVersions?: Array<{ id?: string; name?: string }>;
    duedate?: string | null;
    updated?: string;
  };
}

export interface RawForgeJiraEvent {
  eventType?: string;
  selfGenerated?: boolean;
  timestamp?: string | number;
  atlassianId?: string;
  id?: string;
  issue?: JiraEventIssuePayload;
  changelog?: {
    id?: string;
    items?: ForgeChangelogItem[];
  };
  // Issue link event fields (avi:jira:created:issuelink / avi:jira:deleted:issuelink)
  sourceIssueId?: string;
  destinationIssueId?: string;
  sourceProjectId?: string;
  destinationProjectId?: string;
  issueLinkType?: {
    id?: string;
    name?: string;
    inward?: string;
    outward?: string;
    style?: string;
  };
  associatedUsers?: Array<{ accountId?: string }>;
}

export interface RawForgeEventContext {
  cloudId?: string;
  installContext?: string;
  principal?: { accountId?: string };
  installation?: {
    contexts?: Array<{ cloudId?: string }>;
  };
}

export interface ParsedJiraEvent {
  valid: boolean;
  invalidReason?: string;
  eventId: string;
  eventType: string;
  cloudId?: string;
  selfGenerated: boolean;
  actorAccountId?: string;
  timestampIso: string;
  isIssueLinkEvent: boolean;
  isIssueCreatedEvent: boolean;
  issueId?: string;
  issueKey?: string;
  issueSummary?: string;
  projectId?: string;
  projectKey?: string;
  secondaryIssueId?: string;
  secondaryProjectId?: string;
  linkTypeName?: string;
  changedFields: DetectedFieldChange[];
  primaryCategory: ChangeCategory;
  hasMeaningfulChange: boolean;
}

const SUPPORTED_EVENT_TYPES = new Set([
  'avi:jira:updated:issue',
  'avi:jira:created:issue',
  'avi:jira:created:issuelink',
  'avi:jira:deleted:issuelink',
]);

function normalizeTimestampIso(ts?: string | number): string {
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return new Date(ts).toISOString();
  }
  if (typeof ts === 'string' && ts.trim()) {
    const parsed = Date.parse(ts);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return new Date().toISOString();
}

export function extractCloudIdFromContext(context?: RawForgeEventContext): string | undefined {
  if (context?.cloudId) return context.cloudId;
  if (context?.installation?.contexts?.[0]?.cloudId) {
    return context.installation.contexts[0].cloudId;
  }
  if (context?.installContext) {
    const match = context.installContext.match(/site\/([a-zA-Z0-9._-]+)/);
    return match?.[1] || context.installContext;
  }
  return undefined;
}

function cleanChangeValue(raw?: string | null): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = sanitizeText(String(raw), 160);
  return trimmed.length > 0 ? trimmed : undefined;
}

function referencesDocumentationEvidence(text?: string): boolean {
  if (!text) return false;
  return /\b(confluence|runbook|spec|openapi|api doc|architecture doc|wiki\/spaces)\b/i.test(text);
}

export function classifyChangelogItem(item: ForgeChangelogItem): DetectedFieldChange {
  const fieldRaw = sanitizeText(item.field || item.fieldId || 'unknown', 60);
  const fieldLower = fieldRaw.toLowerCase();
  const fieldIdLower = (item.fieldId || '').toLowerCase();

  const previousValue = cleanChangeValue(item.fromString ?? item.from);
  const newValue = cleanChangeValue(item.toString ?? item.to);

  if (
    fieldLower.includes('link') ||
    fieldIdLower === 'issuelinks' ||
    fieldLower === 'remoteissuelink'
  ) {
    return {
      field: 'Issue links',
      fieldId: item.fieldId || 'issuelinks',
      category: 'dependency',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (fieldLower === 'priority' || fieldIdLower === 'priority') {
    return {
      field: 'Priority',
      fieldId: item.fieldId || 'priority',
      category: 'priority',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (fieldLower === 'status' || fieldIdLower === 'status') {
    return {
      field: 'Status',
      fieldId: item.fieldId || 'status',
      category: 'workflow',
      previousValue,
      newValue,
      significance: 'medium',
    };
  }

  if (
    fieldLower === 'duedate' ||
    fieldLower === 'due date' ||
    fieldIdLower === 'duedate'
  ) {
    return {
      field: 'Due date',
      fieldId: item.fieldId || 'duedate',
      category: 'workflow',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (
    fieldLower === 'assignee' ||
    fieldIdLower === 'assignee' ||
    fieldLower === 'reporter' ||
    fieldIdLower === 'reporter'
  ) {
    return {
      field: fieldLower.includes('reporter') ? 'Reporter' : 'Assignee',
      fieldId: item.fieldId || fieldLower,
      category: 'ownership',
      previousValue,
      newValue,
      significance: 'medium',
    };
  }

  if (
    fieldLower === 'component' ||
    fieldLower === 'components' ||
    fieldIdLower === 'components'
  ) {
    return {
      field: 'Components',
      fieldId: item.fieldId || 'components',
      category: 'structural',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (
    fieldLower === 'fix version' ||
    fieldLower === 'fixversion' ||
    fieldLower === 'fixversions' ||
    fieldIdLower === 'fixversions'
  ) {
    return {
      field: 'Fix versions',
      fieldId: item.fieldId || 'fixVersions',
      category: 'structural',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (fieldLower === 'project' || fieldIdLower === 'project') {
    return {
      field: 'Project',
      fieldId: item.fieldId || 'project',
      category: 'structural',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (
    fieldLower === 'parent' ||
    fieldLower === 'issueparentassociation' ||
    fieldIdLower === 'parent'
  ) {
    return {
      field: 'Parent',
      fieldId: item.fieldId || 'parent',
      category: 'structural',
      previousValue,
      newValue,
      significance: 'high',
    };
  }

  if (fieldLower === 'summary' || fieldIdLower === 'summary') {
    const isDoc =
      referencesDocumentationEvidence(newValue) || referencesDocumentationEvidence(previousValue);
    return {
      field: 'Summary',
      fieldId: item.fieldId || 'summary',
      category: isDoc ? 'documentation' : 'structural',
      previousValue,
      newValue,
      significance: 'medium',
    };
  }

  if (fieldLower === 'description' || fieldIdLower === 'description') {
    const isDoc =
      referencesDocumentationEvidence(newValue) || referencesDocumentationEvidence(previousValue);
    return {
      field: 'Description',
      fieldId: item.fieldId || 'description',
      category: isDoc ? 'documentation' : 'structural',
      previousValue,
      newValue,
      significance: 'medium',
    };
  }

  // Trivial/noise Jira metadata fields (e.g. Rank, Time Spent, Attachment ordering)
  if (
    fieldLower === 'rank' ||
    fieldLower.includes('timespent') ||
    fieldLower.includes('worklog') ||
    fieldLower === 'labels'
  ) {
    return {
      field: fieldRaw,
      fieldId: item.fieldId,
      category: 'general',
      previousValue,
      newValue,
      significance: 'low',
    };
  }

  // Custom fields or unknown fields without assumptions
  return {
    field: fieldRaw,
    fieldId: item.fieldId,
    category: 'general',
    previousValue,
    newValue,
    significance: 'low',
  };
}

function choosePrimaryCategory(changes: DetectedFieldChange[]): ChangeCategory {
  const priorityOrder: ChangeCategory[] = [
    'dependency',
    'priority',
    'structural',
    'workflow',
    'ownership',
    'documentation',
    'general',
  ];
  for (const cat of priorityOrder) {
    if (changes.some((c) => c.category === cat && c.significance !== 'low')) {
      return cat;
    }
  }
  return changes[0]?.category ?? 'general';
}

export function parseJiraEventPayload(
  rawEvent: unknown,
  context?: RawForgeEventContext
): ParsedJiraEvent {
  if (!rawEvent || typeof rawEvent !== 'object') {
    return {
      valid: false,
      invalidReason: 'Event payload is missing or not an object.',
      eventId: '',
      eventType: 'unknown',
      selfGenerated: false,
      timestampIso: new Date().toISOString(),
      isIssueLinkEvent: false,
      isIssueCreatedEvent: false,
      changedFields: [],
      primaryCategory: 'general',
      hasMeaningfulChange: false,
    };
  }

  const ev = rawEvent as RawForgeJiraEvent;
  const eventType = sanitizeText(ev.eventType, 80);
  if (!eventType || !SUPPORTED_EVENT_TYPES.has(eventType)) {
    return {
      valid: false,
      invalidReason: `Unsupported or missing Jira eventType: "${eventType || 'none'}".`,
      eventId: '',
      eventType: eventType || 'unknown',
      selfGenerated: Boolean(ev.selfGenerated),
      timestampIso: normalizeTimestampIso(ev.timestamp),
      isIssueLinkEvent: false,
      isIssueCreatedEvent: false,
      changedFields: [],
      primaryCategory: 'general',
      hasMeaningfulChange: false,
    };
  }

  const cloudId = extractCloudIdFromContext(context);
  const selfGenerated = Boolean(ev.selfGenerated);
  const timestampIso = normalizeTimestampIso(ev.timestamp);
  const actorAccountId = sanitizeText(
    ev.atlassianId || context?.principal?.accountId || ev.associatedUsers?.[0]?.accountId,
    80
  ) || undefined;

  if (
    eventType === 'avi:jira:created:issuelink' ||
    eventType === 'avi:jira:deleted:issuelink'
  ) {
    const sourceIssueId = sanitizeText(ev.sourceIssueId, 40) || undefined;
    const destinationIssueId = sanitizeText(ev.destinationIssueId, 40) || undefined;
    if (!sourceIssueId && !destinationIssueId) {
      return {
        valid: false,
        invalidReason: 'Issue link event missing sourceIssueId and destinationIssueId.',
        eventId: '',
        eventType,
        cloudId,
        selfGenerated,
        actorAccountId,
        timestampIso,
        isIssueLinkEvent: true,
        isIssueCreatedEvent: false,
        changedFields: [],
        primaryCategory: 'dependency',
        hasMeaningfulChange: false,
      };
    }

    const linkName = sanitizeText(
      ev.issueLinkType?.outward || ev.issueLinkType?.name || 'Issue Link',
      80
    );
    const isCreated = eventType === 'avi:jira:created:issuelink';
    const linkId = sanitizeText(ev.id, 60) || `${sourceIssueId || 'src'}-${destinationIssueId || 'dst'}`;
    const eventId = `${eventType}:${linkId}:${timestampIso}`;

    const changedFields: DetectedFieldChange[] = [
      {
        field: 'Issue links',
        fieldId: 'issuelinks',
        category: 'dependency',
        previousValue: isCreated ? undefined : linkName,
        newValue: isCreated ? linkName : undefined,
        significance: 'high',
      },
    ];

    return {
      valid: true,
      eventId,
      eventType,
      cloudId,
      selfGenerated,
      actorAccountId,
      timestampIso,
      isIssueLinkEvent: true,
      isIssueCreatedEvent: false,
      issueId: sourceIssueId || destinationIssueId,
      projectId: sanitizeText(ev.sourceProjectId || ev.destinationProjectId, 40) || undefined,
      secondaryIssueId:
        sourceIssueId && destinationIssueId ? destinationIssueId : undefined,
      secondaryProjectId: sanitizeText(ev.destinationProjectId, 40) || undefined,
      linkTypeName: linkName,
      changedFields,
      primaryCategory: 'dependency',
      hasMeaningfulChange: true,
    };
  }

  // Issue created / updated
  const issueId = sanitizeText(ev.issue?.id, 40) || undefined;
  const issueKey = sanitizeText(ev.issue?.key, 40)?.toUpperCase() || undefined;
  if (!issueId && !issueKey) {
    return {
      valid: false,
      invalidReason: 'Jira issue event missing both issue.id and issue.key.',
      eventId: '',
      eventType,
      cloudId,
      selfGenerated,
      actorAccountId,
      timestampIso,
      isIssueLinkEvent: false,
      isIssueCreatedEvent: eventType === 'avi:jira:created:issue',
      changedFields: [],
      primaryCategory: 'general',
      hasMeaningfulChange: false,
    };
  }

  const projectId = sanitizeText(ev.issue?.fields?.project?.id, 40) || undefined;
  const projectKey =
    sanitizeText(ev.issue?.fields?.project?.key, 40)?.toUpperCase() ||
    (issueKey ? issueKey.split('-')[0] : undefined);
  const issueSummary = sanitizeText(ev.issue?.fields?.summary, 240) || undefined;
  const isCreated = eventType === 'avi:jira:created:issue';

  let changedFields: DetectedFieldChange[] = (ev.changelog?.items ?? []).map(classifyChangelogItem);
  if (isCreated && changedFields.length === 0) {
    changedFields = [
      {
        field: 'Issue created',
        fieldId: 'created',
        category: 'structural',
        previousValue: undefined,
        newValue: issueSummary || issueKey || 'New issue',
        significance: 'high',
      },
    ];
  } else if (!isCreated && changedFields.length === 0) {
    // Payload omitted changelog items; still allow refresh check as low/medium update without inventing fields
    changedFields = [
      {
        field: 'Issue updated',
        fieldId: 'updated',
        category: 'general',
        previousValue: undefined,
        newValue: undefined,
        significance: 'low',
      },
    ];
  }

  const changelogId = sanitizeText(ev.changelog?.id, 60);
  const fallbackKey = `${issueId || issueKey}:${changedFields.map((c) => `${c.field}:${c.newValue || ''}`).join('|')}`;
  const eventId = changelogId
    ? `${eventType}:${issueKey || issueId}:${changelogId}`
    : `${eventType}:${fallbackKey}:${timestampIso}`;

  const primaryCategory = choosePrimaryCategory(changedFields);
  const hasMeaningfulChange =
    isCreated || changedFields.some((c) => c.significance === 'high' || c.significance === 'medium');

  return {
    valid: true,
    eventId,
    eventType,
    cloudId,
    selfGenerated,
    actorAccountId,
    timestampIso,
    isIssueLinkEvent: false,
    isIssueCreatedEvent: isCreated,
    issueId,
    issueKey,
    issueSummary,
    projectId,
    projectKey,
    changedFields,
    primaryCategory,
    hasMeaningfulChange,
  };
}

export function compareImpactAnalyses(
  previousAnalysis: ImpactAnalysis | undefined,
  newAnalysis: ImpactAnalysis
): ImpactComparisonDelta {
  const newNonRootNodes = newAnalysis.nodes.filter(
    (n) => n.id !== `issue:${newAnalysis.rootIssue.key}`
  );

  if (!previousAnalysis || previousAnalysis.rootIssue.key !== newAnalysis.rootIssue.key) {
    return {
      comparable: false,
      isFirstAssessment: true,
      newRiskScore: newAnalysis.risk.overallScore,
      newRiskLevel: newAnalysis.risk.riskLevel,
      newConfidenceScore: newAnalysis.risk.confidenceScore,
      newlyDetectedDependencies: newNonRootNodes
        .filter((n) => n.entityType === 'issue' || n.entityType === 'component' || n.entityType === 'service')
        .map((n) => n.key),
      removedDependencies: [],
      changedRelationships: [],
      newlyAffectedTeams: newAnalysis.teams.map((t) => t.name),
      changedRiskContributions: newAnalysis.risk.factors.map((f) => ({
        factorId: f.id,
        factorName: f.name,
        newWeighted: f.weightedContribution,
      })),
      evidenceAvailabilityChanges: [
        'First saved impact assessment for this issue; no prior baseline exists to calculate a risk delta.',
      ],
    };
  }

  const prevNonRootNodes = previousAnalysis.nodes.filter(
    (n) => n.id !== `issue:${previousAnalysis.rootIssue.key}`
  );
  const prevById = new Map(prevNonRootNodes.map((n) => [n.id, n]));
  const newById = new Map(newNonRootNodes.map((n) => [n.id, n]));

  const newlyDetectedDependencies: string[] = [];
  const changedRelationships: string[] = [];
  for (const node of newNonRootNodes) {
    const prev = prevById.get(node.id);
    if (!prev) {
      if (node.entityType === 'issue' || node.entityType === 'component' || node.entityType === 'service' || node.entityType === 'confluence_page') {
        newlyDetectedDependencies.push(node.key);
      }
      continue;
    }
    if (
      prev.tier !== node.tier ||
      prev.verified !== node.verified ||
      prev.relationshipToRoot !== node.relationshipToRoot
    ) {
      changedRelationships.push(
        `${node.key}: ${prev.relationshipToRoot} (${prev.verified ? 'verified' : 'inferred'}) → ${node.relationshipToRoot} (${node.verified ? 'verified' : 'inferred'})`
      );
    }
  }

  const removedDependencies: string[] = [];
  for (const prev of prevNonRootNodes) {
    if (
      !newById.has(prev.id) &&
      (prev.entityType === 'issue' || prev.entityType === 'component' || prev.entityType === 'service')
    ) {
      removedDependencies.push(prev.key);
    }
  }

  const prevTeamNames = new Set(previousAnalysis.teams.map((t) => t.name));
  const newlyAffectedTeams = newAnalysis.teams
    .map((t) => t.name)
    .filter((name) => !prevTeamNames.has(name));

  const changedRiskContributions = newAnalysis.risk.factors.map((nf) => {
    const pf = previousAnalysis.risk.factors.find((f) => f.id === nf.id);
    const prevWeighted = pf?.weightedContribution ?? 0;
    return {
      factorId: nf.id,
      factorName: nf.name,
      previousWeighted: prevWeighted,
      newWeighted: nf.weightedContribution,
      delta: Number((nf.weightedContribution - prevWeighted).toFixed(1)),
    };
  });

  const evidenceAvailabilityChanges: string[] = [];
  for (const newInt of newAnalysis.integrations) {
    const oldInt = previousAnalysis.integrations.find((i) => i.id === newInt.id);
    if (oldInt && oldInt.status !== newInt.status) {
      evidenceAvailabilityChanges.push(
        `${newInt.name} changed from "${oldInt.status}" to "${newInt.status}".`
      );
    }
  }

  const riskDelta = newAnalysis.risk.overallScore - previousAnalysis.risk.overallScore;
  const confidenceDelta =
    newAnalysis.risk.confidenceScore - previousAnalysis.risk.confidenceScore;

  return {
    comparable: true,
    isFirstAssessment: false,
    previousAnalysisId: previousAnalysis.analysisId,
    previousRiskScore: previousAnalysis.risk.overallScore,
    previousRiskLevel: previousAnalysis.risk.riskLevel,
    newRiskScore: newAnalysis.risk.overallScore,
    newRiskLevel: newAnalysis.risk.riskLevel,
    riskDelta,
    previousConfidenceScore: previousAnalysis.risk.confidenceScore,
    newConfidenceScore: newAnalysis.risk.confidenceScore,
    confidenceDelta,
    newlyDetectedDependencies,
    removedDependencies,
    changedRelationships,
    newlyAffectedTeams,
    changedRiskContributions,
    evidenceAvailabilityChanges,
  };
}

export function deriveImpactStatus(
  comparison: ImpactComparisonDelta,
  parsed: ParsedJiraEvent
): ChangeImpactStatus {
  if (comparison.isFirstAssessment) return 'first_assessment';
  if ((comparison.riskDelta ?? 0) > 0) return 'risk_increased';
  if (comparison.newlyDetectedDependencies.length > 0 || parsed.eventType === 'avi:jira:created:issuelink') {
    return 'new_dependency';
  }
  if ((comparison.riskDelta ?? 0) < 0) return 'risk_decreased';
  if (
    comparison.removedDependencies.length > 0 ||
    comparison.changedRelationships.length > 0 ||
    parsed.hasMeaningfulChange
  ) {
    return 'reassessed';
  }
  return 'unchanged';
}

export function extractEvidenceSummaries(analysis: ImpactAnalysis): ChangeWatchEvidenceItem[] {
  return analysis.evidence.slice(0, 6).map((e) => ({
    title: e.title,
    summary: e.summary,
    verified: e.verified,
    sourceSystem: e.sourceSystem,
    url: e.url,
  }));
}

export function buildChangeWatchNotifications(params: {
  changeRecord: ChangeWatchRecord;
  matchedWatches: WatchSubscription[];
}): ChangeWatchNotification[] {
  const { changeRecord, matchedWatches } = params;
  const uniqueOwners = Array.from(new Set(matchedWatches.map((w) => w.ownerAccountId)));
  const comp = changeRecord.comparison;
  const primaryField = changeRecord.changedFields[0];

  let title = `${changeRecord.issueKey} changed. A watched dependency requires review.`;
  if (changeRecord.eventType === 'avi:jira:deleted:issuelink') {
    title = `An issue link was removed from watched issue ${changeRecord.issueKey}.`;
  } else if (comp && comp.newlyDetectedDependencies.length > 0) {
    title = `New dependency detected for ${changeRecord.issueKey} (${comp.newlyDetectedDependencies[0]}).`;
  } else if (comp && (comp.riskDelta ?? 0) > 0 && primaryField?.category === 'priority') {
    title = `Risk increased on ${changeRecord.issueKey} after a priority change.`;
  } else if (comp && (comp.riskDelta ?? 0) > 0) {
    title = `Risk increased on ${changeRecord.issueKey} (+${comp.riskDelta} pts to ${comp.newRiskScore}/100).`;
  } else if (changeRecord.eventType === 'avi:jira:created:issue') {
    title = `New issue ${changeRecord.issueKey} created in watched project ${changeRecord.projectKey}.`;
  }

  const fieldSummary = changeRecord.changedFields
    .map((f) => {
      if (f.previousValue && f.newValue) {
        return `${f.field}: "${f.previousValue}" → "${f.newValue}"`;
      }
      if (f.newValue) return `${f.field}: "${f.newValue}"`;
      if (f.previousValue) return `${f.field} removed ("${f.previousValue}")`;
      return f.field;
    })
    .join('; ');

  const whyParts: string[] = [];
  if (comp?.isFirstAssessment) {
    whyParts.push(
      `First baseline assessment scored ${comp.newRiskScore}/100 (${comp.newRiskLevel}).`
    );
  } else if (comp && typeof comp.riskDelta === 'number') {
    const sign = comp.riskDelta > 0 ? `+${comp.riskDelta}` : `${comp.riskDelta}`;
    whyParts.push(
      `Risk score ${comp.previousRiskScore} → ${comp.newRiskScore}/100 (${sign} pts, ${comp.newRiskLevel}).`
    );
  }
  if (comp && comp.newlyDetectedDependencies.length > 0) {
    whyParts.push(`Newly detected dependencies: ${comp.newlyDetectedDependencies.join(', ')}.`);
  }
  if (comp && comp.removedDependencies.length > 0) {
    whyParts.push(`Removed dependencies: ${comp.removedDependencies.join(', ')}.`);
  }
  if (comp && comp.newlyAffectedTeams.length > 0) {
    whyParts.push(`Newly affected teams: ${comp.newlyAffectedTeams.join(', ')}.`);
  }

function hashAccountIdToken(accountId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < accountId.length; i += 1) {
    hash ^= accountId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

  return uniqueOwners.map((ownerAccountId) => ({
    notificationId: `cwn-${changeRecord.changeId}-${hashAccountIdToken(ownerAccountId)}`,
    changeId: changeRecord.changeId,
    cloudId: changeRecord.cloudId,
    recipientAccountId: ownerAccountId,
    issueKey: changeRecord.issueKey,
    projectKey: changeRecord.projectKey,
    title,
    whyItMatters:
      whyParts.join(' ') ||
      `Matched active watch subscription on ${changeRecord.issueKey} (${changeRecord.projectKey}).`,
    detectedChangeSummary: fieldSummary || changeRecord.eventType,
    supportingEvidence: changeRecord.evidenceSummaries,
    riskDelta: comp?.riskDelta,
    newRiskScore: comp?.newRiskScore,
    newRiskLevel: comp?.newRiskLevel,
    isFirstAssessment: comp?.isFirstAssessment,
    issueUrl: changeRecord.issueUrl,
    status: 'unread',
    createdAt: changeRecord.processedAt || changeRecord.detectedAt,
    mode: changeRecord.mode,
  }));
}
