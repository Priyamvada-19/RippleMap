import Resolver from '@forge/resolver';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeReviewPassport,
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  ConfluencePublishPreview,
  ConfluencePublishReadiness,
  ConfluenceSpaceOption,
  CreateTaskInput,
  CreateTaskResult,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  ReadinessRuleConfig,
  ReleaseProjectOption,
  ReleaseReadinessReport,
  ReleaseScopeVersion,
  SavedWhatIfScenario,
  SettingsConfig,
  WatchSubscription,
  WatchType,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../models/index';
import {
  getUserChangeWatchDashboard,
  runLiveWatchReassessmentNow,
  setNotificationReviewStatus,
} from '../services/change-watch/changeWatchService';
import {
  assignLivePassportReviewer,
  attachLiveWhatIfToPassport,
  createLivePassport,
  createLivePassportJiraTask,
  getUserPassport,
  listLiveConfluenceSpaces,
  listUserPassports,
  previewLivePassportConfluence,
  publishLivePassportToConfluence,
  reassessLivePassport,
  recordLivePassportDecision,
  reopenLivePassport,
  transitionLivePassportStatus,
  updateLivePassportDraft,
} from '../services/passport/passportService';
import {
  createWatchSubscription,
  removeWatchSubscription,
  setWatchEnabledState,
} from '../services/change-watch/watchService';
import { checkConfluenceHealth } from '../services/confluence/confluenceService';
import { analyzeJiraIssueImpact } from '../services/impact-engine/impactEngine';
import {
  buildBrowseUrl,
  checkJiraHealth,
  createJiraTask,
  fetchIssueByKey,
  getSiteBaseUrl,
  listRecentWorkspaceIssues,
} from '../services/jira/jiraService';
import { runLiveWhatIfSimulation } from '../services/simulator/whatIfService';
import {
  assessLiveReleaseReadiness,
  listLiveProjectsForReleaseReadiness,
  listLiveProjectVersionsForReleaseReadiness,
} from '../services/release-readiness/releaseReadinessService';
import { checkTeamworkGraphHealth } from '../services/teamwork-graph/teamworkGraphService';
import {
  appendActivity,
  clearLiveCache,
  deleteWhatIfScenario,
  getActivityLog,
  getAnalysisHistory,
  getCachedAnalysis,
  getSavedScenarios,
  getSettings,
  saveAnalysis,
  saveSettings,
  saveTenantCachedAnalysis,
  saveWhatIfScenario,
} from '../storage/kvsStore';
import {
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  safeErrorMessage,
  sanitizeText,
} from '../utils/validation';

export interface ResolverResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

function ok<T>(data: T): ResolverResponse<T> {
  return { ok: true, data };
}

function fail<T = never>(message: string): ResolverResponse<T> {
  return { ok: false, error: message };
}

export async function handleAnalyzeImpact(
  payload: { issueKey?: string; forceRefresh?: boolean },
  context?: { cloudId?: string }
): Promise<ResolverResponse<ImpactAnalysis>> {
  const rawKey = payload?.issueKey;
  if (!isValidIssueKey(rawKey)) {
    return fail('Please provide a valid Jira issue key (e.g., PAY-104).');
  }
  const issueKey = normalizeIssueKey(rawKey);

  try {
    if (!payload.forceRefresh) {
      const cached = await getCachedAnalysis(issueKey);
      if (cached) {
        return ok(cached);
      }
    }

    const settings = await getSettings();
    const analysis = await analyzeJiraIssueImpact(issueKey, settings, context?.cloudId);
    await Promise.all([
      saveAnalysis(analysis),
      saveTenantCachedAnalysis(context?.cloudId, analysis),
    ]);
    return ok(analysis);
  } catch (err) {
    return fail(`Impact analysis failed for ${issueKey}: ${safeErrorMessage(err)}`);
  }
}

export async function handleCreateTask(
  payload: Partial<CreateTaskInput>,
  context?: { accountId?: string }
): Promise<ResolverResponse<CreateTaskResult>> {
  if (payload?.confirmed !== true) {
    return fail('Explicit confirmation is required before creating a Jira task.');
  }
  if (!isValidProjectKey(payload.projectKey)) {
    return fail('Target Jira project key is invalid or missing.');
  }
  const summary = sanitizeText(payload.summary, 250);
  if (!summary) {
    return fail('Task summary is required.');
  }

  const input: CreateTaskInput = {
    projectKey: payload.projectKey.trim().toUpperCase(),
    summary,
    description: sanitizeText(payload.description, 4000),
    issueType: sanitizeText(payload.issueType || 'Task', 60) || 'Task',
    parentIssueKey:
      payload.parentIssueKey && isValidIssueKey(payload.parentIssueKey)
        ? normalizeIssueKey(payload.parentIssueKey)
        : undefined,
    labels: Array.isArray(payload.labels)
      ? payload.labels.map((l) => sanitizeText(l, 40)).filter(Boolean)
      : ['ripplemap-remediation'],
    recommendationId: sanitizeText(payload.recommendationId, 120),
    analysisId: sanitizeText(payload.analysisId, 120),
    confirmed: true,
  };

  const result = await createJiraTask(input);
  if (!result.success) {
    return fail(result.message);
  }

  await appendActivity({
    id: `act-task-${result.issueKey}-${Date.now()}`,
    type: 'task_created',
    title: `Created Jira task ${result.issueKey}`,
    detail: `${input.summary}${input.parentIssueKey ? ` (linked to ${input.parentIssueKey})` : ''}`,
    issueKey: input.parentIssueKey || result.issueKey || input.projectKey,
    createdIssueKey: result.issueKey,
    createdIssueUrl: result.issueUrl,
    timestamp: new Date().toISOString(),
    actor: context?.accountId,
    mode: 'live',
  });

  return ok(result);
}

export async function handleGetIntegrationsHealth(context?: {
  accountId?: string;
}): Promise<ResolverResponse<IntegrationStatus[]>> {
  const checkedAt = new Date().toISOString();
  const [jira, confluence, teamworkGraph] = await Promise.all([
    checkJiraHealth(),
    checkConfluenceHealth(),
    checkTeamworkGraphHealth(context?.accountId),
  ]);

  return ok([
    jira,
    confluence,
    teamworkGraph,
    {
      id: 'rovo_agent',
      name: 'Rovo Impact Agent',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:agent (ripplemap-impact-agent) configured with 12 actions + release-readiness skill (impact, Change Watch, Release Readiness); verify inside Rovo.',
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
    {
      id: 'rovo_mcp',
      name: 'Atlassian MCP Server',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:mcp (ripplemap-mcp-server) configured with 12 tools (impact, Change Watch, Release Readiness); verify in Rovo Studio / MCP client.',
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
  ]);
}

const resolver = new Resolver();

resolver.define('getDashboardData', async (req) => {
  const ctx = req.context as { accountId?: string; extension?: { issue?: { key?: string } } };
  const [history, activity, settings, issuesResult, healthResult] = await Promise.all([
    getAnalysisHistory(),
    getActivityLog(),
    getSettings(),
    listRecentWorkspaceIssues(undefined, 25),
    handleGetIntegrationsHealth({ accountId: ctx?.accountId }),
  ]);

  return ok<{
    history: AnalysisHistoryItem[];
    activity: ActivityEvent[];
    settings: SettingsConfig;
    issues: IssueSummaryItem[];
    integrations: IntegrationStatus[];
    siteBaseUrl?: string;
    contextIssueKey?: string;
    issuesError?: string;
    lastRefreshedAt: string;
  }>({
    history,
    activity,
    settings,
    issues: issuesResult.issues,
    integrations: healthResult.data ?? [],
    siteBaseUrl: issuesResult.siteBaseUrl,
    contextIssueKey: ctx?.extension?.issue?.key,
    issuesError: issuesResult.error,
    lastRefreshedAt: new Date().toISOString(),
  });
});

resolver.define('lookupIssue', async (req) => {
  const payload = (req.payload ?? {}) as { issueKey?: string };
  if (!isValidIssueKey(payload?.issueKey)) {
    return fail('Enter a valid Jira issue key (e.g. PROJ-104).');
  }
  const key = normalizeIssueKey(payload.issueKey);
  try {
    const [issue, siteBaseUrl] = await Promise.all([
      fetchIssueByKey(key),
      getSiteBaseUrl(),
    ]);
    const item: IssueSummaryItem = {
      id: issue.id,
      key: issue.key,
      summary: issue.fields.summary,
      projectKey: issue.fields.project?.key ?? issue.key.split('-')[0],
      projectName: issue.fields.project?.name ?? issue.fields.project?.key ?? 'Unknown Project',
      issueType: issue.fields.issuetype?.name ?? 'Task',
      status: issue.fields.status?.name ?? 'Unknown',
      priority: issue.fields.priority?.name ?? 'Medium',
      assigneeName: issue.fields.assignee?.displayName,
      updatedAt: issue.fields.updated ?? new Date().toISOString(),
      url: buildBrowseUrl(siteBaseUrl, issue.key),
    };
    return ok(item);
  } catch (err) {
    return fail(`Could not retrieve Jira issue ${key}: ${safeErrorMessage(err)}`);
  }
});

resolver.define('listIssues', async (req) => {
  const payload = (req.payload ?? {}) as { projectKey?: string; maxResults?: number };
  const result = await listRecentWorkspaceIssues(
    payload.projectKey,
    Math.min(40, Math.max(1, Number(payload.maxResults ?? 25)))
  );
  if (result.error) {
    return fail(result.error);
  }
  return ok(result.issues);
});

resolver.define('analyzeImpact', async (req) => {
  const payload = (req.payload ?? {}) as { issueKey?: string; forceRefresh?: boolean };
  const ctx = req.context as { cloudId?: string };
  return handleAnalyzeImpact(payload, ctx);
});

resolver.define('getCachedAnalysis', async (req) => {
  const payload = (req.payload ?? {}) as { issueKey?: string };
  if (!isValidIssueKey(payload?.issueKey)) {
    return fail('Invalid Jira issue key.');
  }
  const cached = await getCachedAnalysis(normalizeIssueKey(payload.issueKey));
  return ok(cached ?? null);
});

resolver.define('createRemediationTask', async (req) => {
  const payload = (req.payload ?? {}) as Partial<CreateTaskInput>;
  const ctx = req.context as { accountId?: string };
  return handleCreateTask(payload, ctx);
});

resolver.define('getSettings', async () => {
  const settings = await getSettings();
  return ok(settings);
});

resolver.define('saveSettings', async (req) => {
  const payload = (req.payload ?? {}) as Partial<SettingsConfig>;
  const saved = await saveSettings(payload);
  return ok(saved);
});

resolver.define('getIntegrationsHealth', async (req) => {
  const ctx = req.context as { accountId?: string };
  return handleGetIntegrationsHealth(ctx);
});

resolver.define('clearCache', async () => {
  await clearLiveCache();
  return ok({ cleared: true });
});

export async function handleRunWhatIfSimulation(
  payload: Partial<WhatIfScenarioInput>,
  context?: { cloudId?: string }
): Promise<ResolverResponse<WhatIfSimulationResult>> {
  try {
    const settings = await getSettings();
    const result = await runLiveWhatIfSimulation(payload, settings, context?.cloudId);
    return ok(result);
  } catch (err) {
    return fail(`What-if simulation failed: ${safeErrorMessage(err)}`);
  }
}

resolver.define('runWhatIfSimulation', async (req) => {
  const payload = (req.payload ?? {}) as Partial<WhatIfScenarioInput>;
  const ctx = req.context as { cloudId?: string };
  return handleRunWhatIfSimulation(payload, ctx);
});

resolver.define('getSavedScenarios', async () => {
  const scenarios = await getSavedScenarios();
  return ok(scenarios);
});

resolver.define('saveWhatIfScenario', async (req) => {
  const payload = (req.payload ?? {}) as SavedWhatIfScenario;
  if (!payload?.scenarioId || !payload?.name || !payload?.scenario) {
    return fail('Invalid scenario payload.');
  }
  if (payload.mode === 'demo') {
    return fail('Demo scenarios cannot be persisted into live Forge storage.');
  }
  const updated = await saveWhatIfScenario(payload);
  return ok(updated);
});

resolver.define('deleteWhatIfScenario', async (req) => {
  const payload = (req.payload ?? {}) as { scenarioId?: string };
  if (!payload?.scenarioId) {
    return fail('Scenario ID is required.');
  }
  const updated = await deleteWhatIfScenario(sanitizeText(payload.scenarioId, 80));
  return ok(updated);
});

interface WatchResolverContext {
  cloudId?: string;
  accountId?: string;
  installContext?: string;
}

function resolveAccountOrFail(ctx?: WatchResolverContext): string {
  if (!ctx?.accountId) {
    throw new Error('Authenticated Atlassian user account is required for Change Watch.');
  }
  return ctx.accountId;
}

export async function handleGetChangeWatchData(
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeWatchDashboardData>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const data = await getUserChangeWatchDashboard(context?.cloudId || context?.installContext, accountId);
    return ok(data);
  } catch (err) {
    return fail(`Failed to load Change Watch data: ${safeErrorMessage(err)}`);
  }
}

export async function handleCreateWatch(
  payload: { watchType?: WatchType; targetKey?: string; targetLabel?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<WatchSubscription>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const created = await createWatchSubscription(
      {
        watchType: payload?.watchType === 'project' ? 'project' : 'issue',
        targetKey: sanitizeText(payload?.targetKey, 40),
        targetLabel: sanitizeText(payload?.targetLabel, 180),
      },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(created);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to create watch subscription'));
  }
}

export async function handleToggleWatch(
  payload: { watchId?: string; enabled?: boolean },
  context?: WatchResolverContext
): Promise<ResolverResponse<WatchSubscription>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!payload?.watchId) {
      return fail('Watch ID is required.');
    }
    const updated = await setWatchEnabledState(
      sanitizeText(payload.watchId, 100),
      Boolean(payload.enabled),
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to update watch subscription'));
  }
}

export async function handleRemoveWatch(
  payload: { watchId?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<WatchSubscription[]>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!payload?.watchId) {
      return fail('Watch ID is required.');
    }
    const remaining = await removeWatchSubscription(
      sanitizeText(payload.watchId, 100),
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(remaining);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to remove watch subscription'));
  }
}

export async function handleMarkWatchNotification(
  payload: { notificationId?: string; status?: 'reviewed' | 'dismissed' },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeWatchNotification[]>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!payload?.notificationId) {
      return fail('Notification ID is required.');
    }
    const nextStatus = payload.status === 'dismissed' ? 'dismissed' : 'reviewed';
    const updated = await setNotificationReviewStatus(
      context?.cloudId || context?.installContext,
      accountId,
      sanitizeText(payload.notificationId, 120),
      nextStatus
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to update notification'));
  }
}

export async function handleRefreshWatchIssue(
  payload: { issueKey?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeWatchDashboardData>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!isValidIssueKey(payload?.issueKey)) {
      return fail('Provide a valid Jira issue key to refresh.');
    }
    const updated = await runLiveWatchReassessmentNow(
      normalizeIssueKey(payload.issueKey),
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to refresh Change Watch issue'));
  }
}

resolver.define('getChangeWatchData', async (req) => {
  return handleGetChangeWatchData(req.context as WatchResolverContext);
});

resolver.define('createWatch', async (req) => {
  return handleCreateWatch(
    (req.payload ?? {}) as { watchType?: WatchType; targetKey?: string; targetLabel?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('toggleWatch', async (req) => {
  return handleToggleWatch(
    (req.payload ?? {}) as { watchId?: string; enabled?: boolean },
    req.context as WatchResolverContext
  );
});

resolver.define('removeWatch', async (req) => {
  return handleRemoveWatch(
    (req.payload ?? {}) as { watchId?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('markWatchNotification', async (req) => {
  return handleMarkWatchNotification(
    (req.payload ?? {}) as { notificationId?: string; status?: 'reviewed' | 'dismissed' },
    req.context as WatchResolverContext
  );
});

resolver.define('refreshWatchIssue', async (req) => {
  return handleRefreshWatchIssue(
    (req.payload ?? {}) as { issueKey?: string },
    req.context as WatchResolverContext
  );
});

// ============================================================
// Change Review Passport Resolvers
// ============================================================

export async function handleListPassports(
  context?: WatchResolverContext
): Promise<ResolverResponse<PassportDashboardData>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const data = await listUserPassports(context?.cloudId || context?.installContext, accountId);
    return ok(data);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to list Change Review Passports.'));
  }
}

export async function handleGetPassport(
  payload: { passportId?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const data = await getUserPassport(
      context?.cloudId || context?.installContext,
      accountId,
      sanitizeText(payload?.passportId, 120)
    );
    return ok(data);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to load Change Review Passport.'));
  }
}

export async function handleCreatePassport(
  payload: {
    sourceOrigin?: PassportSourceOrigin;
    issueKey?: string;
    title?: string;
    changeDescription?: string;
    initialStatus?: 'DRAFT' | 'IN_REVIEW';
    forceRefresh?: boolean;
    sourceChangeWatchId?: string;
    whatIfScenario?: Partial<WhatIfScenarioInput>;
    whatIfSimulationResult?: WhatIfSimulationResult;
  },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const created = await createLivePassport(
      {
        sourceOrigin: payload?.sourceOrigin || 'impact_analysis',
        issueKey: sanitizeText(payload?.issueKey, 40),
        title: payload?.title,
        changeDescription: payload?.changeDescription,
        initialStatus: payload?.initialStatus,
        forceRefresh: Boolean(payload?.forceRefresh),
        sourceChangeWatchId: payload?.sourceChangeWatchId,
        whatIfScenario: payload?.whatIfScenario,
        whatIfSimulationResult: payload?.whatIfSimulationResult,
      },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(created);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to create Change Review Passport.'));
  }
}

export async function handleUpdatePassportDraft(
  payload: { passportId?: string; title?: string; changeDescription?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const updated = await updateLivePassportDraft(
      sanitizeText(payload?.passportId, 120),
      { title: payload?.title, changeDescription: payload?.changeDescription },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to update passport summary.'));
  }
}

export async function handleTransitionPassportStatus(
  payload: { passportId?: string; nextStatus?: PassportWorkflowStatus; comment?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!payload?.nextStatus) {
      return fail('Target workflow status is required.');
    }
    const updated = await transitionLivePassportStatus(
      sanitizeText(payload?.passportId, 120),
      payload.nextStatus,
      payload?.comment,
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to transition passport status.'));
  }
}

export async function handleAssignPassportReviewer(
  payload: { passportId?: string; accountId?: string; role?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const actorAccountId = resolveAccountOrFail(context);
    const updated = await assignLivePassportReviewer(
      sanitizeText(payload?.passportId, 120),
      { accountId: sanitizeText(payload?.accountId, 120), role: payload?.role },
      context?.cloudId || context?.installContext,
      actorAccountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to assign reviewer.'));
  }
}

export async function handleRecordPassportDecision(
  payload: {
    passportId?: string;
    reviewerAccountId?: string;
    decision?: 'approved' | 'changes_requested' | 'commented';
    comment?: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    if (!payload?.decision) {
      return fail('Decision type is required.');
    }
    const updated = await recordLivePassportDecision(
      sanitizeText(payload?.passportId, 120),
      {
        reviewerAccountId: payload?.reviewerAccountId,
        decision: payload.decision,
        comment: payload?.comment || '',
        evidenceRefs: payload?.evidenceRefs,
        outstandingConcerns: payload?.outstandingConcerns,
      },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to record review decision.'));
  }
}

export async function handleReopenPassport(
  payload: { passportId?: string; reason?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const updated = await reopenLivePassport(
      sanitizeText(payload?.passportId, 120),
      payload?.reason || '',
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to reopen passport.'));
  }
}

export async function handleReassessPassport(
  payload: { passportId?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const updated = await reassessLivePassport(
      sanitizeText(payload?.passportId, 120),
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to reassess passport.'));
  }
}

export async function handleAttachWhatIfToPassport(
  payload: {
    passportId?: string;
    scenario?: Partial<WhatIfScenarioInput>;
    simulationResult?: WhatIfSimulationResult;
  },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const updated = await attachLiveWhatIfToPassport(
      sanitizeText(payload?.passportId, 120),
      {
        scenario: payload?.scenario,
        simulationResult: payload?.simulationResult,
      },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to attach What-if scenario.'));
  }
}

export async function handleCreatePassportJiraTask(
  payload: Partial<CreateTaskInput> & { passportId?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<{ result: CreateTaskResult; passport: ChangeReviewPassport }>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const created = await createLivePassportJiraTask(
      sanitizeText(payload?.passportId, 120),
      payload,
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(created);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to create Jira task for passport.'));
  }
}

export async function handleListConfluenceSpaces(): Promise<
  ResolverResponse<{
    spaces: ConfluenceSpaceOption[];
    readiness: ConfluencePublishReadiness;
    error?: string;
  }>
> {
  try {
    const res = await listLiveConfluenceSpaces();
    return ok(res);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to list Confluence spaces.'));
  }
}

export async function handlePreviewPassportConfluence(
  payload: { passportId?: string },
  context?: WatchResolverContext
): Promise<ResolverResponse<ConfluencePublishPreview>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const preview = await previewLivePassportConfluence(
      sanitizeText(payload?.passportId, 120),
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(preview);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to generate Confluence preview.'));
  }
}

export async function handlePublishPassportToConfluence(
  payload: {
    passportId?: string;
    spaceId?: string;
    spaceKey?: string;
    spaceName?: string;
    title?: string;
    confirmed?: boolean;
  },
  context?: WatchResolverContext
): Promise<ResolverResponse<ChangeReviewPassport>> {
  try {
    const accountId = resolveAccountOrFail(context);
    const updated = await publishLivePassportToConfluence(
      sanitizeText(payload?.passportId, 120),
      {
        spaceId: sanitizeText(payload?.spaceId, 40),
        spaceKey: payload?.spaceKey,
        spaceName: payload?.spaceName,
        title: payload?.title,
        confirmed: payload?.confirmed === true,
      },
      context?.cloudId || context?.installContext,
      accountId
    );
    return ok(updated);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to publish passport to Confluence.'));
  }
}

resolver.define('listPassports', async (req) => {
  return handleListPassports(req.context as WatchResolverContext);
});

resolver.define('getPassport', async (req) => {
  return handleGetPassport(
    (req.payload ?? {}) as { passportId?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('createPassport', async (req) => {
  return handleCreatePassport(
    (req.payload ?? {}) as Parameters<typeof handleCreatePassport>[0],
    req.context as WatchResolverContext
  );
});

resolver.define('updatePassportDraft', async (req) => {
  return handleUpdatePassportDraft(
    (req.payload ?? {}) as { passportId?: string; title?: string; changeDescription?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('transitionPassportStatus', async (req) => {
  return handleTransitionPassportStatus(
    (req.payload ?? {}) as { passportId?: string; nextStatus?: PassportWorkflowStatus; comment?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('assignPassportReviewer', async (req) => {
  return handleAssignPassportReviewer(
    (req.payload ?? {}) as { passportId?: string; accountId?: string; role?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('recordPassportDecision', async (req) => {
  return handleRecordPassportDecision(
    (req.payload ?? {}) as Parameters<typeof handleRecordPassportDecision>[0],
    req.context as WatchResolverContext
  );
});

resolver.define('reopenPassport', async (req) => {
  return handleReopenPassport(
    (req.payload ?? {}) as { passportId?: string; reason?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('reassessPassport', async (req) => {
  return handleReassessPassport(
    (req.payload ?? {}) as { passportId?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('attachWhatIfToPassport', async (req) => {
  return handleAttachWhatIfToPassport(
    (req.payload ?? {}) as Parameters<typeof handleAttachWhatIfToPassport>[0],
    req.context as WatchResolverContext
  );
});

resolver.define('createPassportJiraTask', async (req) => {
  return handleCreatePassportJiraTask(
    (req.payload ?? {}) as Partial<CreateTaskInput> & { passportId?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('listConfluenceSpaces', async () => {
  return handleListConfluenceSpaces();
});

resolver.define('previewPassportConfluence', async (req) => {
  return handlePreviewPassportConfluence(
    (req.payload ?? {}) as { passportId?: string },
    req.context as WatchResolverContext
  );
});

resolver.define('publishPassportToConfluence', async (req) => {
  return handlePublishPassportToConfluence(
    (req.payload ?? {}) as Parameters<typeof handlePublishPassportToConfluence>[0],
    req.context as WatchResolverContext
  );
});

// ============================================================
// Release Readiness Resolvers
// ============================================================

export async function handleListReleaseProjects(): Promise<
  ResolverResponse<{ projects: ReleaseProjectOption[]; error?: string }>
> {
  try {
    const res = await listLiveProjectsForReleaseReadiness('user');
    return ok(res);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to list Jira projects.'));
  }
}

export async function handleListProjectVersions(payload: {
  projectKey?: string;
}): Promise<ResolverResponse<{ versions: ReleaseScopeVersion[]; projectName?: string; error?: string }>> {
  if (!isValidProjectKey(payload?.projectKey)) {
    return fail('Provide a valid Jira project key (e.g., PAYMENTS).');
  }
  try {
    const res = await listLiveProjectVersionsForReleaseReadiness(
      payload.projectKey!.trim().toUpperCase(),
      'user'
    );
    return ok(res);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Failed to list project versions.'));
  }
}

export async function handleAssessReleaseReadiness(
  payload: {
    projectKey?: string;
    releaseName?: string;
    ruleConfig?: Partial<ReadinessRuleConfig>;
  },
  context?: WatchResolverContext
): Promise<ResolverResponse<ReleaseReadinessReport>> {
  if (!isValidProjectKey(payload?.projectKey)) {
    return fail('Please provide a valid Jira project key (e.g., PAYMENTS).');
  }
  const releaseName = sanitizeText(payload?.releaseName, 140);
  if (!releaseName) {
    return fail('Please select or enter a release / Fix Version name.');
  }
  try {
    const report = await assessLiveReleaseReadiness({
      projectKey: payload.projectKey!.trim().toUpperCase(),
      releaseName,
      ruleConfig: payload?.ruleConfig,
      cloudId: context?.cloudId || context?.installContext,
      accountId: context?.accountId,
      authMode: 'user',
    });
    return ok(report);
  } catch (err) {
    return fail(safeErrorMessage(err, 'Release readiness assessment failed.'));
  }
}

resolver.define('listReleaseProjects', async () => {
  return handleListReleaseProjects();
});

resolver.define('listProjectVersions', async (req) => {
  return handleListProjectVersions((req.payload ?? {}) as { projectKey?: string });
});

resolver.define('assessReleaseReadiness', async (req) => {
  return handleAssessReleaseReadiness(
    (req.payload ?? {}) as {
      projectKey?: string;
      releaseName?: string;
      ruleConfig?: Partial<ReadinessRuleConfig>;
    },
    req.context as WatchResolverContext
  );
});

export const resolverHandler = resolver.getDefinitions();


