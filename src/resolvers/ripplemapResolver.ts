import Resolver from '@forge/resolver';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  CreateTaskInput,
  CreateTaskResult,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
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
      detail: 'Manifest module rovo:agent (ripplemap-impact-agent) configured with 9 actions (impact + Change Watch); verify inside Rovo.',
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
    {
      id: 'rovo_mcp',
      name: 'Atlassian MCP Server',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:mcp (ripplemap-mcp-server) configured with 9 tools (impact + Change Watch); verify in Rovo Studio / MCP client.',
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

export const resolverHandler = resolver.getDefinitions();

