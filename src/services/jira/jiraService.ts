import api, { route } from '@forge/api';
import type {
  CreateTaskInput,
  CreateTaskResult,
  IntegrationStatus,
  IssueSummaryItem,
  JiraIssueRaw,
} from '../../models/index';
import {
  extractPlainTextFromAdf,
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  safeErrorMessage,
  sanitizeText,
} from '../../utils/validation';

export interface JiraProjectDetails {
  key: string;
  name: string;
  leadName?: string;
  leadAccountId?: string;
  components: Array<{ id?: string; name: string; leadName?: string; leadAccountId?: string }>;
  versions: Array<{ id?: string; name: string; releaseDate?: string; released?: boolean }>;
}

const ISSUE_FIELDS =
  'summary,description,issuetype,status,priority,project,assignee,reporter,components,fixVersions,labels,duedate,updated,created,parent,subtasks,issuelinks';

export type ForgeAuthMode = 'user' | 'app';

function getJiraClient(authMode: ForgeAuthMode = 'user') {
  return authMode === 'app' ? api.asApp() : api.asUser();
}

export function buildBrowseUrl(siteBaseUrl: string | undefined, issueKey: string): string | undefined {
  if (!siteBaseUrl) return undefined;
  return `${siteBaseUrl.replace(/\/$/, '')}/browse/${issueKey}`;
}

export async function getSiteBaseUrl(authMode: ForgeAuthMode = 'user'): Promise<string | undefined> {
  try {
    const res = await getJiraClient(authMode).requestJira(route`/rest/api/3/serverInfo`);
    if (!res.ok) return undefined;
    const data = (await res.json()) as { baseUrl?: string };
    return data.baseUrl;
  } catch {
    return undefined;
  }
}

export async function checkJiraHealth(): Promise<IntegrationStatus> {
  const checkedAt = new Date().toISOString();
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (res.ok) {
      const user = (await res.json()) as { displayName?: string };
      return {
        id: 'jira',
        name: 'Jira Cloud REST API',
        status: 'connected',
        detail: `Connected as ${user.displayName ?? 'authenticated Jira user'}`,
        lastCheckedAt: checkedAt,
        scopesRequired: ['read:jira-work', 'write:jira-work', 'read:jira-user'],
      };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        id: 'jira',
        name: 'Jira Cloud REST API',
        status: 'awaiting_authorization',
        detail: `Authorization required (HTTP ${res.status}). Grant Jira scopes in app permissions.`,
        lastCheckedAt: checkedAt,
        scopesRequired: ['read:jira-work', 'write:jira-work', 'read:jira-user'],
      };
    }
    return {
      id: 'jira',
      name: 'Jira Cloud REST API',
      status: 'unavailable',
      detail: `Jira API returned HTTP ${res.status}`,
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work', 'read:jira-user'],
    };
  } catch (err) {
    return {
      id: 'jira',
      name: 'Jira Cloud REST API',
      status: 'unavailable',
      detail: safeErrorMessage(err, 'Jira REST API unreachable outside Forge runtime'),
      lastCheckedAt: checkedAt,
      scopesRequired: ['read:jira-work', 'write:jira-work', 'read:jira-user'],
    };
  }
}

export async function fetchIssueByKey(
  issueKey: string,
  authMode: ForgeAuthMode = 'user'
): Promise<JiraIssueRaw> {
  if (!isValidIssueKey(issueKey)) {
    throw new Error(`Invalid Jira issue key format: "${sanitizeText(issueKey, 40)}"`);
  }
  const normalized = normalizeIssueKey(issueKey);
  const res = await getJiraClient(authMode).requestJira(
    route`/rest/api/3/issue/${normalized}?fields=${ISSUE_FIELDS}`
  );

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to fetch Jira issue ${normalized} (HTTP ${res.status}): ${sanitizeText(text, 200)}`);
  }
  return (await res.json()) as JiraIssueRaw;
}

export async function fetchIssueByIdOrKey(
  issueIdOrKey: string,
  authMode: ForgeAuthMode = 'user'
): Promise<JiraIssueRaw> {
  const raw = sanitizeText(issueIdOrKey, 40);
  if (!raw || !(/^\d{1,18}$/.test(raw) || isValidIssueKey(raw))) {
    throw new Error(`Invalid Jira issue ID or key: "${raw}"`);
  }
  const normalized = isValidIssueKey(raw) ? normalizeIssueKey(raw) : raw;
  const res = await getJiraClient(authMode).requestJira(
    route`/rest/api/3/issue/${normalized}?fields=${ISSUE_FIELDS}`
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to fetch Jira issue ${normalized} (HTTP ${res.status}): ${sanitizeText(text, 200)}`);
  }
  return (await res.json()) as JiraIssueRaw;
}

export async function fetchProjectDetails(
  projectKey: string,
  authMode: ForgeAuthMode = 'user'
): Promise<JiraProjectDetails | undefined> {
  const cleanKey = sanitizeText(projectKey, 40);
  if (!cleanKey || (!isValidProjectKey(cleanKey) && !/^\d{1,18}$/.test(cleanKey))) return undefined;
  try {
    const normalized = isValidProjectKey(cleanKey) ? cleanKey.toUpperCase() : cleanKey;
    const res = await getJiraClient(authMode).requestJira(
      route`/rest/api/3/project/${normalized}`
    );
    if (!res.ok) return undefined;
    const data = (await res.json()) as {
      key: string;
      name: string;
      lead?: { displayName?: string; accountId?: string };
      components?: Array<{ id?: string; name: string; lead?: { displayName?: string; accountId?: string } }>;
      versions?: Array<{ id?: string; name: string; releaseDate?: string; released?: boolean }>;
    };
    return {
      key: data.key,
      name: data.name,
      leadName: data.lead?.displayName,
      leadAccountId: data.lead?.accountId,
      components: (data.components ?? []).map((c) => ({
        id: c.id,
        name: c.name,
        leadName: c.lead?.displayName,
        leadAccountId: c.lead?.accountId,
      })),
      versions: (data.versions ?? []).map((v) => ({
        id: v.id,
        name: v.name,
        releaseDate: v.releaseDate,
        released: v.released,
      })),
    };
  } catch {
    return undefined;
  }
}

export async function searchRelatedIssuesByJql(
  jql: string,
  maxResults = 20,
  authMode: ForgeAuthMode = 'user'
): Promise<JiraIssueRaw[]> {
  try {
    const client = getJiraClient(authMode);
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        maxResults: Math.min(30, Math.max(1, maxResults)),
        fields: [
          'summary',
          'issuetype',
          'status',
          'priority',
          'project',
          'assignee',
          'components',
          'fixVersions',
          'labels',
          'duedate',
          'updated',
          'created',
        ],
      }),
    });

    if (!res.ok) {
      // Fallback to classic /rest/api/3/search if search/jql is unavailable on tenant
      const fallback = await client.requestJira(
        route`/rest/api/3/search?jql=${jql}&maxResults=${Math.min(30, Math.max(1, maxResults))}&fields=${ISSUE_FIELDS}`
      );
      if (!fallback.ok) return [];
      const fallbackData = (await fallback.json()) as { issues?: JiraIssueRaw[] };
      return fallbackData.issues ?? [];
    }

    const data = (await res.json()) as { issues?: JiraIssueRaw[] };
    return data.issues ?? [];
  } catch {
    return [];
  }
}

export async function listRecentWorkspaceIssues(projectKey?: string, maxResults = 25): Promise<{
  issues: IssueSummaryItem[];
  siteBaseUrl?: string;
  error?: string;
}> {
  const siteBaseUrl = await getSiteBaseUrl();
  const safeProject = projectKey && isValidProjectKey(projectKey) ? projectKey.trim().toUpperCase() : undefined;
  const jql = safeProject
    ? `project = "${safeProject}" ORDER BY updated DESC`
    : 'ORDER BY updated DESC';

  try {
    const rawIssues = await searchRelatedIssuesByJql(jql, maxResults);
    const items: IssueSummaryItem[] = rawIssues.map((issue) => ({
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
    }));
    return { issues: items, siteBaseUrl };
  } catch (err) {
    return {
      issues: [],
      siteBaseUrl,
      error: safeErrorMessage(err, 'Failed to query Jira issues'),
    };
  }
}

export async function createJiraTask(input: CreateTaskInput): Promise<CreateTaskResult> {
  if (input.confirmed !== true) {
    return {
      success: false,
      message: 'Explicit user confirmation is required before creating a Jira issue.',
    };
  }

  if (!isValidProjectKey(input.projectKey)) {
    return {
      success: false,
      message: `Invalid Jira project key: "${sanitizeText(input.projectKey, 30)}"`,
    };
  }

  const projectKey = input.projectKey.trim().toUpperCase();
  const summary = sanitizeText(input.summary, 250);
  const descriptionText = sanitizeText(input.description, 4000);
  const issueTypeName = sanitizeText(input.issueType || 'Task', 60) || 'Task';
  const labels = (input.labels ?? ['ripplemap-remediation'])
    .map((l) => sanitizeText(l, 40).replace(/\s+/g, '-'))
    .filter(Boolean)
    .slice(0, 8);

  if (!summary) {
    return {
      success: false,
      message: 'Issue summary cannot be empty.',
    };
  }

  const body = {
    fields: {
      project: { key: projectKey },
      summary,
      issuetype: { name: issueTypeName },
      labels,
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: descriptionText || 'Created from RippleMap change-impact analysis.',
              },
            ],
          },
        ],
      },
    },
  };

  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      return {
        success: false,
        message: `Jira rejected issue creation (HTTP ${res.status}): ${sanitizeText(errorText, 240)}`,
      };
    }

    const created = (await res.json()) as { id: string; key: string };
    const siteBaseUrl = await getSiteBaseUrl();
    const issueUrl = buildBrowseUrl(siteBaseUrl, created.key);

    let linkCreated = false;
    if (input.parentIssueKey && isValidIssueKey(input.parentIssueKey)) {
      const targetKey = normalizeIssueKey(input.parentIssueKey);
      try {
        const linkRes = await api.asUser().requestJira(route`/rest/api/3/issueLink`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            type: { name: 'Relates' },
            inwardIssue: { key: created.key },
            outwardIssue: { key: targetKey },
          }),
        });
        linkCreated = linkRes.ok;
      } catch {
        linkCreated = false;
      }
    }

    return {
      success: true,
      issueId: created.id,
      issueKey: created.key,
      issueUrl,
      linkCreated,
      message: `Created Jira issue ${created.key}${linkCreated ? ` linked to ${input.parentIssueKey}` : ''}.`,
    };
  } catch (err) {
    return {
      success: false,
      message: `Failed to create Jira issue: ${safeErrorMessage(err)}`,
    };
  }
}

export function extractIssueDescription(issue: JiraIssueRaw): string {
  return extractPlainTextFromAdf(issue.fields.description);
}

export interface JiraVerifiedUser {
  accountId: string;
  displayName: string;
  verifiedIdentity: boolean;
  identityNote?: string;
}

export async function fetchAuthenticatedUser(): Promise<JiraVerifiedUser | null> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/myself`);
    if (!res.ok) return null;
    const data = (await res.json()) as { accountId?: string; displayName?: string };
    if (!data.accountId) return null;
    return {
      accountId: sanitizeText(data.accountId, 120),
      displayName: sanitizeText(data.displayName || data.accountId, 120) || data.accountId,
      verifiedIdentity: true,
    };
  } catch {
    return null;
  }
}

export async function fetchJiraUserByAccountId(accountId: string): Promise<JiraVerifiedUser> {
  const cleanId = sanitizeText(accountId, 120);
  if (!cleanId) {
    return {
      accountId: '',
      displayName: 'Unverified user',
      verifiedIdentity: false,
      identityNote: 'Missing Atlassian accountId.',
    };
  }
  try {
    const res = await api.asUser().requestJira(
      route`/rest/api/3/user?accountId=${cleanId}`
    );
    if (!res.ok) {
      return {
        accountId: cleanId,
        displayName: cleanId,
        verifiedIdentity: false,
        identityNote: `Jira user lookup returned HTTP ${res.status}; display name could not be verified.`,
      };
    }
    const data = (await res.json()) as { accountId?: string; displayName?: string };
    return {
      accountId: sanitizeText(data.accountId || cleanId, 120),
      displayName: sanitizeText(data.displayName || cleanId, 120) || cleanId,
      verifiedIdentity: true,
    };
  } catch (err) {
    return {
      accountId: cleanId,
      displayName: cleanId,
      verifiedIdentity: false,
      identityNote: safeErrorMessage(err, 'Jira user lookup unavailable.'),
    };
  }
}

