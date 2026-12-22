export type EntityType =
  | 'issue'
  | 'project'
  | 'user'
  | 'team'
  | 'confluence_page'
  | 'pull_request'
  | 'component'
  | 'service'
  | 'goal';

export type RelationshipType =
  | 'BLOCKS'
  | 'IS_BLOCKED_BY'
  | 'RELATES_TO'
  | 'PARENT_OF'
  | 'CHILD_OF'
  | 'ASSIGNED_TO'
  | 'OWNED_BY'
  | 'BELONGS_TO'
  | 'DOCUMENTS'
  | 'DEPENDS_ON'
  | 'CONNECTED_TO';

export type ConnectionTier = 'direct' | 'indirect' | 'inferred';

export type SourceSystem = 'jira' | 'confluence' | 'teamwork_graph' | 'heuristic';

export type RiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export type ConfidenceLevel = 'Low' | 'Medium' | 'High';

export type IntegrationHealthState =
  | 'connected'
  | 'partial'
  | 'awaiting_authorization'
  | 'unavailable'
  | 'manifest_configured'
  | 'not_connected';

export interface IntegrationStatus {
  id: 'jira' | 'confluence' | 'teamwork_graph' | 'rovo_agent' | 'rovo_mcp';
  name: string;
  status: IntegrationHealthState;
  detail: string;
  lastCheckedAt: string;
  scopesRequired: string[];
}

export interface Evidence {
  id: string;
  sourceSystem: SourceSystem;
  sourceType: string;
  sourceKey: string;
  title: string;
  summary: string;
  url?: string;
  verified: boolean;
  timestamp?: string;
  isHypothetical?: boolean;
}

export interface ImpactNode {
  id: string;
  key: string;
  label: string;
  entityType: EntityType;
  tier: ConnectionTier;
  sourceSystem: SourceSystem;
  verified: boolean;
  riskLevel: RiskLevel;
  riskScore: number;
  status?: string;
  priority?: string;
  ownerName?: string;
  ownerId?: string;
  teamName?: string;
  projectKey?: string;
  url?: string;
  impactExplanation: string;
  relationshipToRoot: string;
  evidenceIds: string[];
  updatedAt?: string;
  simulationStatus?: 'unchanged' | 'elevated' | 'newly_exposed' | 'hypothetical';
}

export interface ImpactEdge {
  id: string;
  source: string;
  target: string;
  relationship: RelationshipType;
  label: string;
  tier: ConnectionTier;
  sourceSystem: SourceSystem;
  verified: boolean;
  evidenceId?: string;
  isHypothetical?: boolean;
}

export interface RiskFactor {
  id: string;
  name: string;
  weight: number; // 0..100 (weights sum to 100)
  rawScore: number; // 0..100
  weightedContribution: number;
  explanation: string;
  affectedEntityIds: string[];
  evidenceIds: string[];
  dataAvailable: boolean;
  mitigationHint: string;
}

export interface RiskAssessment {
  overallScore: number; // 0..100
  riskLevel: RiskLevel;
  confidenceScore: number; // 0..100
  confidenceLevel: ConfidenceLevel;
  confidenceReason: string;
  summary: string;
  factors: RiskFactor[];
  missingEvidenceNotes: string[];
  classificationNotice: string;
}

export interface RecommendedAction {
  id: string;
  title: string;
  explanation: string;
  reason: string;
  category:
    | 'security_review'
    | 'team_notification'
    | 'documentation_update'
    | 'dependency_review'
    | 'qa_testing'
    | 'release_review'
    | 'escalation';
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  targetOwnerOrTeam?: string;
  relatedKey?: string;
  relatedUrl?: string;
  suggestedNextStep: string;
  evidenceIds: string[];
  canCreateJiraTask: boolean;
  suggestedTask?: {
    projectKey: string;
    issueType: string;
    summary: string;
    description: string;
    labels: string[];
  };
  executedIssueKey?: string;
  executedIssueUrl?: string;
}

export interface OrganizationTeam {
  id: string;
  name: string;
  sourceSystem: SourceSystem;
  verified: boolean;
  leadName?: string;
  leadAccountId?: string;
  impactedNodeCount: number;
  directImpactCount: number;
  inferredImpactCount: number;
  highestRisk: RiskLevel;
  reason: string;
}

export interface ImpactAnalysis {
  analysisId: string;
  analyzedAt: string;
  mode: 'live' | 'demo';
  rootIssue: {
    id: string;
    key: string;
    summary: string;
    description: string;
    issueType: string;
    status: string;
    priority: string;
    projectKey: string;
    projectName: string;
    assigneeName?: string;
    assigneeAccountId?: string;
    reporterName?: string;
    reporterAccountId?: string;
    components: string[];
    fixVersions: string[];
    labels: string[];
    dueDate?: string;
    updatedAt: string;
    createdAt: string;
    url?: string;
  };
  nodes: ImpactNode[];
  edges: ImpactEdge[];
  teams: OrganizationTeam[];
  risk: RiskAssessment;
  recommendations: RecommendedAction[];
  evidence: Evidence[];
  integrations: IntegrationStatus[];
  fourQuestions: {
    whatAffected: string;
    whyAffected: string;
    whoNeedsToKnow: string;
    whatNext: string;
  };
  stats: {
    directCount: number;
    indirectCount: number;
    inferredCount: number;
    verifiedCount: number;
    affectedTeamsCount: number;
    documentationCount: number;
    pullRequestCount: number;
    goalCount: number;
  };
}

export interface RiskWeights {
  directDependencyImpact: number;
  crossTeamImpact: number;
  priorityAndSeverity: number;
  releaseAndDeadlineProximity: number;
  documentationAndReviewGaps: number;
  dependencyStaleness: number;
}

export interface SettingsConfig {
  weights: RiskWeights;
  includeInferredSignals: boolean;
  staleDependencyDays: number;
  confluenceSearchLimit: number;
  maxGraphDepth: number;
}

export interface AnalysisHistoryItem {
  analysisId: string;
  issueKey: string;
  issueSummary: string;
  projectKey: string;
  analyzedAt: string;
  overallScore: number;
  riskLevel: RiskLevel;
  confidenceLevel: ConfidenceLevel;
  connectedEntities: number;
  affectedTeams: number;
  recommendationCount: number;
  mode: 'live' | 'demo';
}

export interface ActivityEvent {
  id: string;
  type: 'analysis_run' | 'task_created' | 'risk_detected' | 'recommendation_generated';
  title: string;
  detail: string;
  issueKey: string;
  createdIssueKey?: string;
  createdIssueUrl?: string;
  timestamp: string;
  actor?: string;
  mode: 'live' | 'demo';
}

export interface IssueSummaryItem {
  id: string;
  key: string;
  summary: string;
  projectKey: string;
  projectName: string;
  issueType: string;
  status: string;
  priority: string;
  assigneeName?: string;
  updatedAt: string;
  url?: string;
}

export interface CreateTaskInput {
  projectKey: string;
  summary: string;
  description: string;
  issueType?: string;
  parentIssueKey?: string;
  labels?: string[];
  recommendationId?: string;
  analysisId?: string;
  confirmed: boolean;
}

export interface CreateTaskResult {
  success: boolean;
  issueKey?: string;
  issueId?: string;
  issueUrl?: string;
  linkCreated?: boolean;
  message: string;
}

export interface JiraIssueLinkRaw {
  id: string;
  type: {
    name: string;
    inward: string;
    outward: string;
  };
  inwardIssue?: JiraIssueRaw;
  outwardIssue?: JiraIssueRaw;
}

export interface JiraIssueRaw {
  id: string;
  key: string;
  self?: string;
  fields: {
    summary: string;
    description?: unknown;
    issuetype?: { name: string };
    status?: { name: string; statusCategory?: { key?: string; name?: string } };
    priority?: { name: string };
    resolution?: { name: string } | null;
    project?: { id?: string; key: string; name?: string };
    assignee?: { accountId: string; displayName: string } | null;
    reporter?: { accountId: string; displayName: string } | null;
    components?: Array<{ id?: string; name: string; lead?: { displayName?: string; accountId?: string } }>;
    fixVersions?: Array<{ id?: string; name: string; description?: string; releaseDate?: string; released?: boolean; archived?: boolean }>;
    labels?: string[];
    duedate?: string | null;
    updated?: string;
    created?: string;
    parent?: { id: string; key: string; fields?: { summary?: string; status?: { name: string }; issuetype?: { name: string } } };
    subtasks?: Array<{ id: string; key: string; fields?: { summary?: string; status?: { name: string }; issuetype?: { name: string } } }>;
    issuelinks?: JiraIssueLinkRaw[];
  };
}

export interface ConfluencePageMatch {
  id: string;
  title: string;
  spaceKey?: string;
  spaceName?: string;
  url?: string;
  excerpt?: string;
  lastModified?: string;
  ownerName?: string;
}

export interface TeamworkGraphContext {
  status: IntegrationStatus;
  teams: Array<{
    id: string;
    name: string;
    membersCount?: number;
    memberNames?: string[];
    linkedSpaceKeys?: string[];
  }>;
  goals: Array<{
    id: string;
    title: string;
    status?: string;
    ownerName?: string;
    url?: string;
  }>;
  projects: Array<{
    id: string;
    title: string;
    status?: string;
    url?: string;
  }>;
  pullRequests: Array<{
    id: string;
    title: string;
    status?: string;
    repository?: string;
    url?: string;
    authorName?: string;
  }>;
}

export type WhatIfStartingPointType = 'issue' | 'project' | 'component' | 'dependency';

export type WhatIfChangeType =
  | 'authentication_change'
  | 'api_modification'
  | 'database_schema_change'
  | 'service_replacement'
  | 'dependency_upgrade'
  | 'configuration_change';

export type WhatIfChangeScope = 'isolated' | 'cross_component' | 'cross_project' | 'org_wide';

export interface WhatIfScenarioInput {
  scenarioId?: string;
  name: string;
  startingPointType: WhatIfStartingPointType;
  issueKey: string;
  projectKey?: string;
  componentName?: string;
  dependencyKey?: string;
  changeDescription: string;
  affectedComponent: string;
  changeType: WhatIfChangeType;
  changeScope: WhatIfChangeScope;
  estimatedSeverity: RiskLevel;
  proposedRelease: string;
}

export interface WhatIfFactorDelta {
  factorId: string;
  factorName: string;
  weight: number;
  baselineRawScore: number;
  simulatedRawScore: number;
  rawDelta: number;
  baselineWeighted: number;
  simulatedWeighted: number;
  weightedDelta: number;
  changed: boolean;
  reason: string;
}

export interface WhatIfEntityImpact {
  nodeId: string;
  key: string;
  label: string;
  entityType: EntityType;
  classification: 'verified' | 'inferred' | 'hypothetical';
  baselineRiskScore: number | null;
  simulatedRiskScore: number;
  riskLevel: RiskLevel;
  status: 'newly_affected' | 'elevated_risk' | 'requires_review' | 'unchanged' | 'hypothetical';
  reason: string;
}

export interface WhatIfComparison {
  baselineScore: number;
  baselineRiskLevel: RiskLevel;
  baselineConfidenceScore: number;
  baselineConfidenceLevel: ConfidenceLevel;
  simulatedScore: number;
  simulatedRiskLevel: RiskLevel;
  simulatedConfidenceScore: number;
  simulatedConfidenceLevel: ConfidenceLevel;
  riskDelta: number;
  confidenceDelta: number;
  factorDeltas: WhatIfFactorDelta[];
  newlyAffectedEntities: WhatIfEntityImpact[];
  dependenciesRequiringReview: WhatIfEntityImpact[];
  missingInformation: string[];
  assumptions: string[];
}

export interface WhatIfSimulationResult {
  simulationId: string;
  simulatedAt: string;
  mode: 'live' | 'demo';
  isSimulation: true;
  notice: string;
  scenario: WhatIfScenarioInput;
  baselineAnalysis: ImpactAnalysis;
  simulatedAnalysis: ImpactAnalysis;
  comparison: WhatIfComparison;
}

export interface SavedWhatIfScenario {
  scenarioId: string;
  name: string;
  savedAt: string;
  mode: 'live' | 'demo';
  scenario: WhatIfScenarioInput;
  summary: {
    issueKey: string;
    baselineScore: number;
    simulatedScore: number;
    riskDelta: number;
    simulatedRiskLevel: RiskLevel;
    confidenceLevel: ConfidenceLevel;
    affectedTeamsCount: number;
    newlyAffectedCount: number;
  };
}

export type WatchType = 'issue' | 'project';

export interface WatchSubscription {
  watchId: string;
  cloudId: string;
  watchType: WatchType;
  issueId?: string;
  projectId?: string;
  targetKey: string;
  issueKey?: string;
  projectKey?: string;
  targetLabel?: string;
  ownerAccountId: string;
  createdAt: string;
  enabled: boolean;
  lastProcessedEventAt?: string;
  lastAnalysisAt?: string;
  targetUrl?: string;
  mode: 'live' | 'demo';
}

export type ChangeCategory =
  | 'structural'
  | 'dependency'
  | 'ownership'
  | 'priority'
  | 'workflow'
  | 'documentation'
  | 'general';

export interface DetectedFieldChange {
  field: string;
  fieldId?: string;
  category: ChangeCategory;
  previousValue?: string;
  newValue?: string;
  significance: 'low' | 'medium' | 'high';
}

export interface ImpactComparisonDelta {
  comparable: boolean;
  isFirstAssessment: boolean;
  previousAnalysisId?: string;
  previousRiskScore?: number;
  previousRiskLevel?: RiskLevel;
  newRiskScore: number;
  newRiskLevel: RiskLevel;
  riskDelta?: number;
  previousConfidenceScore?: number;
  newConfidenceScore: number;
  confidenceDelta?: number;
  newlyDetectedDependencies: string[];
  removedDependencies: string[];
  changedRelationships: string[];
  newlyAffectedTeams: string[];
  changedRiskContributions: Array<{
    factorId: string;
    factorName: string;
    previousWeighted?: number;
    newWeighted: number;
    delta?: number;
  }>;
  evidenceAvailabilityChanges: string[];
}

export type ChangeImpactStatus =
  | 'queued'
  | 'processing'
  | 'reassessed'
  | 'risk_increased'
  | 'risk_decreased'
  | 'new_dependency'
  | 'first_assessment'
  | 'unchanged'
  | 'failed';

export interface ChangeWatchEvidenceItem {
  title: string;
  summary: string;
  verified: boolean;
  sourceSystem: SourceSystem;
  url?: string;
}

export interface ChangeWatchRecord {
  changeId: string;
  eventId: string;
  cloudId: string;
  eventType: string;
  issueId?: string;
  issueKey: string;
  issueSummary: string;
  projectId?: string;
  projectKey: string;
  issueUrl?: string;
  actorAccountId?: string;
  matchedWatchIds: string[];
  watcherAccountIds: string[];
  detectedAt: string;
  processedAt?: string;
  primaryCategory: ChangeCategory;
  changedFields: DetectedFieldChange[];
  impactStatus: ChangeImpactStatus;
  comparison?: ImpactComparisonDelta;
  evidenceIds: string[];
  evidenceSummaries: ChangeWatchEvidenceItem[];
  errorMessage?: string;
  mode: 'live' | 'demo';
}

export interface ChangeWatchNotification {
  notificationId: string;
  changeId: string;
  cloudId: string;
  recipientAccountId: string;
  issueKey: string;
  projectKey: string;
  title: string;
  whyItMatters: string;
  detectedChangeSummary: string;
  supportingEvidence: ChangeWatchEvidenceItem[];
  riskDelta?: number;
  newRiskScore?: number;
  newRiskLevel?: RiskLevel;
  isFirstAssessment?: boolean;
  issueUrl?: string;
  status: 'unread' | 'reviewed' | 'dismissed';
  createdAt: string;
  reviewedAt?: string;
  mode: 'live' | 'demo';
}

export type MonitoringActivityStage =
  | 'event_received'
  | 'processing_started'
  | 'reassessment_completed'
  | 'risk_increased'
  | 'new_dependency_found'
  | 'notification_created'
  | 'processing_failed'
  | 'event_skipped';

export interface MonitoringActivityEvent {
  id: string;
  cloudId: string;
  eventId?: string;
  changeId?: string;
  stage: MonitoringActivityStage;
  issueKey?: string;
  projectKey?: string;
  title: string;
  detail: string;
  timestamp: string;
  watcherAccountIds: string[];
  mode: 'live' | 'demo';
}

export interface ChangeWatchDashboardData {
  watches: WatchSubscription[];
  changes: ChangeWatchRecord[];
  notifications: ChangeWatchNotification[];
  monitoringActivity: MonitoringActivityEvent[];
  metrics: {
    watchedIssues: number;
    watchedProjects: number;
    pendingReviews: number;
    recentImpactChanges: number;
  };
}

export type PassportWorkflowStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'VERIFIED';

export type PassportSourceOrigin =
  | 'impact_analysis'
  | 'jira_issue'
  | 'change_watch'
  | 'what_if_simulation';

export interface PassportReviewer {
  accountId: string;
  displayName: string;
  role?: string;
  verifiedIdentity: boolean;
  identityNote?: string;
  assignedAt: string;
  assignedByAccountId?: string;
}

export interface PassportReviewDecision {
  decisionId: string;
  reviewerAccountId: string;
  reviewerDisplayName: string;
  verifiedIdentity: boolean;
  decision: 'approved' | 'changes_requested' | 'commented';
  comment: string;
  evidenceRefs: string[];
  outstandingConcerns: string[];
  analysisVersion: number;
  decidedAt: string;
  decisionNotice: string;
}

export type PassportAuditAction =
  | 'created'
  | 'draft_updated'
  | 'status_changed'
  | 'reviewer_assigned'
  | 'decision_recorded'
  | 'reopened'
  | 'reassessment_flagged'
  | 'reassessed'
  | 'what_if_attached'
  | 'task_created'
  | 'confluence_published'
  | 'confluence_publish_failed';

export interface PassportAuditEntry {
  eventId: string;
  passportId: string;
  action: PassportAuditAction;
  previousState?: PassportWorkflowStatus;
  newState: PassportWorkflowStatus;
  actorAccountId: string;
  actorDisplayName?: string;
  timestamp: string;
  comment: string;
  analysisVersion: number;
}

export interface PassportSnapshot {
  version: number;
  capturedAt: string;
  capturedByAccountId: string;
  reason: string;
  analysis: ImpactAnalysis;
  workflowStatusAtCapture: PassportWorkflowStatus;
}

export interface PassportConfluencePublication {
  status: 'not_published' | 'published' | 'failed' | 'scope_missing';
  spaceId?: string;
  spaceKey?: string;
  spaceName?: string;
  pageId?: string;
  pageTitle?: string;
  pageUrl?: string;
  publishedAt?: string;
  publishedByAccountId?: string;
  errorMessage?: string;
  requiredManifestScopes?: string[];
  remediationNote?: string;
}

export interface PassportAttachedWhatIf {
  scenarioId: string;
  scenarioName: string;
  attachedAt: string;
  attachedByAccountId: string;
  isHypothetical: true;
  notice: string;
  simulationResult: WhatIfSimulationResult;
}

export interface ChangeReviewPassport {
  passportId: string;
  cloudId: string;
  title: string;
  sourceOrigin: PassportSourceOrigin;
  sourceChangeWatchId?: string;
  issueId?: string;
  issueKey: string;
  issueUrl?: string;
  projectKey: string;
  projectName: string;
  changeOwnerAccountId?: string;
  changeOwnerName?: string;
  changeDescription: string;
  authorAccountId: string;
  authorDisplayName?: string;
  authorVerifiedIdentity: boolean;
  createdAt: string;
  updatedAt: string;
  workflowStatus: PassportWorkflowStatus;
  requiresReassessment: boolean;
  reassessmentReason?: string;
  lastApprovedVersion?: number;
  analysisVersion: number;
  analysis: ImpactAnalysis;
  snapshots: PassportSnapshot[];
  changeWatchEvents: ChangeWatchRecord[];
  attachedWhatIf?: PassportAttachedWhatIf;
  reviewers: PassportReviewer[];
  decisions: PassportReviewDecision[];
  auditHistory: PassportAuditEntry[];
  confluencePublication: PassportConfluencePublication;
  mode: 'live' | 'demo';
}

export interface PassportDashboardMetrics {
  totalPassports: number;
  draftReviews: number;
  inReviewCount: number;
  approvedReviews: number;
  verifiedReviews: number;
  changesRequestedCount: number;
  requiringReassessment: number;
}

export interface PassportDashboardData {
  passports: ChangeReviewPassport[];
  metrics: PassportDashboardMetrics;
}

export interface ConfluenceSpaceOption {
  id: string;
  key: string;
  name: string;
  type?: string;
}

export interface ConfluencePublishReadiness {
  scopeConfiguredInManifest: boolean;
  requiredScopes: string[];
  missingScopes: string[];
  manifestYamlSnippet: string;
  redeploymentNotice: string;
}

export interface ConfluencePublishPreview {
  title: string;
  xhtmlBody: string;
  plainSummary: string;
  readiness: ConfluencePublishReadiness;
}

export type ReadinessClassification =
  | 'READY'
  | 'AT_RISK'
  | 'NOT_READY'
  | 'INSUFFICIENT_DATA';

export interface ReadinessRuleConfig {
  blockOnCriticalPriorityUnresolved: boolean;
  blockOnActiveBlockingLinks: boolean;
  blockOnCriticalRiskScoreThreshold: number;
  blockOnChangeWatchRiskEscalation: boolean;
  blockOnChangesRequestedPassport: boolean;
  blockOnReassessmentRequiredPassport: boolean;
  requireApprovedPassportForHighRisk: boolean;
  requireConfluenceDocumentation: boolean;
  minimumEvidenceCoverageRatio: number;
}

export interface ReleaseProjectOption {
  id?: string;
  key: string;
  name: string;
  leadName?: string;
}

export interface ReleaseScopeVersion {
  id?: string;
  name: string;
  description?: string;
  releaseDate?: string;
  released?: boolean;
  archived?: boolean;
  projectKey: string;
  projectName?: string;
}

export interface ReleaseBlockingLinkInfo {
  typeName: string;
  direction: 'blocks' | 'blocked_by' | 'depends_on' | 'relates_to';
  targetKey: string;
  targetSummary?: string;
  targetStatus?: string;
  targetPriority?: string;
  targetProjectKey?: string;
  targetOwnerName?: string;
  targetResolved?: boolean;
  url?: string;
}

export interface ReleaseIssueDetail {
  id: string;
  key: string;
  summary: string;
  issueType: string;
  status: string;
  statusCategory?: string;
  priority: string;
  resolution?: string;
  resolved: boolean;
  assigneeAccountId?: string;
  assigneeName?: string;
  dueDate?: string;
  updatedAt: string;
  components: string[];
  fixVersions: string[];
  labels: string[];
  parentKey?: string;
  subtasks: Array<{
    key: string;
    summary?: string;
    status?: string;
    resolved: boolean;
  }>;
  blockingLinks: ReleaseBlockingLinkInfo[];
  url?: string;
}

export type ReleaseReadinessDimension =
  | 'issue_completion'
  | 'dependency_readiness'
  | 'risk_assessment'
  | 'change_watch'
  | 'change_review_passport'
  | 'documentation_readiness'
  | 'team_readiness';

export interface ReleaseReadinessCriteriaFinding {
  id: string;
  dimension: ReleaseReadinessDimension;
  severity: 'blocker' | 'concern' | 'info' | 'unavailable';
  ruleId: string;
  title: string;
  detail: string;
  sourceKeys: string[];
  sourceUrls: string[];
}

export interface ReleaseReadinessRuleEvaluation {
  ruleId: string;
  description: string;
  triggered: boolean;
  outcome: 'READY' | 'AT_RISK' | 'NOT_READY' | 'INSUFFICIENT_DATA' | 'PASS';
}

export interface ReleaseReadinessEvidenceCoverage {
  checkedSources: string[];
  unavailableSources: Array<{ source: string; reason: string }>;
  coverageRatio: number;
  coveragePercent: number;
  evidenceSourcesCount: number;
  verifiedEvidenceCount: number;
}

export interface ReleaseReadinessDimensionSummary {
  issueCompletion: {
    totalIssues: number;
    completedIssues: number;
    unresolvedIssues: number;
    openHighPriorityIssues: number;
    incompleteDevelopmentTasks: number;
    missingResolutionIssues: number;
    incompleteSubtasksCount: number;
  };
  dependencyReadiness: {
    totalLinkedDependencies: number;
    blockingIssuesCount: number;
    unresolvedDependenciesCount: number;
    crossProjectDependencies: Array<{ projectKey: string; issueKeys: string[] }>;
    externalTeamDependenciesCount: number;
    missingDependencyReviews: number;
  };
  riskAssessment: {
    analyzedIssuesCount: number;
    highestRiskScore: number | null;
    highestRiskLevel?: RiskLevel;
    averageRiskScore: number | null;
    highRiskItems: Array<{
      issueKey: string;
      score: number;
      riskLevel: RiskLevel;
      confidenceLevel: ConfidenceLevel;
    }>;
    criticalDependencyChains: string[];
    recentRiskIncreasesCount: number;
    missingEvidenceNotes: string[];
    unresolvedRemediationCount: number;
  };
  changeWatch: {
    monitoredIssuesCount: number;
    recentChangesCount: number;
    newlyDetectedDependenciesCount: number;
    riskEscalationsCount: number;
    pendingReassessmentsCount: number;
    unprocessedOrFailedCount: number;
    queuedEventsCount: number;
    failedEventsCount: number;
    items: Array<{
      changeId: string;
      issueKey: string;
      impactStatus: ChangeImpactStatus;
      riskDelta?: number;
      detectedAt: string;
      summary: string;
      reviewRequired: boolean;
    }>;
  };
  changeReviewPassports: {
    totalPassportsForScope: number;
    missingPassportIssueKeys: string[];
    draftCount: number;
    inReviewCount: number;
    changesRequestedCount: number;
    approvedCount: number;
    verifiedCount: number;
    requiringReassessmentCount: number;
    outstandingDecisionCount: number;
    passports: Array<{
      passportId: string;
      issueKey: string;
      title: string;
      workflowStatus: PassportWorkflowStatus;
      requiresReassessment: boolean;
      analysisVersion: number;
      reviewersCount: number;
      decisionsCount: number;
    }>;
  };
  documentationReadiness: {
    status: 'connected' | 'awaiting_authorization' | 'unavailable' | 'missing_docs';
    detail: string;
    checkedTerms: string[];
    documents: Array<
      ConfluencePageMatch & {
        docRole:
          | 'release_doc'
          | 'technical_doc'
          | 'runbook'
          | 'test_plan'
          | 'change_record'
          | 'general';
      }
    >;
  };
  teamReadiness: {
    affectedTeams: OrganizationTeam[];
    outstandingOwners: string[];
    unassignedIssueKeys: string[];
    incompleteCrossTeamActionsCount: number;
    inferredOwnershipCount: number;
  };
}

export interface ReleaseReadinessReport {
  reportId: string;
  mode: 'live' | 'demo';
  isDemoData: boolean;
  projectKey: string;
  projectName: string;
  releaseName: string;
  releaseVersion?: ReleaseScopeVersion;
  assessedAt: string;
  classification: ReadinessClassification;
  classificationReason: string;
  readinessSummary: string;
  disclaimer: string;
  overallRiskScore: number | null;
  overallRiskLevel?: RiskLevel;
  blockingConditions: ReleaseReadinessCriteriaFinding[];
  nonBlockingConcerns: ReleaseReadinessCriteriaFinding[];
  rulesEvaluated: ReleaseReadinessRuleEvaluation[];
  evidenceCoverage: ReleaseReadinessEvidenceCoverage;
  issues: ReleaseIssueDetail[];
  dimensions: ReleaseReadinessDimensionSummary;
  outstandingActions: Array<{
    id: string;
    title: string;
    owner: string;
    priority: 'Low' | 'Medium' | 'High' | 'Critical';
    reason: string;
    relatedKey?: string;
    relatedUrl?: string;
    canCreateJiraTask: boolean;
    suggestedTask?: RecommendedAction['suggestedTask'];
  }>;
  recommendedNextSteps: string[];
  sourceReferences: Array<{
    key: string;
    label: string;
    system: SourceSystem;
    verified: boolean;
    url?: string;
  }>;
  formattedReport: string;
}

// ============================================================
// User Privacy Compliance & Lifecycle Models
// ============================================================

export type PrivacyDataCategory =
  | 'profile_display_name'
  | 'account_identifier'
  | 'ownership_metadata'
  | 'activity_actor'
  | 'watch_subscription'
  | 'change_watch_record'
  | 'notification_recipient'
  | 'monitoring_watcher'
  | 'passport_stakeholder';

export type PrivacyAccountStatus = 'active' | 'updated' | 'closed';

export type PrivacyPendingAction = 'updated' | 'closed' | 'legacy_verify';

export interface PrivacyTenantAnalysisRef {
  tenant: string;
  issueKey: string;
}

export interface PrivacyRegistryLocations {
  globalAnalyses: string[];
  tenantAnalyses: PrivacyTenantAnalysisRef[];
  tenantsWithWatches: string[];
  tenantsWithChanges: string[];
  tenantsWithNotifications: string[];
  tenantsWithMonitoring: string[];
  tenantsWithPassports: string[];
  inActivityLog: boolean;
}

export interface PrivacyAccountRecord {
  accountId: string;
  earliestRetrievedAt: string | null;
  hasLegacyUnknownTimestamp: boolean;
  legacyEarliestRecordTimestamp?: string;
  lastReportedAt?: string;
  lastReportAttemptAt?: string;
  cyclePeriodDays: number;
  nextReportEligibleAt?: string;
  status: PrivacyAccountStatus;
  pendingAction?: PrivacyPendingAction;
  failedLocations: string[];
  lastError?: string;
  dataCategories: PrivacyDataCategory[];
  locations: PrivacyRegistryLocations;
  updatedAt: string;
}

export interface PrivacyReportCheckpoint {
  runId: string;
  startedAt: string;
  completedAt?: string;
  status: 'in_progress' | 'completed' | 'partial_failure';
  cyclePeriodDays: number;
  totalEligibleAccounts: number;
  reportedAccountsCount: number;
  failedBatchCount: number;
  pendingAccountsQueue: string[];
  lastError?: string;
}

export interface PrivacyMigrationState {
  version: 1;
  startedAt: string;
  completedAt?: string;
  scannedKeysCount: number;
  migratedAccountsCount: number;
  legacyDisplayNamesScrubbedCount: number;
  status: 'completed' | 'partial';
}

export interface PrivacyReportRunSummary {
  runId: string;
  startedAt: string;
  completedAt: string;
  migratedLegacyAccounts: number;
  eligibleAccountsCount: number;
  reportedAccountsCount: number;
  batchesAttempted: number;
  batchesSucceeded: number;
  updatedAccountsHandled: string[];
  closedAccountsHandled: string[];
  pendingRetryAccounts: string[];
  errors: string[];
}

export interface UninstallCleanupSummary {
  cloudId?: string;
  startedAt: string;
  completedAt: string;
  deletedKeysCount: number;
  failedKeys: string[];
  timedOutEarly: boolean;
  completed: boolean;
}



