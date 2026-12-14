import { afterEach, describe, expect, it, vi } from 'vitest';

const mockKvsStore = new Map<string, unknown>();

vi.mock('@forge/kvs', () => ({
  WhereConditions: {
    beginsWith: (prefix: string) => ({ prefix }),
  },
  kvs: {
    get: vi.fn(async (key: string) => mockKvsStore.get(key)),
    set: vi.fn(async (key: string, value: unknown) => {
      mockKvsStore.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      mockKvsStore.delete(key);
    }),
    query: () => ({
      where: (_field: string, cond: { prefix: string }) => ({
        limit: () => ({
          getMany: async () => ({
            results: Array.from(mockKvsStore.keys())
              .filter((k) => k.startsWith(cond.prefix))
              .map((key) => ({ key })),
          }),
        }),
      }),
    }),
  },
}));

const mockRequestConfluence = vi.fn();
const mockRequestTeamworkGraph = vi.fn();

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestConfluence: mockRequestConfluence,
      requestTeamworkGraph: mockRequestTeamworkGraph,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (values[i] !== undefined ? String(values[i]) : ''), ''),
}));

import { searchRelatedConfluenceDocs } from '../../src/services/confluence/confluenceService';
import { fetchTeamworkGraphContext } from '../../src/services/teamwork-graph/teamworkGraphService';
import {
  clearLiveCache,
  getCachedAnalysis,
  saveAnalysis,
} from '../../src/storage/kvsStore';
import type { ImpactAnalysis } from '../../src/models/index';

describe('Audit Regression Tests — KVS, Confluence, Teamwork Graph', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__forge_runtime__;
    mockKvsStore.clear();
    mockRequestConfluence.mockReset();
    mockRequestTeamworkGraph.mockReset();
  });

  it('detects Forge runtime via global.__forge_runtime__ and clears cached analyses in clearLiveCache()', async () => {
    (globalThis as Record<string, unknown>).__forge_runtime__ = { appContext: { appId: 'test' } };

    const sampleAnalysis = {
      analysisId: 'a-1',
      analyzedAt: '2026-12-10T00:00:00Z',
      mode: 'live',
      rootIssue: {
        id: '104',
        key: 'PAY-104',
        summary: 'Test',
        description: '',
        issueType: 'Story',
        status: 'In Progress',
        priority: 'High',
        projectKey: 'PAYMENTS',
        projectName: 'Payments',
        components: [],
        fixVersions: [],
        labels: [],
        updatedAt: '2026-12-10T00:00:00Z',
        createdAt: '2026-12-01T00:00:00Z',
      },
      nodes: [],
      edges: [],
      teams: [],
      risk: {
        overallScore: 50,
        riskLevel: 'Medium',
        confidenceScore: 70,
        confidenceLevel: 'High',
        confidenceReason: 'Test',
        summary: 'Test',
        factors: [],
        missingEvidenceNotes: [],
        classificationNotice: 'App-defined',
      },
      recommendations: [],
      evidence: [],
      integrations: [],
      fourQuestions: { whatAffected: '', whyAffected: '', whoNeedsToKnow: '', whatNext: '' },
      stats: {
        directCount: 0,
        indirectCount: 0,
        inferredCount: 0,
        verifiedCount: 0,
        affectedTeamsCount: 0,
        documentationCount: 0,
        pullRequestCount: 0,
        goalCount: 0,
      },
    } satisfies ImpactAnalysis;

    await saveAnalysis(sampleAnalysis);
    expect(mockKvsStore.has('ripplemap:analysis:PAY-104')).toBe(true);
    expect(await getCachedAnalysis('PAY-104')).toBeDefined();

    await clearLiveCache();
    expect(mockKvsStore.has('ripplemap:analysis:PAY-104')).toBe(false);
    expect(await getCachedAnalysis('PAY-104')).toBeUndefined();
  });

  it('never generates undefined/wiki URLs when Confluence base URL is omitted and handles 403 safely', async () => {
    mockRequestConfluence.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          results: [
            {
              title: 'Auth Runbook',
              content: { id: '42', title: 'Auth Runbook', _links: { webui: '/spaces/ENG/pages/42' } },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const okResult = await searchRelatedConfluenceDocs({
      issueKey: 'PAY-104',
      summary: 'Payment auth',
      components: ['auth'],
      labels: [],
    });
    expect(okResult.status.status).toBe('connected');
    expect(okResult.pages[0].url).toBeUndefined();

    mockRequestConfluence.mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));
    const deniedResult = await searchRelatedConfluenceDocs({
      issueKey: 'PAY-104',
      summary: 'Payment auth',
      components: ['auth'],
      labels: [],
    });
    expect(deniedResult.status.status).toBe('awaiting_authorization');
    expect(deniedResult.pages).toEqual([]);
  });

  it('aggregates Teamwork Graph data across assignee & reporter and handles partial errors & 403 PRs', async () => {
    mockRequestTeamworkGraph.mockImplementation(async (query: string, vars: Record<string, string>) => {
      if (query.includes('atlassianUserInTeams')) {
        if (vars.userId.endsWith('acc-1')) {
          return new Response(
            JSON.stringify({
              data: { atlassianUserInTeams: { edges: [{ node: { id: 'ari:team/1', displayName: 'Payments' } }] } },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ data: { atlassianUserInTeams: { edges: [] } } }), { status: 200 });
      }
      if (query.includes('atlassianTeamMembers')) {
        return new Response(
          JSON.stringify({
            data: { atlassianTeamMembers: { edges: [{ node: { id: 'u1', name: 'Maya Lin' } }] } },
          }),
          { status: 200 }
        );
      }
      if (query.includes('atlassianUserGoalsAndProjects')) {
        return new Response(
          JSON.stringify({
            data: {
              atlassianUserGoalsAndProjects: {
                edges: [{ node: { id: 'ari:cloud:townsquare::goal/g1', name: 'Checkout SLA', state: 'ON_TRACK' } }],
              },
            },
            errors: [{ message: 'Partial project scope missing' }],
          }),
          { status: 200 }
        );
      }
      if (query.includes('atlassianUserPullRequests')) {
        return new Response('Forbidden', { status: 403 });
      }
      return new Response('{}', { status: 404 });
    });

    const ctx = await fetchTeamworkGraphContext({ accountIds: ['acc-1', 'acc-2'] });
    expect(ctx.status.status).toBe('partial');
    expect(ctx.teams).toHaveLength(1);
    expect(ctx.teams[0].name).toBe('Payments');
    expect(ctx.teams[0].memberNames).toEqual(['Maya Lin']);
    expect(ctx.goals).toHaveLength(1);
    expect(ctx.pullRequests).toEqual([]);
  });
});
