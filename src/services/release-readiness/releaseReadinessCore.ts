import type {
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ConfluencePageMatch,
  ImpactAnalysis,
  IntegrationStatus,
  JiraIssueRaw,
  OrganizationTeam,
  ReadinessClassification,
  ReadinessRuleConfig,
  RecommendedAction,
  ReleaseBlockingLinkInfo,
  ReleaseIssueDetail,
  ReleaseReadinessCriteriaFinding,
  ReleaseReadinessDimensionSummary,
  ReleaseReadinessReport,
  ReleaseReadinessRuleEvaluation,
  ReleaseScopeVersion,
  RiskLevel,
  SourceSystem,
} from '../../models/index';

export const DEFAULT_READINESS_RULES: ReadinessRuleConfig = {
  blockOnCriticalPriorityUnresolved: true,
  blockOnActiveBlockingLinks: true,
  blockOnCriticalRiskScoreThreshold: 80,
  blockOnChangeWatchRiskEscalation: true,
  blockOnChangesRequestedPassport: true,
  blockOnReassessmentRequiredPassport: true,
  requireApprovedPassportForHighRisk: true,
  requireConfluenceDocumentation: false,
  minimumEvidenceCoverageRatio: 0.45,
};

export const RELEASE_READINESS_DISCLAIMER =
  'Readiness status reflects deterministic evaluation of retrieved Atlassian evidence against configured RippleMap criteria. Even READY does not guarantee a successful production deployment.';

export function mergeReadinessRuleConfig(
  overrides?: Partial<ReadinessRuleConfig>
): ReadinessRuleConfig {
  return {
    blockOnCriticalPriorityUnresolved:
      overrides?.blockOnCriticalPriorityUnresolved ??
      DEFAULT_READINESS_RULES.blockOnCriticalPriorityUnresolved,
    blockOnActiveBlockingLinks:
      overrides?.blockOnActiveBlockingLinks ?? DEFAULT_READINESS_RULES.blockOnActiveBlockingLinks,
    blockOnCriticalRiskScoreThreshold:
      typeof overrides?.blockOnCriticalRiskScoreThreshold === 'number' &&
      !Number.isNaN(overrides.blockOnCriticalRiskScoreThreshold)
        ? Math.max(40, Math.min(100, overrides.blockOnCriticalRiskScoreThreshold))
        : DEFAULT_READINESS_RULES.blockOnCriticalRiskScoreThreshold,
    blockOnChangeWatchRiskEscalation:
      overrides?.blockOnChangeWatchRiskEscalation ??
      DEFAULT_READINESS_RULES.blockOnChangeWatchRiskEscalation,
    blockOnChangesRequestedPassport:
      overrides?.blockOnChangesRequestedPassport ??
      DEFAULT_READINESS_RULES.blockOnChangesRequestedPassport,
    blockOnReassessmentRequiredPassport:
      overrides?.blockOnReassessmentRequiredPassport ??
      DEFAULT_READINESS_RULES.blockOnReassessmentRequiredPassport,
    requireApprovedPassportForHighRisk:
      overrides?.requireApprovedPassportForHighRisk ??
      DEFAULT_READINESS_RULES.requireApprovedPassportForHighRisk,
    requireConfluenceDocumentation:
      overrides?.requireConfluenceDocumentation ??
      DEFAULT_READINESS_RULES.requireConfluenceDocumentation,
    minimumEvidenceCoverageRatio:
      typeof overrides?.minimumEvidenceCoverageRatio === 'number' &&
      !Number.isNaN(overrides.minimumEvidenceCoverageRatio)
        ? Math.max(0.1, Math.min(1, overrides.minimumEvidenceCoverageRatio))
        : DEFAULT_READINESS_RULES.minimumEvidenceCoverageRatio,
  };
}

export function isIssueStatusResolved(
  status?: string,
  statusCategoryKey?: string,
  resolution?: string | null
): boolean {
  if (resolution && resolution.trim().length > 0) return true;
  if (statusCategoryKey && statusCategoryKey.toLowerCase() === 'done') return true;
  return /^(done|closed|resolved|complete|completed|released|shipped)$/i.test(
    (status || '').trim()
  );
}

export function isHighOrCriticalPriority(priority?: string): {
  isCritical: boolean;
  isHigh: boolean;
} {
  const p = (priority || '').trim().toLowerCase();
  const isCritical =
    p.includes('highest') || p.includes('blocker') || p.includes('critical') || p === 'p0';
  const isHigh = isCritical || p.includes('high') || p === 'p1';
  return { isCritical, isHigh };
}

function normalizeLinkDirection(
  typeName: string,
  label: string,
  isOutward: boolean
): ReleaseBlockingLinkInfo['direction'] {
  const combined = `${typeName} ${label}`.toLowerCase();
  if (combined.includes('is blocked by') || (!isOutward && combined.includes('block'))) {
    return 'blocked_by';
  }
  if (combined.includes('block')) {
    return 'blocks';
  }
  if (combined.includes('depend')) {
    return 'depends_on';
  }
  return 'relates_to';
}

export function normalizeJiraIssuesToReleaseDetails(
  rawIssues: JiraIssueRaw[],
  siteBaseUrl?: string
): ReleaseIssueDetail[] {
  const base = siteBaseUrl ? siteBaseUrl.replace(/\/$/, '') : undefined;

  return rawIssues.map((issue) => {
    const statusName = issue.fields.status?.name ?? 'Unknown';
    const statusCategory = issue.fields.status?.statusCategory?.key;
    const resolutionName = issue.fields.resolution?.name ?? undefined;
    const resolved = isIssueStatusResolved(statusName, statusCategory, resolutionName);

    const blockingLinks: ReleaseBlockingLinkInfo[] = [];
    for (const link of issue.fields.issuelinks ?? []) {
      const target = link.outwardIssue ?? link.inwardIssue;
      if (!target) continue;
      const isOutward = Boolean(link.outwardIssue);
      const rawLabel = isOutward ? link.type.outward : link.type.inward;
      const direction = normalizeLinkDirection(link.type.name, rawLabel, isOutward);
      const targetStatus = target.fields?.status?.name ?? 'Unknown';
      const targetResolution = target.fields?.resolution?.name ?? undefined;
      const targetResolved = isIssueStatusResolved(
        targetStatus,
        target.fields?.status?.statusCategory?.key,
        targetResolution
      );
      blockingLinks.push({
        typeName: link.type.name,
        direction,
        targetKey: target.key,
        targetSummary: target.fields?.summary,
        targetStatus,
        targetPriority: target.fields?.priority?.name,
        targetProjectKey: target.fields?.project?.key ?? target.key.split('-')[0],
        targetOwnerName: target.fields?.assignee?.displayName,
        targetResolved,
        url: base ? `${base}/browse/${target.key}` : undefined,
      });
    }

    const subtasks = (issue.fields.subtasks ?? []).map((sub) => ({
      key: sub.key,
      summary: sub.fields?.summary,
      status: sub.fields?.status?.name,
      resolved: isIssueStatusResolved(sub.fields?.status?.name),
    }));

    return {
      id: issue.id,
      key: issue.key,
      summary: issue.fields.summary,
      issueType: issue.fields.issuetype?.name ?? 'Task',
      status: statusName,
      statusCategory,
      priority: issue.fields.priority?.name ?? 'Medium',
      resolution: resolutionName,
      resolved,
      assigneeAccountId: issue.fields.assignee?.accountId,
      assigneeName: issue.fields.assignee?.displayName,
      dueDate: issue.fields.duedate ?? undefined,
      updatedAt: issue.fields.updated ?? new Date().toISOString(),
      components: (issue.fields.components ?? []).map((c) => c.name),
      fixVersions: (issue.fields.fixVersions ?? []).map((v) => v.name),
      labels: issue.fields.labels ?? [],
      parentKey: issue.fields.parent?.key,
      subtasks,
      blockingLinks,
      url: base ? `${base}/browse/${issue.key}` : undefined,
    };
  });
}

function classifyDocumentRole(
  page: ConfluencePageMatch
): ReleaseReadinessDimensionSummary['documentationReadiness']['documents'][number]['docRole'] {
  const hay = `${page.title} ${page.excerpt || ''}`.toLowerCase();
  if (/runbook|incident|rollback|playbook/.test(hay)) return 'runbook';
  if (/test plan|qa|regression|verification/.test(hay)) return 'test_plan';
  if (/release note|release plan|readiness|cutover|deployment/.test(hay)) return 'release_doc';
  if (/passport|change record|approval|sign-off/.test(hay)) return 'change_record';
  if (/spec|api|architecture|contract|design/.test(hay)) return 'technical_doc';
  return 'general';
}

export interface EvaluateReleaseReadinessInput {
  mode: 'live' | 'demo';
  projectKey: string;
  projectName: string;
  releaseName: string;
  releaseFound: boolean;
  releaseVersion?: ReleaseScopeVersion;
  jiraAvailable: boolean;
  jiraUnavailableReason?: string;
  issues: ReleaseIssueDetail[];
  analyses: ImpactAnalysis[];
  confluenceStatus: IntegrationStatus;
  confluencePages: ConfluencePageMatch[];
  confluenceCheckedTerms?: string[];
  teamworkGraphStatus: IntegrationStatus;
  changeWatchRecords: ChangeWatchRecord[];
  changeWatchNotifications: ChangeWatchNotification[];
  changeWatchAvailable?: boolean;
  changeWatchUnavailableReason?: string;
  passports: ChangeReviewPassport[];
  passportsAvailable?: boolean;
  passportsUnavailableReason?: string;
  nowIso?: string;
}

export function evaluateReleaseReadiness(
  input: EvaluateReleaseReadinessInput,
  configOverrides?: Partial<ReadinessRuleConfig>
): ReleaseReadinessReport {
  const config = mergeReadinessRuleConfig(configOverrides);
  const nowIso = input.nowIso || new Date().toISOString();
  const isDemoData = input.mode === 'demo';
  const blockingConditions: ReleaseReadinessCriteriaFinding[] = [];
  const nonBlockingConcerns: ReleaseReadinessCriteriaFinding[] = [];
  const rulesEvaluated: ReleaseReadinessRuleEvaluation[] = [];
  const sourceRefsMap = new Map<
    string,
    { key: string; label: string; system: SourceSystem; verified: boolean; url?: string }
  >();

  const addSourceRef = (ref: {
    key: string;
    label: string;
    system: SourceSystem;
    verified: boolean;
    url?: string;
  }) => {
    if (!sourceRefsMap.has(ref.key)) {
      sourceRefsMap.set(ref.key, ref);
    }
  };

  for (const issue of input.issues) {
    addSourceRef({
      key: issue.key,
      label: `${issue.key}: ${issue.summary}`,
      system: 'jira',
      verified: true,
      url: issue.url,
    });
  }

  // Evidence coverage tracking (never invent or conflate missing vs unavailable)
  const checkedSources: string[] = [];
  const unavailableSources: Array<{ source: string; reason: string }> = [];

  if (input.jiraAvailable) {
    checkedSources.push('Jira Cloud REST API (Release scope & issues)');
  } else {
    unavailableSources.push({
      source: 'Jira Cloud REST API',
      reason: input.jiraUnavailableReason || 'Jira release scope could not be retrieved.',
    });
  }

  if (input.analyses.length > 0 || (input.jiraAvailable && input.issues.length === 0)) {
    checkedSources.push('RippleMap Dependency & Deterministic Risk Engine');
  }

  if (input.confluenceStatus.status === 'connected') {
    checkedSources.push('Confluence Cloud Search');
  } else {
    unavailableSources.push({
      source: 'Confluence Cloud REST API',
      reason:
        input.confluenceStatus.status === 'awaiting_authorization'
          ? `Confluence access unauthorized or lacks consent (${input.confluenceStatus.detail}). Missing access is not treated as missing documentation.`
          : input.confluenceStatus.detail,
    });
  }

  if (
    input.teamworkGraphStatus.status === 'connected' ||
    input.teamworkGraphStatus.status === 'partial'
  ) {
    checkedSources.push('Atlassian Teamwork Graph');
  } else {
    unavailableSources.push({
      source: 'Atlassian Teamwork Graph',
      reason: input.teamworkGraphStatus.detail,
    });
  }

  if (input.changeWatchAvailable !== false) {
    checkedSources.push('Change Watch Monitoring Store');
  } else {
    unavailableSources.push({
      source: 'Change Watch Monitoring Store',
      reason: input.changeWatchUnavailableReason || 'Change Watch history unavailable.',
    });
  }

  if (input.passportsAvailable !== false) {
    checkedSources.push('Change Review Passports');
  } else {
    unavailableSources.push({
      source: 'Change Review Passports',
      reason: input.passportsUnavailableReason || 'Change Review Passports unavailable.',
    });
  }

  const totalDimensionsChecked = 6;
  const coverageRatio = Number((checkedSources.length / totalDimensionsChecked).toFixed(2));
  const coveragePercent = Math.round(coverageRatio * 100);

  // Dimension A: Issue Completion
  const completedIssues = input.issues.filter((i) => i.resolved).length;
  const unresolvedList = input.issues.filter((i) => !i.resolved);
  const openCriticalIssues = unresolvedList.filter(
    (i) => isHighOrCriticalPriority(i.priority).isCritical
  );
  const openHighPriorityIssues = unresolvedList.filter(
    (i) => isHighOrCriticalPriority(i.priority).isHigh
  );
  const incompleteDevelopmentTasks = unresolvedList.filter((i) =>
    /task|story|bug|sub-task|subtask|epic/i.test(i.issueType)
  );
  const missingResolutionIssues = input.issues.filter(
    (i) =>
      !i.resolution &&
      (i.statusCategory?.toLowerCase() === 'done' ||
        /^(done|closed|resolved|complete|completed)$/i.test(i.status))
  );
  const incompleteSubtasksCount = input.issues.reduce(
    (sum, i) => sum + i.subtasks.filter((s) => !s.resolved).length,
    0
  );

  // Dimension B: Dependency Readiness
  const releaseKeysSet = new Set(input.issues.map((i) => i.key));
  const unresolvedBlockingLinks: Array<{ source: ReleaseIssueDetail; link: ReleaseBlockingLinkInfo }> = [];
  const allLinkedDependencies = new Map<string, ReleaseBlockingLinkInfo>();
  const crossProjectMap = new Map<string, Set<string>>();

  for (const issue of input.issues) {
    for (const link of issue.blockingLinks) {
      allLinkedDependencies.set(`${issue.key}->${link.targetKey}:${link.direction}`, link);
      if (link.targetProjectKey && link.targetProjectKey !== input.projectKey) {
        if (!crossProjectMap.has(link.targetProjectKey)) {
          crossProjectMap.set(link.targetProjectKey, new Set());
        }
        crossProjectMap.get(link.targetProjectKey)!.add(link.targetKey);
      }
      const isBlockingRel =
        link.direction === 'blocks' ||
        link.direction === 'blocked_by' ||
        link.direction === 'depends_on';
      if (isBlockingRel && !link.targetResolved) {
        unresolvedBlockingLinks.push({ source: issue, link });
      }
    }
  }

  for (const analysis of input.analyses) {
    for (const edge of analysis.edges) {
      if (
        (edge.relationship === 'BLOCKS' ||
          edge.relationship === 'IS_BLOCKED_BY' ||
          edge.relationship === 'DEPENDS_ON') &&
        edge.verified
      ) {
        const targetNode = analysis.nodes.find((n) => n.id === edge.target);
        if (targetNode && targetNode.entityType === 'issue') {
          allLinkedDependencies.set(
            `${analysis.rootIssue.key}->${targetNode.key}:${edge.relationship}`,
            {
              typeName: edge.relationship,
              direction:
                edge.relationship === 'BLOCKS'
                  ? 'blocks'
                  : edge.relationship === 'IS_BLOCKED_BY'
                    ? 'blocked_by'
                    : 'depends_on',
              targetKey: targetNode.key,
              targetSummary: targetNode.label,
              targetStatus: targetNode.status,
              targetPriority: targetNode.priority,
              targetProjectKey: targetNode.projectKey,
              targetOwnerName: targetNode.ownerName,
              targetResolved: isIssueStatusResolved(targetNode.status),
              url: targetNode.url,
            }
          );
          if (targetNode.projectKey && targetNode.projectKey !== input.projectKey) {
            if (!crossProjectMap.has(targetNode.projectKey)) {
              crossProjectMap.set(targetNode.projectKey, new Set());
            }
            crossProjectMap.get(targetNode.projectKey)!.add(targetNode.key);
          }
          if (
            !isIssueStatusResolved(targetNode.status) &&
            !unresolvedBlockingLinks.some(
              (x) => x.source.key === analysis.rootIssue.key && x.link.targetKey === targetNode.key
            )
          ) {
            const sourceIssue =
              input.issues.find((i) => i.key === analysis.rootIssue.key) ||
              ({
                id: analysis.rootIssue.id,
                key: analysis.rootIssue.key,
                summary: analysis.rootIssue.summary,
                issueType: analysis.rootIssue.issueType,
                status: analysis.rootIssue.status,
                priority: analysis.rootIssue.priority,
                resolved: isIssueStatusResolved(analysis.rootIssue.status),
                updatedAt: analysis.rootIssue.updatedAt,
                components: analysis.rootIssue.components,
                fixVersions: analysis.rootIssue.fixVersions,
                labels: analysis.rootIssue.labels,
                subtasks: [],
                blockingLinks: [],
                url: analysis.rootIssue.url,
              } as ReleaseIssueDetail);
            unresolvedBlockingLinks.push({
              source: sourceIssue,
              link: {
                typeName: edge.relationship,
                direction:
                  edge.relationship === 'BLOCKS'
                    ? 'blocks'
                    : edge.relationship === 'IS_BLOCKED_BY'
                      ? 'blocked_by'
                      : 'depends_on',
                targetKey: targetNode.key,
                targetSummary: targetNode.label,
                targetStatus: targetNode.status,
                targetPriority: targetNode.priority,
                targetProjectKey: targetNode.projectKey,
                targetOwnerName: targetNode.ownerName,
                targetResolved: false,
                url: targetNode.url,
              },
            });
          }
        }
      }
    }
  }

  const crossProjectDependencies = Array.from(crossProjectMap.entries()).map(
    ([projectKey, keys]) => ({
      projectKey,
      issueKeys: Array.from(keys),
    })
  );

  // Dimension C: Risk Assessment (reusing deterministic ImpactAnalysis/RiskAssessment)
  const riskScores = input.analyses.map((a) => a.risk.overallScore);
  const highestRiskScore = riskScores.length > 0 ? Math.max(...riskScores) : null;
  const averageRiskScore =
    riskScores.length > 0
      ? Math.round(riskScores.reduce((sum, s) => sum + s, 0) / riskScores.length)
      : null;
  const highestAnalysis =
    input.analyses.length > 0
      ? [...input.analyses].sort((a, b) => b.risk.overallScore - a.risk.overallScore)[0]
      : undefined;
  const highestRiskLevel: RiskLevel | undefined = highestAnalysis?.risk.riskLevel;

  const highRiskItems = input.analyses
    .filter((a) => a.risk.riskLevel === 'High' || a.risk.riskLevel === 'Critical')
    .map((a) => ({
      issueKey: a.rootIssue.key,
      score: a.risk.overallScore,
      riskLevel: a.risk.riskLevel,
      confidenceLevel: a.risk.confidenceLevel,
    }));

  const criticalDependencyChains = Array.from(
    new Set(
      input.analyses.flatMap((a) =>
        a.edges
          .filter(
            (e) =>
              e.verified &&
              (e.relationship === 'BLOCKS' ||
                e.relationship === 'IS_BLOCKED_BY' ||
                e.relationship === 'DEPENDS_ON')
          )
          .map((e) => {
            const target = a.nodes.find((n) => n.id === e.target);
            const src = a.nodes.find((n) => n.id === e.source);
            return `${src?.key || a.rootIssue.key} ${e.label} ${target?.key || e.target}`;
          })
      )
    )
  );

  const missingEvidenceNotes = Array.from(
    new Set(input.analyses.flatMap((a) => a.risk.missingEvidenceNotes))
  );

  const allRecommendations = new Map<
    string,
    { rec: RecommendedAction; issueKey: string; issueUrl?: string }
  >();
  for (const analysis of input.analyses) {
    for (const rec of analysis.recommendations) {
      if (!allRecommendations.has(rec.id)) {
        allRecommendations.set(rec.id, {
          rec,
          issueKey: analysis.rootIssue.key,
          issueUrl: analysis.rootIssue.url,
        });
      }
    }
    for (const ev of analysis.evidence) {
      addSourceRef({
        key: ev.sourceKey,
        label: ev.title,
        system: ev.sourceSystem,
        verified: ev.verified,
        url: ev.url,
      });
    }
  }
  const unresolvedRecommendations = Array.from(allRecommendations.values()).filter(
    (item) => !item.rec.executedIssueKey
  );

  // Dimension D: Change Watch (CRITICAL: do not report queued/processing events as analyzed changes!)
  const scopedCwRecords = input.changeWatchRecords.filter(
    (r) =>
      releaseKeysSet.has(r.issueKey) ||
      (r.projectKey === input.projectKey && input.issues.some((i) => i.key === r.issueKey))
  );
  const queuedEvents = scopedCwRecords.filter(
    (r) => r.impactStatus === 'queued' || r.impactStatus === 'processing'
  );
  const failedEvents = scopedCwRecords.filter((r) => r.impactStatus === 'failed');
  const analyzedCwRecords = scopedCwRecords.filter(
    (r) =>
      r.impactStatus !== 'queued' &&
      r.impactStatus !== 'processing' &&
      r.impactStatus !== 'failed'
  );

  const riskEscalations = analyzedCwRecords.filter(
    (r) => r.impactStatus === 'risk_increased' || (r.comparison?.riskDelta ?? 0) > 0
  );
  const newlyDetectedDepsCount = analyzedCwRecords.reduce(
    (sum, r) => sum + (r.comparison?.newlyDetectedDependencies.length ?? 0),
    0
  );
  const unreadCwNotifications = input.changeWatchNotifications.filter(
    (n) => n.status === 'unread' && releaseKeysSet.has(n.issueKey)
  );

  // Dimension E: Change Review Passports
  const scopedPassports = input.passports.filter((p) => releaseKeysSet.has(p.issueKey));
  const passportIssueSet = new Set(scopedPassports.map((p) => p.issueKey));
  const missingPassportIssueKeys = input.issues
    .filter((i) => !i.resolved && isHighOrCriticalPriority(i.priority).isHigh && !passportIssueSet.has(i.key))
    .map((i) => i.key);

  const draftPassports = scopedPassports.filter((p) => p.workflowStatus === 'DRAFT');
  const inReviewPassports = scopedPassports.filter((p) => p.workflowStatus === 'IN_REVIEW');
  const changesRequestedPassports = scopedPassports.filter(
    (p) => p.workflowStatus === 'CHANGES_REQUESTED'
  );
  const approvedPassports = scopedPassports.filter((p) => p.workflowStatus === 'APPROVED');
  const verifiedPassports = scopedPassports.filter((p) => p.workflowStatus === 'VERIFIED');
  const reassessmentPassports = scopedPassports.filter((p) => p.requiresReassessment);
  const outstandingDecisionCount = scopedPassports.reduce((sum, p) => {
    if (p.workflowStatus === 'IN_REVIEW' || p.workflowStatus === 'DRAFT') {
      const hasCurrentVersionApproval = p.decisions.some(
        (d) => d.analysisVersion === p.analysisVersion && d.decision === 'approved'
      );
      return sum + (hasCurrentVersionApproval ? 0 : Math.max(1, p.reviewers.length));
    }
    return sum;
  }, 0);

  // Dimension F: Documentation Readiness (distinguish inaccessible vs missing)
  const docMap = new Map<string, ConfluencePageMatch>();
  for (const p of input.confluencePages) {
    docMap.set(p.id || p.title, p);
  }
  for (const a of input.analyses) {
    for (const node of a.nodes) {
      if (node.entityType === 'confluence_page') {
        const key = node.key || node.label;
        if (!docMap.has(key)) {
          docMap.set(key, {
            id: node.key,
            title: node.label,
            url: node.url,
            ownerName: node.ownerName,
            lastModified: node.updatedAt,
            excerpt: node.impactExplanation,
          });
        }
      }
    }
  }
  const deduplicatedDocs = Array.from(docMap.values()).map((d) => ({
    ...d,
    docRole: classifyDocumentRole(d),
  }));
  for (const d of deduplicatedDocs) {
    addSourceRef({
      key: d.id || d.title,
      label: d.title,
      system: 'confluence',
      verified: true,
      url: d.url,
    });
  }

  let docStatus: ReleaseReadinessDimensionSummary['documentationReadiness']['status'];
  let docDetail: string;
  if (input.confluenceStatus.status === 'awaiting_authorization') {
    docStatus = 'awaiting_authorization';
    docDetail = `Confluence access is unauthorized for the current user (${input.confluenceStatus.detail}). Documentation existence cannot be ruled out.`;
  } else if (input.confluenceStatus.status === 'unavailable') {
    docStatus = 'unavailable';
    docDetail = `Confluence search is unavailable (${input.confluenceStatus.detail}). Documentation readiness could not be verified.`;
  } else if (deduplicatedDocs.length === 0) {
    docStatus = 'missing_docs';
    docDetail = `Confluence is connected, and searches for ${input.projectKey} / "${input.releaseName}" returned 0 matching release documents, runbooks, or test plans.`;
  } else {
    docStatus = 'connected';
    docDetail = `Retrieved ${deduplicatedDocs.length} Confluence document(s) across release/technical specs and runbooks.`;
  }

  // Dimension G: Team Readiness (genuine teams + explicitly separate inferred ownership)
  const teamsMap = new Map<string, OrganizationTeam>();
  for (const analysis of input.analyses) {
    for (const team of analysis.teams) {
      const existing = teamsMap.get(team.name);
      if (!existing || (team.verified && !existing.verified)) {
        teamsMap.set(team.name, team);
      }
    }
  }
  const affectedTeams = Array.from(teamsMap.values());
  const inferredOwnershipCount = affectedTeams.filter((t) => !t.verified).length;
  const unassignedIssueKeys = unresolvedList
    .filter((i) => !i.assigneeName)
    .map((i) => i.key);
  const outstandingOwners = Array.from(
    new Set(
      [
        ...unresolvedList.map((i) => i.assigneeName).filter((x): x is string => Boolean(x)),
        ...affectedTeams.map((t) => t.leadName).filter((x): x is string => Boolean(x)),
      ]
    )
  );

  // =========================================================================
  // Deterministic Classification Rules Engine
  // =========================================================================

  // Rule 0: Insufficient data checks
  const jiraMissing = !input.jiraAvailable;
  const releaseMissing = !input.releaseFound;
  const emptyUnverifiedScope = input.issues.length === 0 && !input.releaseFound;
  const insufficientCoverage =
    !jiraMissing &&
    !releaseMissing &&
    input.issues.length > 0 &&
    coverageRatio < config.minimumEvidenceCoverageRatio;

  rulesEvaluated.push({
    ruleId: 'RULE_DATA_JIRA_SCOPE',
    description: 'Jira project and release scope must be verified and accessible.',
    triggered: jiraMissing || releaseMissing || emptyUnverifiedScope,
    outcome: jiraMissing || releaseMissing || emptyUnverifiedScope ? 'INSUFFICIENT_DATA' : 'PASS',
  });

  rulesEvaluated.push({
    ruleId: 'RULE_EVIDENCE_COVERAGE',
    description: `Evidence coverage across Jira, Risk Engine, Confluence, Teamwork Graph, Change Watch, and Passports must meet ${Math.round(
      config.minimumEvidenceCoverageRatio * 100
    )}%.`,
    triggered: insufficientCoverage,
    outcome: insufficientCoverage ? 'INSUFFICIENT_DATA' : 'PASS',
  });

  // Rule 1: Critical / Blocker unresolved issues
  const ruleCriticalUnresolvedTriggered =
    config.blockOnCriticalPriorityUnresolved && openCriticalIssues.length > 0;
  rulesEvaluated.push({
    ruleId: 'RULE_CRITICAL_PRIORITY_UNRESOLVED',
    description: 'Unresolved Highest/Critical/Blocker priority issues block release.',
    triggered: ruleCriticalUnresolvedTriggered,
    outcome: ruleCriticalUnresolvedTriggered ? 'NOT_READY' : 'PASS',
  });
  if (ruleCriticalUnresolvedTriggered) {
    blockingConditions.push({
      id: 'blk-critical-issues',
      dimension: 'issue_completion',
      severity: 'blocker',
      ruleId: 'RULE_CRITICAL_PRIORITY_UNRESOLVED',
      title: `${openCriticalIssues.length} unresolved Highest/Critical issue(s) remain in ${input.releaseName}`,
      detail: openCriticalIssues
        .map((i) => `${i.key} (${i.priority}, ${i.status}): ${i.summary}`)
        .join('; '),
      sourceKeys: openCriticalIssues.map((i) => i.key),
      sourceUrls: openCriticalIssues.map((i) => i.url).filter((u): u is string => Boolean(u)),
    });
  }

  // Rule 2: Active unresolved blocking dependencies
  const ruleBlockingLinksTriggered =
    config.blockOnActiveBlockingLinks && unresolvedBlockingLinks.length > 0;
  rulesEvaluated.push({
    ruleId: 'RULE_ACTIVE_BLOCKING_LINKS',
    description: 'Unresolved blocking or blocked-by dependencies block release.',
    triggered: ruleBlockingLinksTriggered,
    outcome: ruleBlockingLinksTriggered ? 'NOT_READY' : 'PASS',
  });
  if (ruleBlockingLinksTriggered) {
    blockingConditions.push({
      id: 'blk-blocking-deps',
      dimension: 'dependency_readiness',
      severity: 'blocker',
      ruleId: 'RULE_ACTIVE_BLOCKING_LINKS',
      title: `${unresolvedBlockingLinks.length} unresolved blocking dependency link(s) detected`,
      detail: unresolvedBlockingLinks
        .slice(0, 6)
        .map(
          (b) =>
            `${b.source.key} ${b.link.direction.replace('_', ' ')} ${b.link.targetKey} (${b.link.targetStatus || 'Open'})`
        )
        .join('; '),
      sourceKeys: Array.from(
        new Set(unresolvedBlockingLinks.flatMap((b) => [b.source.key, b.link.targetKey]))
      ),
      sourceUrls: Array.from(
        new Set(
          unresolvedBlockingLinks
            .flatMap((b) => [b.source.url, b.link.url])
            .filter((u): u is string => Boolean(u))
        )
      ),
    });
  }

  // Rule 3: Critical Risk threshold from deterministic Risk Engine
  const criticalRiskAnalyses = input.analyses.filter(
    (a) => a.risk.overallScore >= config.blockOnCriticalRiskScoreThreshold
  );
  const ruleCriticalRiskTriggered = criticalRiskAnalyses.length > 0;
  rulesEvaluated.push({
    ruleId: 'RULE_CRITICAL_RISK_SCORE',
    description: `Issues scoring >= ${config.blockOnCriticalRiskScoreThreshold}/100 in RippleMap Risk Engine block release.`,
    triggered: ruleCriticalRiskTriggered,
    outcome: ruleCriticalRiskTriggered ? 'NOT_READY' : 'PASS',
  });
  if (ruleCriticalRiskTriggered) {
    blockingConditions.push({
      id: 'blk-critical-risk',
      dimension: 'risk_assessment',
      severity: 'blocker',
      ruleId: 'RULE_CRITICAL_RISK_SCORE',
      title: `${criticalRiskAnalyses.length} release issue(s) exceed Critical risk threshold (${config.blockOnCriticalRiskScoreThreshold}/100)`,
      detail: criticalRiskAnalyses
        .map(
          (a) =>
            `${a.rootIssue.key} scored ${a.risk.overallScore}/100 (${a.risk.riskLevel}, ${a.risk.confidenceLevel} confidence)`
        )
        .join('; '),
      sourceKeys: criticalRiskAnalyses.map((a) => a.rootIssue.key),
      sourceUrls: criticalRiskAnalyses
        .map((a) => a.rootIssue.url)
        .filter((u): u is string => Boolean(u)),
    });
  }

  // Rule 4: Change Watch analyzed risk escalations
  const ruleCwEscalationTriggered =
    config.blockOnChangeWatchRiskEscalation && riskEscalations.length > 0;
  rulesEvaluated.push({
    ruleId: 'RULE_CHANGE_WATCH_ESCALATION',
    description: 'Analyzed Change Watch risk escalations on release issues block release until reviewed.',
    triggered: ruleCwEscalationTriggered,
    outcome: ruleCwEscalationTriggered ? 'NOT_READY' : 'PASS',
  });
  if (ruleCwEscalationTriggered) {
    blockingConditions.push({
      id: 'blk-cw-escalation',
      dimension: 'change_watch',
      severity: 'blocker',
      ruleId: 'RULE_CHANGE_WATCH_ESCALATION',
      title: `${riskEscalations.length} Change Watch risk escalation(s) detected on release issues`,
      detail: riskEscalations
        .map(
          (r) =>
            `${r.issueKey}: ${r.impactStatus.replace('_', ' ')}${
              r.comparison?.riskDelta ? ` (${r.comparison.riskDelta >= 0 ? '+' : ''}${r.comparison.riskDelta} pts)` : ''
            }`
        )
        .join('; '),
      sourceKeys: riskEscalations.map((r) => r.issueKey),
      sourceUrls: riskEscalations
        .map((r) => r.issueUrl)
        .filter((u): u is string => Boolean(u)),
    });
  }

  // Rule 5: Change Review Passports requesting changes or requiring reassessment
  const rulePassportBlocked =
    (config.blockOnChangesRequestedPassport && changesRequestedPassports.length > 0) ||
    (config.blockOnReassessmentRequiredPassport && reassessmentPassports.length > 0);
  rulesEvaluated.push({
    ruleId: 'RULE_PASSPORT_BLOCKED_OR_STALE',
    description:
      'Change Review Passports in CHANGES_REQUESTED or flagged for reassessment block release.',
    triggered: rulePassportBlocked,
    outcome: rulePassportBlocked ? 'NOT_READY' : 'PASS',
  });
  if (changesRequestedPassports.length > 0 && config.blockOnChangesRequestedPassport) {
    blockingConditions.push({
      id: 'blk-passport-changes-req',
      dimension: 'change_review_passport',
      severity: 'blocker',
      ruleId: 'RULE_PASSPORT_BLOCKED_OR_STALE',
      title: `${changesRequestedPassports.length} Change Review Passport(s) have CHANGES_REQUESTED`,
      detail: changesRequestedPassports.map((p) => `${p.passportId} (${p.issueKey})`).join(', '),
      sourceKeys: changesRequestedPassports.map((p) => p.issueKey),
      sourceUrls: [],
    });
  }
  if (reassessmentPassports.length > 0 && config.blockOnReassessmentRequiredPassport) {
    blockingConditions.push({
      id: 'blk-passport-reassess',
      dimension: 'change_review_passport',
      severity: 'blocker',
      ruleId: 'RULE_PASSPORT_BLOCKED_OR_STALE',
      title: `${reassessmentPassports.length} Change Review Passport(s) require reassessment`,
      detail: reassessmentPassports
        .map((p) => `${p.passportId} (${p.issueKey}: ${p.reassessmentReason || 'stale snapshot'})`)
        .join('; '),
      sourceKeys: reassessmentPassports.map((p) => p.issueKey),
      sourceUrls: [],
    });
  }

  // Non-blocking / AT_RISK concerns
  const nonCriticalUnresolved = unresolvedList.filter(
    (i) => !isHighOrCriticalPriority(i.priority).isCritical
  );
  if (nonCriticalUnresolved.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-unresolved-issues',
      dimension: 'issue_completion',
      severity: 'concern',
      ruleId: 'CONCERN_UNRESOLVED_ISSUES',
      title: `${nonCriticalUnresolved.length} unresolved non-critical issue(s) remain in release scope`,
      detail: nonCriticalUnresolved
        .slice(0, 6)
        .map((i) => `${i.key} (${i.priority}, ${i.status})`)
        .join(', '),
      sourceKeys: nonCriticalUnresolved.map((i) => i.key),
      sourceUrls: nonCriticalUnresolved.map((i) => i.url).filter((u): u is string => Boolean(u)),
    });
  }

  if (incompleteSubtasksCount > 0) {
    nonBlockingConcerns.push({
      id: 'concern-incomplete-subtasks',
      dimension: 'issue_completion',
      severity: 'concern',
      ruleId: 'CONCERN_INCOMPLETE_SUBTASKS',
      title: `${incompleteSubtasksCount} incomplete subtask(s) under release issues`,
      detail: 'Subtasks remain open and require completion before cutover.',
      sourceKeys: input.issues
        .filter((i) => i.subtasks.some((s) => !s.resolved))
        .map((i) => i.key),
      sourceUrls: [],
    });
  }

  if (missingResolutionIssues.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-missing-resolution',
      dimension: 'issue_completion',
      severity: 'concern',
      ruleId: 'CONCERN_MISSING_RESOLUTION',
      title: `${missingResolutionIssues.length} closed/done issue(s) have no Jira resolution field set`,
      detail: missingResolutionIssues.map((i) => i.key).join(', '),
      sourceKeys: missingResolutionIssues.map((i) => i.key),
      sourceUrls: [],
    });
  }

  const unapprovedPassports = [...draftPassports, ...inReviewPassports];
  if (unapprovedPassports.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-unapproved-passports',
      dimension: 'change_review_passport',
      severity: 'concern',
      ruleId: 'RULE_UNAPPROVED_PASSPORTS',
      title: `${unapprovedPassports.length} Change Review Passport(s) are still DRAFT or IN_REVIEW`,
      detail: unapprovedPassports
        .map((p) => `${p.passportId} (${p.issueKey}: ${p.workflowStatus})`)
        .join(', '),
      sourceKeys: unapprovedPassports.map((p) => p.issueKey),
      sourceUrls: [],
    });
  }

  if (config.requireApprovedPassportForHighRisk && missingPassportIssueKeys.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-missing-passports',
      dimension: 'change_review_passport',
      severity: 'concern',
      ruleId: 'RULE_HIGH_RISK_PASSPORT_COVERAGE',
      title: `${missingPassportIssueKeys.length} unresolved High/Critical issue(s) have no Change Review Passport`,
      detail: `Missing passport coverage for: ${missingPassportIssueKeys.join(', ')}.`,
      sourceKeys: missingPassportIssueKeys,
      sourceUrls: [],
    });
  }
  rulesEvaluated.push({
    ruleId: 'RULE_HIGH_RISK_PASSPORT_COVERAGE',
    description: 'High/Critical unresolved release issues should have an approved Change Review Passport.',
    triggered:
      config.requireApprovedPassportForHighRisk &&
      (missingPassportIssueKeys.length > 0 || unapprovedPassports.length > 0),
    outcome:
      config.requireApprovedPassportForHighRisk &&
      (missingPassportIssueKeys.length > 0 || unapprovedPassports.length > 0)
        ? 'AT_RISK'
        : 'PASS',
  });

  if (queuedEvents.length > 0 || failedEvents.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-cw-unprocessed',
      dimension: 'change_watch',
      severity: 'concern',
      ruleId: 'CONCERN_CW_UNPROCESSED_EVENTS',
      title: `${queuedEvents.length} queued/processing and ${failedEvents.length} failed Change Watch event(s) not yet analyzed`,
      detail:
        'Queued or failed Change Watch events are not reported as analyzed changes and require reassessment before full confidence.',
      sourceKeys: [...queuedEvents, ...failedEvents].map((r) => r.issueKey),
      sourceUrls: [],
    });
  }

  if (docStatus === 'missing_docs') {
    const finding: ReleaseReadinessCriteriaFinding = {
      id: 'concern-missing-docs',
      dimension: 'documentation_readiness',
      severity: config.requireConfluenceDocumentation ? 'blocker' : 'concern',
      ruleId: 'RULE_CONFLUENCE_DOCUMENTATION',
      title: `No release or runbook documentation found in Confluence for ${input.releaseName}`,
      detail: docDetail,
      sourceKeys: [input.projectKey],
      sourceUrls: [],
    };
    if (config.requireConfluenceDocumentation) {
      blockingConditions.push(finding);
    } else {
      nonBlockingConcerns.push(finding);
    }
  } else if (docStatus === 'awaiting_authorization' || docStatus === 'unavailable') {
    nonBlockingConcerns.push({
      id: 'concern-docs-unavailable',
      dimension: 'documentation_readiness',
      severity: 'unavailable',
      ruleId: 'RULE_CONFLUENCE_DOCUMENTATION',
      title: `Confluence documentation could not be inspected (${docStatus.replace('_', ' ')})`,
      detail: docDetail,
      sourceKeys: [],
      sourceUrls: [],
    });
  }
  rulesEvaluated.push({
    ruleId: 'RULE_CONFLUENCE_DOCUMENTATION',
    description: 'Confluence release docs/runbooks checked (separating inaccessible from missing).',
    triggered: docStatus !== 'connected',
    outcome:
      docStatus === 'missing_docs' && config.requireConfluenceDocumentation
        ? 'NOT_READY'
        : docStatus !== 'connected'
          ? 'AT_RISK'
          : 'PASS',
  });

  if (unassignedIssueKeys.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-unassigned-issues',
      dimension: 'team_readiness',
      severity: 'concern',
      ruleId: 'CONCERN_UNASSIGNED_ISSUES',
      title: `${unassignedIssueKeys.length} unresolved release issue(s) have no assigned owner`,
      detail: `Unassigned issues: ${unassignedIssueKeys.join(', ')}.`,
      sourceKeys: unassignedIssueKeys,
      sourceUrls: [],
    });
  }

  if (crossProjectDependencies.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-cross-project-deps',
      dimension: 'dependency_readiness',
      severity: 'concern',
      ruleId: 'CONCERN_CROSS_PROJECT_DEPS',
      title: `Dependencies span ${crossProjectDependencies.length} external Jira project(s)`,
      detail: crossProjectDependencies
        .map((c) => `${c.projectKey} (${c.issueKeys.join(', ')})`)
        .join('; '),
      sourceKeys: crossProjectDependencies.flatMap((c) => c.issueKeys),
      sourceUrls: [],
    });
  }

  if (unresolvedRecommendations.length > 0) {
    nonBlockingConcerns.push({
      id: 'concern-open-remediations',
      dimension: 'risk_assessment',
      severity: 'concern',
      ruleId: 'CONCERN_UNRESOLVED_REMEDIATIONS',
      title: `${unresolvedRecommendations.length} remediation action(s) do not yet have linked Jira execution tasks`,
      detail: unresolvedRecommendations
        .slice(0, 4)
        .map((r) => `${r.rec.title} (${r.rec.priority})`)
        .join('; '),
      sourceKeys: Array.from(new Set(unresolvedRecommendations.map((r) => r.issueKey))),
      sourceUrls: [],
    });
  }

  // Final deterministic classification outcome
  let classification: ReadinessClassification;
  let classificationReason: string;

  if (jiraMissing || releaseMissing || emptyUnverifiedScope || insufficientCoverage) {
    classification = 'INSUFFICIENT_DATA';
    if (jiraMissing) {
      classificationReason =
        input.jiraUnavailableReason ||
        'Jira release scope could not be retrieved; cannot assess release readiness.';
    } else if (releaseMissing) {
      classificationReason = `Release "${input.releaseName}" was not verified in Jira project ${input.projectKey}.`;
    } else {
      classificationReason = `Evidence coverage is ${coveragePercent}%, below the ${Math.round(
        config.minimumEvidenceCoverageRatio * 100
      )}% minimum required for a reliable assessment.`;
    }
  } else if (blockingConditions.length > 0) {
    classification = 'NOT_READY';
    classificationReason = `${blockingConditions.length} release-blocking condition(s) detected: ${blockingConditions
      .slice(0, 3)
      .map((b) => b.title)
      .join('; ')}.`;
  } else if (nonBlockingConcerns.length > 0) {
    classification = 'AT_RISK';
    classificationReason = `No configured critical blockers detected, but ${nonBlockingConcerns.length} release concern(s) require attention before deployment.`;
  } else {
    classification = 'READY';
    classificationReason = `All ${input.issues.length} release issue(s) resolved with no configured blockers, no pending Change Watch escalations, and complete review coverage.`;
  }

  // Build outstanding actions (reusing RecommendationEngine outputs + passport/blocker follow-ups)
  const outstandingActions: ReleaseReadinessReport['outstandingActions'] =
    unresolvedRecommendations.map((item) => ({
      id: item.rec.id,
      title: item.rec.title,
      owner: item.rec.targetOwnerOrTeam || 'Unassigned Owner',
      priority: item.rec.priority,
      reason: item.rec.reason,
      relatedKey: item.rec.relatedKey || item.issueKey,
      relatedUrl: item.rec.relatedUrl || item.issueUrl,
      canCreateJiraTask: item.rec.canCreateJiraTask,
      suggestedTask: item.rec.suggestedTask,
    }));

  for (const p of [...changesRequestedPassports, ...inReviewPassports, ...draftPassports]) {
    outstandingActions.push({
      id: `act-passport-${p.passportId}`,
      title:
        p.workflowStatus === 'CHANGES_REQUESTED'
          ? `Address requested changes on Change Review Passport (${p.issueKey})`
          : `Complete Change Review Passport approval for ${p.issueKey}`,
      owner: p.reviewers[0]?.displayName || p.changeOwnerName || 'Assigned Reviewers',
      priority: p.workflowStatus === 'CHANGES_REQUESTED' ? 'Critical' : 'High',
      reason: `Passport ${p.passportId} is currently ${p.workflowStatus}${
        p.requiresReassessment ? ' and flagged for reassessment' : ''
      }.`,
      relatedKey: p.issueKey,
      relatedUrl: p.issueUrl,
      canCreateJiraTask: false,
    });
  }

  for (const cw of unreadCwNotifications.slice(0, 4)) {
    outstandingActions.push({
      id: `act-cw-${cw.notificationId}`,
      title: `Review Change Watch alert on ${cw.issueKey}`,
      owner: outstandingOwners[0] || 'Issue Watcher',
      priority: (cw.riskDelta ?? 0) > 0 ? 'Critical' : 'High',
      reason: cw.whyItMatters,
      relatedKey: cw.issueKey,
      relatedUrl: cw.issueUrl,
      canCreateJiraTask: false,
    });
  }

  const recommendedNextSteps: string[] = [];
  if (classification === 'INSUFFICIENT_DATA') {
    recommendedNextSteps.push(
      'Verify the exact Jira project key and Fix Version name, and ensure Jira/Confluence permissions are authorized.'
    );
  } else if (classification === 'NOT_READY') {
    for (const blk of blockingConditions.slice(0, 4)) {
      recommendedNextSteps.push(`Resolve blocker: ${blk.title}.`);
    }
  } else if (classification === 'AT_RISK') {
    for (const con of nonBlockingConcerns.slice(0, 4)) {
      recommendedNextSteps.push(`Mitigate concern: ${con.title}.`);
    }
  } else {
    recommendedNextSteps.push(
      'Proceed with standard release manager sign-off and monitor Change Watch through deployment.'
    );
  }
  if (outstandingActions.some((a) => a.canCreateJiraTask)) {
    recommendedNextSteps.push(
      'Review proposed Jira remediation tasks and explicitly confirm before creating issues.'
    );
  }

  const dimensions: ReleaseReadinessDimensionSummary = {
    issueCompletion: {
      totalIssues: input.issues.length,
      completedIssues,
      unresolvedIssues: unresolvedList.length,
      openHighPriorityIssues: openHighPriorityIssues.length,
      incompleteDevelopmentTasks: incompleteDevelopmentTasks.length,
      missingResolutionIssues: missingResolutionIssues.length,
      incompleteSubtasksCount,
    },
    dependencyReadiness: {
      totalLinkedDependencies: allLinkedDependencies.size,
      blockingIssuesCount: unresolvedBlockingLinks.length,
      unresolvedDependenciesCount: Array.from(allLinkedDependencies.values()).filter(
        (d) => !d.targetResolved
      ).length,
      crossProjectDependencies,
      externalTeamDependenciesCount: affectedTeams.filter((t) =>
        t.name.toLowerCase().includes(input.projectKey.toLowerCase()) ? false : true
      ).length,
      missingDependencyReviews: unresolvedBlockingLinks.filter(
        (b) => !passportIssueSet.has(b.source.key)
      ).length,
    },
    riskAssessment: {
      analyzedIssuesCount: input.analyses.length,
      highestRiskScore,
      highestRiskLevel,
      averageRiskScore,
      highRiskItems,
      criticalDependencyChains,
      recentRiskIncreasesCount: riskEscalations.length,
      missingEvidenceNotes,
      unresolvedRemediationCount: unresolvedRecommendations.length,
    },
    changeWatch: {
      monitoredIssuesCount: new Set(scopedCwRecords.map((r) => r.issueKey)).size,
      recentChangesCount: analyzedCwRecords.length,
      newlyDetectedDependenciesCount: newlyDetectedDepsCount,
      riskEscalationsCount: riskEscalations.length,
      pendingReassessmentsCount: reassessmentPassports.length + unreadCwNotifications.length,
      unprocessedOrFailedCount: queuedEvents.length + failedEvents.length,
      queuedEventsCount: queuedEvents.length,
      failedEventsCount: failedEvents.length,
      items: analyzedCwRecords.slice(0, 8).map((r) => ({
        changeId: r.changeId,
        issueKey: r.issueKey,
        impactStatus: r.impactStatus,
        riskDelta: r.comparison?.riskDelta,
        detectedAt: r.detectedAt,
        summary: r.changedFields.map((f) => f.field).join(', ') || r.eventType,
        reviewRequired:
          r.impactStatus === 'risk_increased' ||
          r.impactStatus === 'new_dependency' ||
          r.impactStatus === 'first_assessment',
      })),
    },
    changeReviewPassports: {
      totalPassportsForScope: scopedPassports.length,
      missingPassportIssueKeys,
      draftCount: draftPassports.length,
      inReviewCount: inReviewPassports.length,
      changesRequestedCount: changesRequestedPassports.length,
      approvedCount: approvedPassports.length,
      verifiedCount: verifiedPassports.length,
      requiringReassessmentCount: reassessmentPassports.length,
      outstandingDecisionCount,
      passports: scopedPassports.map((p) => ({
        passportId: p.passportId,
        issueKey: p.issueKey,
        title: p.title,
        workflowStatus: p.workflowStatus,
        requiresReassessment: p.requiresReassessment,
        analysisVersion: p.analysisVersion,
        reviewersCount: p.reviewers.length,
        decisionsCount: p.decisions.length,
      })),
    },
    documentationReadiness: {
      status: docStatus,
      detail: docDetail,
      checkedTerms: input.confluenceCheckedTerms ?? [input.projectKey, input.releaseName],
      documents: deduplicatedDocs,
    },
    teamReadiness: {
      affectedTeams,
      outstandingOwners,
      unassignedIssueKeys,
      incompleteCrossTeamActionsCount: unresolvedRecommendations.filter(
        (r) => r.rec.category === 'team_notification' || r.rec.category === 'escalation'
      ).length,
      inferredOwnershipCount,
    },
  };

  const readinessSummary = `${
    isDemoData ? 'DEMO DATA — ' : ''
  }${input.projectKey} / ${input.releaseName} is classified as ${classification}. ${classificationReason}`;

  const draftReport: Omit<ReleaseReadinessReport, 'formattedReport'> = {
    reportId: `rr-${input.projectKey.toLowerCase()}-${Date.now().toString(36)}`,
    mode: input.mode,
    isDemoData,
    projectKey: input.projectKey,
    projectName: input.projectName,
    releaseName: input.releaseName,
    releaseVersion: input.releaseVersion,
    assessedAt: nowIso,
    classification,
    classificationReason,
    readinessSummary,
    disclaimer: RELEASE_READINESS_DISCLAIMER,
    overallRiskScore: highestRiskScore,
    overallRiskLevel: highestRiskLevel,
    blockingConditions,
    nonBlockingConcerns,
    rulesEvaluated,
    evidenceCoverage: {
      checkedSources,
      unavailableSources,
      coverageRatio,
      coveragePercent,
      evidenceSourcesCount: sourceRefsMap.size,
      verifiedEvidenceCount: Array.from(sourceRefsMap.values()).filter((s) => s.verified).length,
    },
    issues: input.issues,
    dimensions,
    outstandingActions,
    recommendedNextSteps,
    sourceReferences: Array.from(sourceRefsMap.values()),
  };

  return {
    ...draftReport,
    formattedReport: formatReleaseReadinessReportMarkdown(draftReport),
  };
}

export function formatReleaseReadinessReportMarkdown(
  report: Omit<ReleaseReadinessReport, 'formattedReport'>
): string {
  const headerBanner = report.isDemoData
    ? '> **DEMO DATA — NOT A LIVE PRODUCTION ASSESSMENT** (Generated from seeded RippleMap sample organization data)\n\n'
    : '';

  const blockersLines =
    report.blockingConditions.length > 0
      ? report.blockingConditions
          .map(
            (b) =>
              `- **${b.title}** [${b.ruleId}]: ${b.detail}${
                b.sourceUrls.length > 0 ? ` (${b.sourceUrls.join(', ')})` : ''
              }`
          )
          .join('\n')
      : '- None detected in retrieved evidence.';

  const depLines =
    report.dimensions.riskAssessment.criticalDependencyChains.length > 0 ||
    report.dimensions.dependencyReadiness.crossProjectDependencies.length > 0
      ? [
          ...report.dimensions.riskAssessment.criticalDependencyChains.map((c) => `- Chain: ${c}`),
          ...report.dimensions.dependencyReadiness.crossProjectDependencies.map(
            (c) => `- Cross-project (${c.projectKey}): ${c.issueKeys.join(', ')}`
          ),
          ...report.dimensions.teamReadiness.affectedTeams.map(
            (t) =>
              `- Team: ${t.name}${t.leadName ? ` (Lead: ${t.leadName})` : ''} [${
                t.verified ? `Verified via ${t.sourceSystem}` : 'Inferred ownership'
              }]`
          ),
        ].join('\n')
      : '- No cross-project dependency chains identified.';

  const cwLines = [
    `- Monitored issues: ${report.dimensions.changeWatch.monitoredIssuesCount} | Analyzed changes: ${report.dimensions.changeWatch.recentChangesCount} | Risk escalations: ${report.dimensions.changeWatch.riskEscalationsCount}`,
    `- Unprocessed/queued events (not counted as analyzed changes): ${report.dimensions.changeWatch.queuedEventsCount} queued, ${report.dimensions.changeWatch.failedEventsCount} failed`,
    ...report.dimensions.changeWatch.items.map(
      (i) =>
        `- ${i.issueKey}: ${i.impactStatus.replace('_', ' ')}${
          i.riskDelta !== undefined ? ` (${i.riskDelta >= 0 ? '+' : ''}${i.riskDelta} pts)` : ''
        } — ${i.summary}`
    ),
  ].join('\n');

  const passportLines =
    report.dimensions.changeReviewPassports.passports.length > 0 ||
    report.dimensions.changeReviewPassports.missingPassportIssueKeys.length > 0
      ? [
          ...report.dimensions.changeReviewPassports.passports.map(
            (p) =>
              `- ${p.passportId} (${p.issueKey}): ${p.workflowStatus} (v${p.analysisVersion})${
                p.requiresReassessment ? ' — REASSESSMENT REQUIRED' : ''
              }`
          ),
          ...(report.dimensions.changeReviewPassports.missingPassportIssueKeys.length > 0
            ? [
                `- High/Critical issues missing Change Review Passport: ${report.dimensions.changeReviewPassports.missingPassportIssueKeys.join(
                  ', '
                )}`,
              ]
            : []),
        ].join('\n')
      : '- No Change Review Passports found for this release scope.';

  const docLines = [
    `- Status: ${report.dimensions.documentationReadiness.status} — ${report.dimensions.documentationReadiness.detail}`,
    ...report.dimensions.documentationReadiness.documents.map(
      (d) => `- [${d.docRole}] ${d.title}${d.url ? ` (${d.url})` : ''}`
    ),
  ].join('\n');

  const actionLines =
    report.outstandingActions.length > 0
      ? report.outstandingActions
          .map(
            (a) =>
              `- **[${a.priority}] ${a.title}** — Owner: ${a.owner} | Reason: ${a.reason}${
                a.relatedKey ? ` (${a.relatedKey})` : ''
              }`
          )
          .join('\n')
      : '- No outstanding actions.';

  const coverageLines = [
    `- Coverage: ${report.evidenceCoverage.coveragePercent}% (${report.evidenceCoverage.verifiedEvidenceCount} verified / ${report.evidenceCoverage.evidenceSourcesCount} total sources)`,
    `- Checked: ${report.evidenceCoverage.checkedSources.join(', ') || 'None'}`,
    `- Unavailable: ${
      report.evidenceCoverage.unavailableSources.length > 0
        ? report.evidenceCoverage.unavailableSources
            .map((u) => `${u.source} (${u.reason})`)
            .join('; ')
        : 'None'
    }`,
  ].join('\n');

  const nextStepsLines = report.recommendedNextSteps.map((s, i) => `${i + 1}. ${s}`).join('\n');

  return `${headerBanner}### RELEASE READINESS REPORT

**Release:** ${report.releaseName}
**Project:** ${report.projectKey} (${report.projectName})
**Assessment timestamp:** ${report.assessedAt}
**Assessment status:** ${report.classification}

1. **Overall assessment:**
${report.readinessSummary}
- Overall deterministic risk peak: ${
    report.overallRiskScore !== null ? `${report.overallRiskScore}/100 (${report.overallRiskLevel})` : 'Unavailable'
  }
- Notice: ${report.disclaimer}

2. **Release scope:**
Total issues: ${report.dimensions.issueCompletion.totalIssues}, Completed issues: ${report.dimensions.issueCompletion.completedIssues}, Unresolved issues: ${report.dimensions.issueCompletion.unresolvedIssues} (Open High/Critical: ${report.dimensions.issueCompletion.openHighPriorityIssues}, Incomplete subtasks: ${report.dimensions.issueCompletion.incompleteSubtasksCount}).

3. **Critical blockers:**
${blockersLines}

4. **Dependency risks:**
${depLines}

5. **Change Watch findings:**
${cwLines}

6. **Change Review Passports:**
${passportLines}

7. **Documentation:**
${docLines}

8. **Outstanding actions:**
${actionLines}

9. **Evidence coverage:**
${coverageLines}

10. **Recommended next steps:**
${nextStepsLines}`;
}
