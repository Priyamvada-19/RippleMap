import api from '@forge/api';
import type { IntegrationStatus, TeamworkGraphContext } from '../../models/index';
import { safeErrorMessage } from '../../utils/validation';

const TEAMWORK_GRAPH_SCOPES = [
  'read:graph:issue:jira',
  'read:graph:user:atlassian',
  'read:graph:team:atlassian',
  'read:graph:page:confluence',
  'read:graph:goal:atlassian',
  'read:graph:project:atlassian',
  'read:graph:pull-request:external',
];

const QUERY_USER_TEAMS = `
  query RippleMapUserTeams($userId: ID!) {
    atlassianUserInTeams(userId: $userId, first: 15) {
      edges {
        node {
          ... on AtlassianTeam {
            id
            displayName
          }
        }
      }
    }
  }
`;

const QUERY_USER_GOALS_AND_PROJECTS = `
  query RippleMapUserGoalsProjects($userId: ID!) {
    atlassianUserGoalsAndProjects(userId: $userId, first: 15) {
      edges {
        node {
          ... on AtlassianGoal {
            id
            name
            state
            url
          }
          ... on AtlassianProject {
            id
            name
            state
            url
          }
        }
      }
    }
  }
`;

const QUERY_USER_PULL_REQUESTS = `
  query RippleMapUserPullRequests($userId: ID!) {
    atlassianUserPullRequests(userId: $userId, first: 15) {
      edges {
        node {
          ... on PullRequest {
            id
            title
            status
            url
          }
        }
      }
    }
  }
`;

const QUERY_TEAM_MEMBERS = `
  query RippleMapTeamMembers($teamAri: ID!) {
    atlassianTeamMembers(teamAri: $teamAri, first: 20) {
      edges {
        node {
          ... on AtlassianUser {
            id
            name
          }
        }
      }
    }
  }
`;

interface GraphResponse<T> {
  ok: boolean;
  httpStatus?: number;
  data?: T;
  errorMessage?: string;
}

async function runCuratedQuery<T>(
  query: string,
  variables: Record<string, unknown>,
  authMode: 'user' | 'app' = 'user'
): Promise<GraphResponse<T>> {
  try {
    const baseCaller = authMode === 'app' ? api.asApp() : api.asUser();
    const caller = baseCaller as unknown as {
      requestTeamworkGraph?: (q: string, vars?: Record<string, unknown>) => Promise<Response>;
    };
    if (typeof caller.requestTeamworkGraph !== 'function') {
      return {
        ok: false,
        errorMessage: 'Teamwork Graph client method is not available in this runtime.',
      };
    }

    const res = await caller.requestTeamworkGraph(query, variables);
    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        errorMessage: `Teamwork Graph returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as { data?: T; errors?: Array<{ message?: string }> };
    if (json.errors && json.errors.length > 0 && !json.data) {
      return {
        ok: false,
        httpStatus: res.status,
        errorMessage: json.errors.map((e) => e.message).filter(Boolean).join('; '),
      };
    }

    return {
      ok: true,
      httpStatus: res.status,
      data: json.data,
      errorMessage:
        json.errors && json.errors.length > 0
          ? json.errors.map((e) => e.message).filter(Boolean).join('; ')
          : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage: safeErrorMessage(err, 'Teamwork Graph request failed'),
    };
  }
}

function toUserAri(accountId: string): string {
  if (accountId.startsWith('ari:')) return accountId;
  return `ari:cloud:identity::user/${accountId}`;
}

export async function checkTeamworkGraphHealth(accountId?: string): Promise<IntegrationStatus> {
  const checkedAt = new Date().toISOString();
  if (!accountId) {
    return {
      id: 'teamwork_graph',
      name: 'Atlassian Teamwork Graph API',
      status: 'unavailable',
      detail: 'No authenticated user accountId available in current context.',
      lastCheckedAt: checkedAt,
      scopesRequired: TEAMWORK_GRAPH_SCOPES,
    };
  }

  const probe = await runCuratedQuery<unknown>(QUERY_USER_TEAMS, {
    userId: toUserAri(accountId),
  });

  if (probe.ok) {
    return {
      id: 'teamwork_graph',
      name: 'Atlassian Teamwork Graph API',
      status: 'connected',
      detail: 'Curated Teamwork Graph queries are responding for the active user.',
      lastCheckedAt: checkedAt,
      scopesRequired: TEAMWORK_GRAPH_SCOPES,
    };
  }

  if (probe.httpStatus === 401 || probe.httpStatus === 403) {
    return {
      id: 'teamwork_graph',
      name: 'Atlassian Teamwork Graph API',
      status: 'awaiting_authorization',
      detail: `Teamwork Graph scopes require site admin/user consent (${probe.errorMessage}).`,
      lastCheckedAt: checkedAt,
      scopesRequired: TEAMWORK_GRAPH_SCOPES,
    };
  }

  return {
    id: 'teamwork_graph',
    name: 'Atlassian Teamwork Graph API',
    status: 'unavailable',
    detail: probe.errorMessage || 'Teamwork Graph Preview API is unavailable in this workspace.',
    lastCheckedAt: checkedAt,
    scopesRequired: TEAMWORK_GRAPH_SCOPES,
  };
}

export async function fetchTeamworkGraphContext(params: {
  accountIds: string[];
  cloudId?: string;
  authMode?: 'user' | 'app';
}): Promise<TeamworkGraphContext> {
  const authMode = params.authMode ?? 'user';
  const checkedAt = new Date().toISOString();
  const uniqueAccounts = Array.from(new Set(params.accountIds.filter(Boolean))).slice(0, 3);

  if (uniqueAccounts.length === 0) {
    return {
      status: {
        id: 'teamwork_graph',
        name: 'Atlassian Teamwork Graph API',
        status: 'unavailable',
        detail: 'No Jira user account IDs found on the issue to traverse Teamwork Graph.',
        lastCheckedAt: checkedAt,
        scopesRequired: TEAMWORK_GRAPH_SCOPES,
      },
      teams: [],
      goals: [],
      projects: [],
      pullRequests: [],
    };
  }

  const candidateAccounts = uniqueAccounts.slice(0, 2);
  const perUserQueries = await Promise.all(
    candidateAccounts.map(async (accountId) => {
      const userId = toUserAri(accountId);
      const [teamsRes, goalsProjectsRes, prsRes] = await Promise.all([
        runCuratedQuery<{
          atlassianUserInTeams?: { edges?: Array<{ node?: { id?: string; displayName?: string } }> };
        }>(QUERY_USER_TEAMS, { userId }, authMode),
        runCuratedQuery<{
          atlassianUserGoalsAndProjects?: {
            edges?: Array<{ node?: { id?: string; name?: string; state?: string; url?: string } }>;
          };
        }>(QUERY_USER_GOALS_AND_PROJECTS, { userId }, authMode),
        runCuratedQuery<{
          atlassianUserPullRequests?: {
            edges?: Array<{ node?: { id?: string; title?: string; status?: string; url?: string } }>;
          };
        }>(QUERY_USER_PULL_REQUESTS, { userId }, authMode),
      ]);
      return { teamsRes, goalsProjectsRes, prsRes };
    })
  );

  const anySuccess = perUserQueries.some(
    (q) => q.teamsRes.ok || q.goalsProjectsRes.ok || q.prsRes.ok
  );
  const anyAuthBlock = perUserQueries.some(
    (q) =>
      q.teamsRes.httpStatus === 401 ||
      q.teamsRes.httpStatus === 403 ||
      q.goalsProjectsRes.httpStatus === 401 ||
      q.goalsProjectsRes.httpStatus === 403 ||
      q.prsRes.httpStatus === 401 ||
      q.prsRes.httpStatus === 403
  );

  if (!anySuccess) {
    const firstErr = perUserQueries
      .flatMap((q) => [q.teamsRes.errorMessage, q.goalsProjectsRes.errorMessage, q.prsRes.errorMessage])
      .find(Boolean);
    return {
      status: {
        id: 'teamwork_graph',
        name: 'Atlassian Teamwork Graph API',
        status: anyAuthBlock ? 'awaiting_authorization' : 'unavailable',
        detail:
          firstErr ||
          'Teamwork Graph unavailable; falling back to verified Jira relationships.',
        lastCheckedAt: checkedAt,
        scopesRequired: TEAMWORK_GRAPH_SCOPES,
      },
      teams: [],
      goals: [],
      projects: [],
      pullRequests: [],
    };
  }

  const rawTeamsMap = new Map<string, { id: string; displayName?: string }>();
  for (const q of perUserQueries) {
    for (const edge of q.teamsRes.data?.atlassianUserInTeams?.edges ?? []) {
      const node = edge.node;
      if (node?.id && !rawTeamsMap.has(node.id)) {
        rawTeamsMap.set(node.id, { id: node.id, displayName: node.displayName });
      }
    }
  }
  const rawTeams = Array.from(rawTeamsMap.values());

  const teams: TeamworkGraphContext['teams'] = [];
  for (const t of rawTeams.slice(0, 6)) {
    const membersRes = await runCuratedQuery<{
      atlassianTeamMembers?: { edges?: Array<{ node?: { id?: string; name?: string } }> };
    }>(QUERY_TEAM_MEMBERS, { teamAri: t.id }, authMode);
    const memberNames = (membersRes.data?.atlassianTeamMembers?.edges ?? [])
      .map((e) => e.node?.name)
      .filter((n): n is string => Boolean(n));

    teams.push({
      id: t.id,
      name: t.displayName || 'Atlassian Team',
      membersCount: memberNames.length || undefined,
      memberNames: memberNames.length > 0 ? memberNames : undefined,
    });
  }

  const goalsMap = new Map<string, TeamworkGraphContext['goals'][number]>();
  const projectsMap = new Map<string, TeamworkGraphContext['projects'][number]>();
  for (const q of perUserQueries) {
    for (const edge of q.goalsProjectsRes.data?.atlassianUserGoalsAndProjects?.edges ?? []) {
      const node = edge.node;
      if (!node?.id || !node?.name) continue;
      if (node.id.includes(':goal/') || node.id.toLowerCase().includes('goal')) {
        if (!goalsMap.has(node.id)) {
          goalsMap.set(node.id, {
            id: node.id,
            title: node.name,
            status: node.state,
            url: node.url,
          });
        }
      } else if (!projectsMap.has(node.id)) {
        projectsMap.set(node.id, {
          id: node.id,
          title: node.name,
          status: node.state,
          url: node.url,
        });
      }
    }
  }
  const goals = Array.from(goalsMap.values());
  const projects = Array.from(projectsMap.values());

  const prsMap = new Map<string, TeamworkGraphContext['pullRequests'][number]>();
  for (const q of perUserQueries) {
    for (const edge of q.prsRes.data?.atlassianUserPullRequests?.edges ?? []) {
      const pr = edge.node;
      if (pr?.id && !prsMap.has(pr.id)) {
        prsMap.set(pr.id, {
          id: pr.id,
          title: pr.title || 'Pull Request',
          status: pr.status,
          url: pr.url,
        });
      }
    }
  }
  const pullRequests = Array.from(prsMap.values());

  const allThreeSucceeded = perUserQueries.every(
    (q) =>
      q.teamsRes.ok &&
      !q.teamsRes.errorMessage &&
      q.goalsProjectsRes.ok &&
      !q.goalsProjectsRes.errorMessage &&
      q.prsRes.ok &&
      !q.prsRes.errorMessage
  );

  return {
    status: {
      id: 'teamwork_graph',
      name: 'Atlassian Teamwork Graph API',
      status: allThreeSucceeded ? 'connected' : 'partial',
      detail: allThreeSucceeded
        ? `Retrieved ${teams.length} team(s), ${goals.length} goal(s), ${projects.length} project(s), and ${pullRequests.length} pull request(s).`
        : 'Partial Teamwork Graph access; some curated queries were omitted due to missing granular scopes or product access.',
      lastCheckedAt: checkedAt,
      scopesRequired: TEAMWORK_GRAPH_SCOPES,
    },
    teams,
    goals,
    projects,
    pullRequests,
  };
}
