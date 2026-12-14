import Resolver from '@forge/resolver';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  CreateTaskInput,
  CreateTaskResult,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  SettingsConfig,
} from '../models/index';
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
import { checkTeamworkGraphHealth } from '../services/teamwork-graph/teamworkGraphService';
import {
  appendActivity,
  clearLiveCache,
  getActivityLog,
  getAnalysisHistory,
  getCachedAnalysis,
  getSettings,
  saveAnalysis,
  saveSettings,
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
    await saveAnalysis(analysis);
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
      detail: 'Manifest module rovo:agent (ripplemap-impact-agent) configured with 6 actions; verify inside Rovo.',
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
    {
      id: 'rovo_mcp',
      name: 'Atlassian MCP Server',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:mcp (ripplemap-mcp-server) configured with 6 tools; verify in Rovo Studio / MCP client.',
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

export const resolverHandler = resolver.getDefinitions();
