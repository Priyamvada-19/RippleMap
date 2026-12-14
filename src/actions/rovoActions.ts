import { getUserChangeWatchDashboard } from '../services/change-watch/changeWatchService';
import { listUserWatches } from '../services/change-watch/watchService';
import { analyzeJiraIssueImpact } from '../services/impact-engine/impactEngine';
import { createJiraTask } from '../services/jira/jiraService';
import { appendActivity, getSettings, saveAnalysis } from '../storage/kvsStore';
import {
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  safeErrorMessage,
  sanitizeText,
} from '../utils/validation';

interface ActionContext {
  cloudId?: string;
  actorAccountId?: string;
  principal?: { accountId?: string };
  installation?: {
    contexts?: Array<{ cloudId?: string }>;
  };
}

function resolveCloudId(context?: ActionContext): string | undefined {
  return context?.cloudId || context?.installation?.contexts?.[0]?.cloudId;
}

function resolveAccountId(context?: ActionContext): string | undefined {
  return context?.principal?.accountId || context?.actorAccountId;
}

function invalidKeyResponse(issueKey: unknown) {
  return {
    status: 'error',
    message: `Invalid or missing Jira issue key: "${sanitizeText(issueKey, 40)}". Expected format like PAY-104.`,
  };
}

export async function actionAnalyzeImpact(
  payload: { issueKey?: string; includeInferred?: boolean },
  context?: ActionContext
) {
  if (!isValidIssueKey(payload?.issueKey)) {
    return invalidKeyResponse(payload?.issueKey);
  }
  const issueKey = normalizeIssueKey(payload.issueKey);

  try {
    const settings = await getSettings();
    const effectiveSettings =
      typeof payload.includeInferred === 'boolean'
        ? { ...settings, includeInferredSignals: payload.includeInferred }
        : settings;
    const analysis = await analyzeJiraIssueImpact(issueKey, effectiveSettings, resolveCloudId(context));
    await saveAnalysis(analysis);

    return {
      issueKey: analysis.rootIssue.key,
      summary: analysis.rootIssue.summary,
      riskScore: analysis.risk.overallScore,
      riskLevel: analysis.risk.riskLevel,
      confidenceScore: analysis.risk.confidenceScore,
      confidenceLevel: analysis.risk.confidenceLevel,
      confidenceReason: analysis.risk.confidenceReason,
      fourQuestions: analysis.fourQuestions,
      stats: analysis.stats,
      affectedTeams: analysis.teams.map((t) => ({
        name: t.name,
        source: t.sourceSystem,
        verified: t.verified,
        leadName: t.leadName,
        impactedNodeCount: t.impactedNodeCount,
        highestRisk: t.highestRisk,
      })),
      topRiskFactors: analysis.risk.factors.map((f) => ({
        name: f.name,
        weight: f.weight,
        rawScore: f.rawScore,
        explanation: f.explanation,
      })),
      missingEvidenceNotes: analysis.risk.missingEvidenceNotes,
      recommendations: analysis.recommendations.map((r) => ({
        title: r.title,
        priority: r.priority,
        targetOwnerOrTeam: r.targetOwnerOrTeam,
        reason: r.reason,
        suggestedNextStep: r.suggestedNextStep,
      })),
      integrations: analysis.integrations.map((i) => ({
        name: i.name,
        status: i.status,
        detail: i.detail,
      })),
    };
  } catch (err) {
    return {
      status: 'error',
      issueKey,
      message: `Unable to analyze ${issueKey}: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionGetImpactedEntities(
  payload: { issueKey?: string },
  context?: ActionContext
) {
  if (!isValidIssueKey(payload?.issueKey)) {
    return invalidKeyResponse(payload?.issueKey);
  }
  const issueKey = normalizeIssueKey(payload.issueKey);

  try {
    const settings = await getSettings();
    const analysis = await analyzeJiraIssueImpact(issueKey, settings, resolveCloudId(context));
    const entities = analysis.nodes
      .filter((n) => n.key !== issueKey)
      .map((n) => ({
        key: n.key,
        label: n.label,
        entityType: n.entityType,
        connectionTier: n.tier,
        verified: n.verified,
        sourceSystem: n.sourceSystem,
        relationshipToRoot: n.relationshipToRoot,
        riskLevel: n.riskLevel,
        ownerName: n.ownerName,
        url: n.url,
        impactExplanation: n.impactExplanation,
      }));

    return {
      issueKey,
      totalConnected: entities.length,
      direct: entities.filter((e) => e.connectionTier === 'direct'),
      indirect: entities.filter((e) => e.connectionTier === 'indirect'),
      inferred: entities.filter((e) => e.connectionTier === 'inferred'),
    };
  } catch (err) {
    return {
      status: 'error',
      issueKey,
      message: `Unable to retrieve impacted entities for ${issueKey}: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionFindAffectedOwners(
  payload: { issueKey?: string },
  context?: ActionContext
) {
  if (!isValidIssueKey(payload?.issueKey)) {
    return invalidKeyResponse(payload?.issueKey);
  }
  const issueKey = normalizeIssueKey(payload.issueKey);

  try {
    const settings = await getSettings();
    const analysis = await analyzeJiraIssueImpact(issueKey, settings, resolveCloudId(context));
    const owners = Array.from(
      new Set(
        analysis.nodes
          .map((n) => n.ownerName)
          .filter((name): name is string => Boolean(name))
      )
    );

    return {
      issueKey,
      teams: analysis.teams,
      individualOwners: owners,
      teamworkGraphStatus:
        analysis.integrations.find((i) => i.id === 'teamwork_graph')?.status ?? 'unavailable',
    };
  } catch (err) {
    return {
      status: 'error',
      issueKey,
      message: `Unable to find affected owners for ${issueKey}: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionRetrieveDocs(
  payload: { issueKey?: string },
  context?: ActionContext
) {
  if (!isValidIssueKey(payload?.issueKey)) {
    return invalidKeyResponse(payload?.issueKey);
  }
  const issueKey = normalizeIssueKey(payload.issueKey);

  try {
    const settings = await getSettings();
    const analysis = await analyzeJiraIssueImpact(issueKey, settings, resolveCloudId(context));
    const confluenceStatus = analysis.integrations.find((i) => i.id === 'confluence');
    const docs = analysis.nodes
      .filter((n) => n.entityType === 'confluence_page')
      .map((d) => ({
        title: d.label,
        url: d.url,
        ownerName: d.ownerName,
        lastModified: d.updatedAt,
        impactExplanation: d.impactExplanation,
      }));

    return {
      issueKey,
      confluenceStatus: confluenceStatus?.status ?? 'unavailable',
      confluenceDetail: confluenceStatus?.detail ?? 'Confluence status unknown',
      relatedPages: docs,
    };
  } catch (err) {
    return {
      status: 'error',
      issueKey,
      message: `Unable to retrieve related documentation for ${issueKey}: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionRemediationPlan(
  payload: { issueKey?: string },
  context?: ActionContext
) {
  if (!isValidIssueKey(payload?.issueKey)) {
    return invalidKeyResponse(payload?.issueKey);
  }
  const issueKey = normalizeIssueKey(payload.issueKey);

  try {
    const settings = await getSettings();
    const analysis = await analyzeJiraIssueImpact(issueKey, settings, resolveCloudId(context));
    return {
      issueKey,
      riskScore: analysis.risk.overallScore,
      riskLevel: analysis.risk.riskLevel,
      confidenceLevel: analysis.risk.confidenceLevel,
      recommendations: analysis.recommendations,
      confirmationInstruction:
        'Present any proposed Jira task details (projectKey, summary, description, issueType) to the user and obtain explicit confirmation before calling create-remediation-issue.',
    };
  } catch (err) {
    return {
      status: 'error',
      issueKey,
      message: `Unable to generate remediation plan for ${issueKey}: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionCreateRemediationIssue(
  payload: {
    projectKey?: string;
    summary?: string;
    description?: string;
    issueType?: string;
    parentIssueKey?: string;
    confirmed?: boolean;
  },
  context?: ActionContext
) {
  if (payload?.confirmed !== true) {
    return {
      status: 'confirmation_required',
      message:
        'Explicit user confirmation (confirmed: true) is required. Present the projectKey, summary, issueType, and description to the user first.',
      proposedIssue: {
        projectKey: payload?.projectKey,
        summary: payload?.summary,
        issueType: payload?.issueType || 'Task',
        parentIssueKey: payload?.parentIssueKey,
      },
    };
  }

  if (!isValidProjectKey(payload.projectKey)) {
    return {
      status: 'error',
      message: `Invalid Jira project key: "${sanitizeText(payload.projectKey, 30)}".`,
    };
  }

  const summary = sanitizeText(payload.summary, 250);
  if (!summary) {
    return {
      status: 'error',
      message: 'Summary is required to create a remediation Jira issue.',
    };
  }

  const result = await createJiraTask({
    projectKey: payload.projectKey.trim().toUpperCase(),
    summary,
    description: sanitizeText(payload.description, 4000),
    issueType: sanitizeText(payload.issueType || 'Task', 60) || 'Task',
    parentIssueKey:
      payload.parentIssueKey && isValidIssueKey(payload.parentIssueKey)
        ? normalizeIssueKey(payload.parentIssueKey)
        : undefined,
    labels: ['ripplemap-remediation', 'rovo-agent'],
    confirmed: true,
  });

  if (result.success) {
    await appendActivity({
      id: `act-rovo-${result.issueKey}-${Date.now()}`,
      type: 'task_created',
      title: `Rovo created Jira task ${result.issueKey}`,
      detail: summary,
      issueKey: payload.parentIssueKey || result.issueKey || payload.projectKey,
      createdIssueKey: result.issueKey,
      createdIssueUrl: result.issueUrl,
      timestamp: new Date().toISOString(),
      actor: resolveAccountId(context),
      mode: 'live',
    });
  }

  return result;
}

export async function actionGetChangeWatchAlerts(
  payload: { issueKey?: string; onlyAttentionRequired?: boolean },
  context?: ActionContext
) {
  const accountId = resolveAccountId(context);
  const cloudId = resolveCloudId(context);
  if (!accountId) {
    return {
      status: 'error',
      message: 'Authenticated Atlassian account context is required to read your Change Watch alerts.',
    };
  }

  try {
    const dashboard = await getUserChangeWatchDashboard(cloudId, accountId);
    const issueFilter =
      payload?.issueKey && isValidIssueKey(payload.issueKey)
        ? normalizeIssueKey(payload.issueKey)
        : undefined;

    const matchingChanges = dashboard.changes
      .filter((c) => (!issueFilter || c.issueKey === issueFilter))
      .filter((c) =>
        payload?.onlyAttentionRequired
          ? ['risk_increased', 'new_dependency', 'first_assessment', 'failed'].includes(
              c.impactStatus
            )
          : true
      )
      .slice(0, 12);

    const matchingNotifications = dashboard.notifications
      .filter((n) => (!issueFilter || n.issueKey === issueFilter))
      .filter((n) => (payload?.onlyAttentionRequired ? n.status === 'unread' : true))
      .slice(0, 12);

    return {
      metrics: dashboard.metrics,
      unreadNotifications: matchingNotifications,
      recentChanges: matchingChanges.map((c) => ({
        issueKey: c.issueKey,
        summary: c.issueSummary,
        projectKey: c.projectKey,
        impactStatus: c.impactStatus,
        detectedAt: c.detectedAt,
        changedFields: c.changedFields,
        riskDelta: c.comparison?.riskDelta,
        newRiskScore: c.comparison?.newRiskScore,
        newRiskLevel: c.comparison?.newRiskLevel,
        isFirstAssessment: c.comparison?.isFirstAssessment,
        newlyDetectedDependencies: c.comparison?.newlyDetectedDependencies ?? [],
        removedDependencies: c.comparison?.removedDependencies ?? [],
        evidence: c.evidenceSummaries.slice(0, 3),
      })),
    };
  } catch (err) {
    return {
      status: 'error',
      message: `Unable to retrieve Change Watch alerts: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionGetWatchSubscriptions(
  payload: { watchType?: 'issue' | 'project' },
  context?: ActionContext
) {
  const accountId = resolveAccountId(context);
  const cloudId = resolveCloudId(context);
  if (!accountId) {
    return {
      status: 'error',
      message: 'Authenticated Atlassian account context is required to list your watch subscriptions.',
    };
  }

  try {
    const watches = await listUserWatches(cloudId, accountId, {
      watchType:
        payload?.watchType === 'issue' || payload?.watchType === 'project'
          ? payload.watchType
          : undefined,
    });
    return {
      totalWatches: watches.length,
      activeCount: watches.filter((w) => w.enabled).length,
      watches: watches.map((w) => ({
        watchType: w.watchType,
        targetKey: w.targetKey,
        targetLabel: w.targetLabel,
        enabled: w.enabled,
        lastProcessedEventAt: w.lastProcessedEventAt,
        lastAnalysisAt: w.lastAnalysisAt,
      })),
    };
  } catch (err) {
    return {
      status: 'error',
      message: `Unable to list watch subscriptions: ${safeErrorMessage(err)}`,
    };
  }
}

export async function actionSummarizeProjectChanges(
  payload: { projectKey?: string },
  context?: ActionContext
) {
  const accountId = resolveAccountId(context);
  const cloudId = resolveCloudId(context);
  if (!accountId) {
    return {
      status: 'error',
      message: 'Authenticated Atlassian account context is required to summarize project changes.',
    };
  }

  if (!isValidProjectKey(payload?.projectKey)) {
    return {
      status: 'error',
      message: `Invalid Jira project key: "${sanitizeText(payload?.projectKey, 30)}".`,
    };
  }
  const projectKey = payload.projectKey!.trim().toUpperCase();

  try {
    const dashboard = await getUserChangeWatchDashboard(cloudId, accountId);
    const projectChanges = dashboard.changes.filter((c) => c.projectKey === projectKey);
    const projectNotifications = dashboard.notifications.filter(
      (n) => n.projectKey === projectKey && n.status === 'unread'
    );
    const projectWatches = dashboard.watches.filter(
      (w) => w.targetKey === projectKey || w.projectKey === projectKey
    );

    return {
      projectKey,
      watchedTargetsCount: projectWatches.length,
      totalRecordedChanges: projectChanges.length,
      unreadAlertsCount: projectNotifications.length,
      riskIncreasesCount: projectChanges.filter((c) => (c.comparison?.riskDelta ?? 0) > 0).length,
      changes: projectChanges.slice(0, 10).map((c) => ({
        issueKey: c.issueKey,
        summary: c.issueSummary,
        detectedAt: c.detectedAt,
        impactStatus: c.impactStatus,
        changedFields: c.changedFields,
        riskDelta: c.comparison?.riskDelta,
        newRiskScore: c.comparison?.newRiskScore,
        newRiskLevel: c.comparison?.newRiskLevel,
        newlyDetectedDependencies: c.comparison?.newlyDetectedDependencies ?? [],
        evidence: c.evidenceSummaries.slice(0, 2),
      })),
    };
  } catch (err) {
    return {
      status: 'error',
      projectKey,
      message: `Unable to summarize changes for project ${projectKey}: ${safeErrorMessage(err)}`,
    };
  }
}

