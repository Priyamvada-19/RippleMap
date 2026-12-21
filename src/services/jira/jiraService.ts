import api, { route } from '@forge/api';
import type {
  CreateTaskInput,
  CreateTaskResult,
  IntegrationStatus,
  IssueSummaryItem,
  JiraIssueRaw,
  ReleaseProjectOption,
  ReleaseScopeVersion,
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
  versions: Array<{
    id?: string;
    name: string;
    description?: string;
    releaseDate?: string;
    released?: boolean;
    archived?: boolean;
  }>;
}

const ISSUE_FIELDS =
  'summary,description,issuetype,status,priority,resolution,project,assignee,reporter,components,fixVersions,labels,duedate,updated,created,parent,subtasks,issuelinks';

const ISSUE_FIELDS_ARRAY = ISSUE_FIELDS.split(',');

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
      versions?: Array<{
        id?: string;
        name: string;
        description?: string;
        releaseDate?: string;
        released?: boolean;
        archived?: boolean;
      }>;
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
        description: v.description,
        releaseDate: v.releaseDate,
        released: v.released,
        archived: v.archived,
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
  statusCode?: number;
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
      statusCode: res.status,
    };
  } catch {
    return null;
  }
}

export async function fetchJiraUserByAccountId(
  accountId: string,
  authMode: ForgeAuthMode = 'user'
): Promise<JiraVerifiedUser> {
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
    const res = await getJiraClient(authMode).requestJira(
      route`/rest/api/3/user?accountId=${cleanId}`
    );
    if (!res.ok) {
      return {
        accountId: cleanId,
        displayName: cleanId,
        verifiedIdentity: false,
        statusCode: res.status,
        identityNote: `Jira user lookup returned HTTP ${res.status}; display name could not be verified.`,
      };
    }
    const data = (await res.json()) as { accountId?: string; displayName?: string };
    return {
      accountId: sanitizeText(data.accountId || cleanId, 120),
      displayName: sanitizeText(data.displayName || cleanId, 120) || cleanId,
      verifiedIdentity: true,
      statusCode: res.status,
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

export async function fetchJiraProjects(
  authMode: ForgeAuthMode = 'user'
): Promise<{ projects: ReleaseProjectOption[]; error?: string }> {
  const client = getJiraClient(authMode);
  try {
    const res = await client.requestJira(
      route`/rest/api/3/project/search?maxResults=50&orderBy=name&expand=lead`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        values?: Array<{
          id?: string;
          key?: string;
          name?: string;
          lead?: { displayName?: string };
        }>;
      };
      const projects: ReleaseProjectOption[] = (data.values ?? [])
        .filter((p) => Boolean(p.key))
        .map((p) => ({
          id: p.id ? String(p.id) : undefined,
          key: String(p.key).toUpperCase(),
          name: sanitizeText(p.name || p.key, 120),
          leadName: p.lead?.displayName ? sanitizeText(p.lead.displayName, 120) : undefined,
        }));
      return { projects };
    }
    const fallback = await client.requestJira(route`/rest/api/3/project`);
    if (!fallback.ok) {
      return {
        projects: [],
        error: `Jira project lookup returned HTTP ${fallback.status}.`,
      };
    }
    const list = (await fallback.json()) as Array<{
      id?: string;
      key?: string;
      name?: string;
      lead?: { displayName?: string };
    }>;
    return {
      projects: (Array.isArray(list) ? list : [])
        .filter((p) => Boolean(p.key))
        .map((p) => ({
          id: p.id ? String(p.id) : undefined,
          key: String(p.key).toUpperCase(),
          name: sanitizeText(p.name || p.key, 120),
          leadName: p.lead?.displayName ? sanitizeText(p.lead.displayName, 120) : undefined,
        })),
    };
  } catch (err) {
    return {
      projects: [],
      error: safeErrorMessage(err, 'Failed to list Jira projects.'),
    };
  }
}

export async function fetchProjectVersions(
  projectKey: string,
  authMode: ForgeAuthMode = 'user'
): Promise<{ versions: ReleaseScopeVersion[]; projectName?: string; error?: string }> {
  if (!isValidProjectKey(projectKey)) {
    return {
      versions: [],
      error: `Invalid Jira project key: "${sanitizeText(projectKey, 30)}".`,
    };
  }
  const normalizedProject = projectKey.trim().toUpperCase();
  const client = getJiraClient(authMode);
  try {
    const [projectDetails, versionsRes] = await Promise.all([
      fetchProjectDetails(normalizedProject, authMode),
      client.requestJira(route`/rest/api/3/project/${normalizedProject}/versions`),
    ]);

    const projectName = projectDetails?.name || normalizedProject;

    if (versionsRes.ok) {
      const raw = (await versionsRes.json()) as Array<{
        id?: string;
        name?: string;
        description?: string;
        releaseDate?: string;
        released?: boolean;
        archived?: boolean;
      }>;
      const list = Array.isArray(raw) ? raw : [];
      return {
        projectName,
        versions: list
          .filter((v) => Boolean(v.name))
          .map((v) => ({
            id: v.id ? String(v.id) : undefined,
            name: sanitizeText(v.name, 140),
            description: v.description ? sanitizeText(v.description, 400) : undefined,
            releaseDate: v.releaseDate,
            released: Boolean(v.released),
            archived: Boolean(v.archived),
            projectKey: normalizedProject,
            projectName,
          })),
      };
    }

    if (projectDetails && projectDetails.versions.length > 0) {
      return {
        projectName,
        versions: projectDetails.versions.map((v) => ({
          id: v.id,
          name: v.name,
          description: v.description,
          releaseDate: v.releaseDate,
          released: Boolean(v.released),
          archived: Boolean(v.archived),
          projectKey: normalizedProject,
          projectName,
        })),
      };
    }

    return {
      projectName,
      versions: [],
      error:
        versionsRes.status === 404
          ? `Jira project ${normalizedProject} was not found or is inaccessible.`
          : `Jira versions API returned HTTP ${versionsRes.status}.`,
    };
  } catch (err) {
    return {
      versions: [],
      error: safeErrorMessage(err, `Failed to load versions for ${normalizedProject}.`),
    };
  }
}

export async function fetchReleaseScopedIssues(params: {
  projectKey: string;
  releaseName: string;
  maxResults?: number;
  authMode?: ForgeAuthMode;
}): Promise<{
  ok: boolean;
  projectKey: string;
  projectName: string;
  releaseName: string;
  releaseFound: boolean;
  releaseVersion?: ReleaseScopeVersion;
  issues: JiraIssueRaw[];
  siteBaseUrl?: string;
  error?: string;
}> {
  const authMode = params.authMode ?? 'user';
  if (!isValidProjectKey(params.projectKey)) {
    return {
      ok: false,
      projectKey: sanitizeText(params.projectKey, 30),
      projectName: sanitizeText(params.projectKey, 30),
      releaseName: sanitizeText(params.releaseName, 140),
      releaseFound: false,
      issues: [],
      error: `Invalid Jira project key: "${sanitizeText(params.projectKey, 30)}".`,
    };
  }
  const projectKey = params.projectKey.trim().toUpperCase();
  const requestedRelease = sanitizeText(params.releaseName, 140);
  if (!requestedRelease) {
    return {
      ok: false,
      projectKey,
      projectName: projectKey,
      releaseName: '',
      releaseFound: false,
      issues: [],
      error: 'Release / Fix Version name is required.',
    };
  }

  const [siteBaseUrl, versionLookup] = await Promise.all([
    getSiteBaseUrl(authMode),
    fetchProjectVersions(projectKey, authMode),
  ]);

  const projectName = versionLookup.projectName || projectKey;
  if (versionLookup.error && versionLookup.versions.length === 0) {
    return {
      ok: false,
      projectKey,
      projectName,
      releaseName: requestedRelease,
      releaseFound: false,
      issues: [],
      siteBaseUrl,
      error: versionLookup.error,
    };
  }

  const normalizedReq = requestedRelease.toLowerCase();
  const matchedVersion =
    versionLookup.versions.find((v) => v.name.toLowerCase() === normalizedReq) ||
    versionLookup.versions.find((v) => v.id === requestedRelease) ||
    versionLookup.versions.find((v) => v.name.toLowerCase().includes(normalizedReq));

  if (versionLookup.versions.length > 0 && !matchedVersion) {
    return {
      ok: false,
      projectKey,
      projectName,
      releaseName: requestedRelease,
      releaseFound: false,
      issues: [],
      siteBaseUrl,
      error: `Release "${requestedRelease}" was not found in Jira project ${projectKey}. Available versions: ${versionLookup.versions
        .slice(0, 8)
        .map((v) => v.name)
        .join(', ')}.`,
    };
  }

  const canonicalRelease = matchedVersion?.name || requestedRelease;
  const escapedVersion = canonicalRelease.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const jql = `project = "${projectKey}" AND fixVersion = "${escapedVersion}" ORDER BY priority DESC, updated DESC`;
  const limit = Math.min(50, Math.max(1, params.maxResults ?? 40));
  const client = getJiraClient(authMode);

  try {
    let rawIssues: JiraIssueRaw[] = [];
    const res = await client.requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        jql,
        maxResults: limit,
        fields: ISSUE_FIELDS_ARRAY,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { issues?: JiraIssueRaw[] };
      rawIssues = data.issues ?? [];
    } else {
      const fallback = await client.requestJira(
        route`/rest/api/3/search?jql=${jql}&maxResults=${limit}&fields=${ISSUE_FIELDS}`
      );
      if (!fallback.ok) {
        const errText = await fallback.text().catch(() => '');
        return {
          ok: false,
          projectKey,
          projectName,
          releaseName: canonicalRelease,
          releaseFound: Boolean(matchedVersion),
          releaseVersion: matchedVersion,
          issues: [],
          siteBaseUrl,
          error: `Jira search returned HTTP ${fallback.status}: ${sanitizeText(errText, 200)}`,
        };
      }
      const fallbackData = (await fallback.json()) as { issues?: JiraIssueRaw[] };
      rawIssues = fallbackData.issues ?? [];
    }

    // Strict scoping guard: never return issues from unrelated projects or versions
    const scopedIssues = rawIssues.filter((issue) => {
      const issueProj = (issue.fields.project?.key ?? issue.key.split('-')[0]).toUpperCase();
      if (issueProj !== projectKey) return false;
      const fixVers = (issue.fields.fixVersions ?? []).map((v) => v.name.toLowerCase());
      return fixVers.length === 0 || fixVers.includes(canonicalRelease.toLowerCase());
    });

    return {
      ok: true,
      projectKey,
      projectName,
      releaseName: canonicalRelease,
      releaseFound: Boolean(matchedVersion) || scopedIssues.length > 0,
      releaseVersion: matchedVersion,
      issues: scopedIssues,
      siteBaseUrl,
    };
  } catch (err) {
    return {
      ok: false,
      projectKey,
      projectName,
      releaseName: canonicalRelease,
      releaseFound: Boolean(matchedVersion),
      releaseVersion: matchedVersion,
      issues: [],
      siteBaseUrl,
      error: safeErrorMessage(err, `Failed to query issues for release "${canonicalRelease}".`),
    };
  }
}


