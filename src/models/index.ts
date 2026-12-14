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
  | 'manifest_configured';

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
    status?: { name: string };
    priority?: { name: string };
    project?: { id?: string; key: string; name?: string };
    assignee?: { accountId: string; displayName: string } | null;
    reporter?: { accountId: string; displayName: string } | null;
    components?: Array<{ id?: string; name: string; lead?: { displayName?: string; accountId?: string } }>;
    fixVersions?: Array<{ id?: string; name: string; releaseDate?: string; released?: boolean }>;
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

