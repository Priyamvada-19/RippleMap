import { describe, expect, it, vi } from 'vitest';
import type { JiraIssueRaw } from '../../src/models/index';
import { buildImpactAnalysisFromData } from '../../src/services/impact-engine/impactEngine';
import { DEFAULT_SETTINGS } from '../../src/utils/validation';

vi.mock('@forge/api', () => {
  const mockRequestJira = vi.fn(async (routeObj: unknown, init?: { method?: string }) => {
    const routeStr = String(routeObj);
    if (init?.method === 'POST' && routeStr.includes('/rest/api/3/issueLink')) {
      return new Response('{}', { status: 201 });
    }
    if (init?.method === 'POST' && routeStr.includes('/rest/api/3/issue')) {
      return new Response(JSON.stringify({ id: '10999', key: 'AUTH-99' }), { status: 201 });
    }
    if (routeStr.includes('/rest/api/3/serverInfo')) {
      return new Response(JSON.stringify({ baseUrl: 'https://ripplemap-demo.atlassian.net' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  });

  return {
    default: {
      asUser: () => ({
        requestJira: mockRequestJira,
      }),
    },
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, s, i) => acc + s + (values[i] !== undefined ? String(values[i]) : ''), ''),
  };
});

import { handleCreateTask } from '../../src/resolvers/ripplemapResolver';

describe('End-to-End Scenario: PAY-104 Analysis & Confirmed Jira Task Creation', () => {
  it('analyzes PAY-104 with graceful fallback when Teamwork Graph & Confluence are unavailable, then creates a confirmed Jira task', async () => {
    const rootIssue: JiraIssueRaw = {
      id: '104',
      key: 'PAY-104',
      fields: {
        summary: 'Update payment authentication flow',
        issuetype: { name: 'Story' },
        status: { name: 'In Progress' },
        priority: { name: 'Highest' },
        project: { key: 'PAYMENTS', name: 'Payments Core' },
        assignee: { accountId: 'acc-maya', displayName: 'Maya Lin' },
        components: [{ name: 'payment-auth-gateway' }],
        fixVersions: [{ name: '2026.12' }],
        labels: ['auth', 'payment'],
        duedate: '2026-12-09',
        updated: '2026-12-06T16:00:00Z',
        created: '2026-11-28T09:00:00Z',
        issuelinks: [
          {
            id: 'l-1',
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            outwardIssue: {
              id: '218',
              key: 'CHK-218',
              fields: {
                summary: 'Checkout 3DS retry handling',
                status: { name: 'To Do' },
                priority: { name: 'High' },
                project: { key: 'CHECKOUT', name: 'Checkout' },
                updated: '2026-11-10T10:00:00Z',
              },
            },
          },
          {
            id: 'l-2',
            type: { name: 'Depends', inward: 'is depended on by', outward: 'depends on' },
            outwardIssue: {
              id: '42',
              key: 'AUTH-42',
              fields: {
                summary: 'Rotate HMAC signing keys',
                status: { name: 'In Review' },
                priority: { name: 'High' },
                project: { key: 'AUTH', name: 'Identity & Auth' },
                updated: '2026-12-05T10:00:00Z',
              },
            },
          },
        ],
      },
    };

    const analysis = buildImpactAnalysisFromData(
      {
        mode: 'live',
        rootIssue,
        secondaryIssues: [],
        sameComponentOrVersionIssues: [],
        confluencePages: [],
        confluenceStatus: {
          id: 'confluence',
          name: 'Confluence',
          status: 'unavailable',
          detail: 'Confluence not installed',
          lastCheckedAt: '2026-12-06T18:00:00Z',
          scopesRequired: [],
        },
        teamworkGraph: {
          status: {
            id: 'teamwork_graph',
            name: 'Teamwork Graph',
            status: 'awaiting_authorization',
            detail: 'Consent required',
            lastCheckedAt: '2026-12-06T18:00:00Z',
            scopesRequired: [],
          },
          teams: [],
          goals: [],
          projects: [],
          pullRequests: [],
        },
        jiraStatus: {
          id: 'jira',
          name: 'Jira',
          status: 'connected',
          detail: 'Connected',
          lastCheckedAt: '2026-12-06T18:00:00Z',
          scopesRequired: [],
        },
        siteBaseUrl: 'https://ripplemap-demo.atlassian.net',
        nowIso: '2026-12-06T18:00:00Z',
      },
      DEFAULT_SETTINGS
    );

    expect(analysis.risk.overallScore).toBeGreaterThanOrEqual(60);
    expect(analysis.risk.missingEvidenceNotes.length).toBeGreaterThan(0);
    expect(analysis.recommendations.length).toBeGreaterThan(0);

    const secRec = analysis.recommendations.find((r) => r.category === 'security_review');
    expect(secRec?.suggestedTask).toBeDefined();

    const createRes = await handleCreateTask(
      {
        projectKey: 'AUTH',
        summary: secRec!.suggestedTask!.summary,
        description: secRec!.suggestedTask!.description,
        parentIssueKey: 'PAY-104',
        confirmed: true,
      },
      { accountId: 'acc-maya' }
    );

    expect(createRes.ok).toBe(true);
    expect(createRes.data?.issueKey).toBe('AUTH-99');
    expect(createRes.data?.linkCreated).toBe(true);
    expect(createRes.data?.issueUrl).toBe('https://ripplemap-demo.atlassian.net/browse/AUTH-99');
  });
});
