import { describe, expect, it } from 'vitest';
import type { JiraIssueRaw } from '../../src/models/index';
import { buildImpactAnalysisFromData } from '../../src/services/impact-engine/impactEngine';
import { DEFAULT_SETTINGS } from '../../src/utils/validation';

function makeIssue(overrides: Partial<JiraIssueRaw> & { key: string; summary: string }): JiraIssueRaw {
  return {
    id: overrides.id ?? overrides.key,
    key: overrides.key,
    fields: {
      summary: overrides.summary,
      issuetype: { name: 'Story' },
      status: { name: 'In Progress' },
      priority: { name: 'High' },
      project: { key: overrides.key.split('-')[0], name: `${overrides.key.split('-')[0]} Project` },
      assignee: { accountId: `acc-${overrides.key}`, displayName: `Owner ${overrides.key}` },
      components: [{ name: 'payment-auth' }],
      fixVersions: [{ name: '2026.12' }],
      labels: ['auth'],
      updated: '2026-12-06T12:00:00Z',
      created: '2026-12-01T10:00:00Z',
      ...(overrides.fields ?? {}),
    },
  };
}

describe('Impact Engine — Dependency Graph & Tiers', () => {
  it('constructs verified direct, indirect (2nd-hop), and unverified inferred nodes cleanly', () => {
    const chk218 = makeIssue({ key: 'CHK-218', summary: 'Checkout 3DS retry' });
    const plat89 = makeIssue({ key: 'PLAT-89', summary: 'Gateway JWT validator' });
    const auth42 = makeIssue({
      key: 'AUTH-42',
      summary: 'Rotate HMAC keys',
      fields: {
        summary: 'Rotate HMAC keys',
        issuelinks: [
          {
            id: 'link-2hop',
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            outwardIssue: plat89,
          },
        ],
      },
    });

    const rootIssue = makeIssue({
      key: 'PAY-104',
      summary: 'Update payment authentication flow',
      fields: {
        summary: 'Update payment authentication flow',
        priority: { name: 'Highest' },
        components: [{ name: 'payment-auth' }],
        fixVersions: [{ name: '2026.12' }],
        labels: ['auth', 'payment'],
        issuelinks: [
          {
            id: 'link-1',
            type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
            outwardIssue: chk218,
          },
          {
            id: 'link-2',
            type: { name: 'Depends', inward: 'is depended on by', outward: 'depends on' },
            outwardIssue: auth42,
          },
        ],
      },
    });

    const inferredSibling = makeIssue({
      key: 'PAY-119',
      summary: 'Refund webhook signature check',
    });

    const analysis = buildImpactAnalysisFromData(
      {
        mode: 'live',
        rootIssue,
        secondaryIssues: [chk218, auth42],
        sameComponentOrVersionIssues: [inferredSibling],
        confluencePages: [
          {
            id: 'doc-1',
            title: 'Payment Auth API v3 Spec',
            spaceKey: 'ENG',
            url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/1',
            ownerName: 'Maya Lin',
          },
        ],
        confluenceStatus: {
          id: 'confluence',
          name: 'Confluence',
          status: 'connected',
          detail: 'Connected',
          lastCheckedAt: '2026-12-06T12:00:00Z',
          scopesRequired: [],
        },
        teamworkGraph: {
          status: {
            id: 'teamwork_graph',
            name: 'Teamwork Graph',
            status: 'connected',
            detail: 'Connected',
            lastCheckedAt: '2026-12-06T12:00:00Z',
            scopesRequired: [],
          },
          teams: [{ id: 'ari:team/1', name: 'Security Engineering', membersCount: 5, memberNames: ['Arjun'] }],
          goals: [{ id: 'ari:goal/1', title: '99.98% Checkout Reliability', status: 'ON_TRACK' }],
          projects: [],
          pullRequests: [{ id: 'pr-1', title: 'PR #412: oauth2 rotation', status: 'OPEN' }],
        },
        jiraStatus: {
          id: 'jira',
          name: 'Jira',
          status: 'connected',
          detail: 'Connected',
          lastCheckedAt: '2026-12-06T12:00:00Z',
          scopesRequired: [],
        },
        siteBaseUrl: 'https://example.atlassian.net',
        nowIso: '2026-12-06T18:00:00Z',
      },
      DEFAULT_SETTINGS
    );

    const chkNode = analysis.nodes.find((n) => n.key === 'CHK-218');
    const platNode = analysis.nodes.find((n) => n.key === 'PLAT-89');
    const inferredNode = analysis.nodes.find((n) => n.key === 'PAY-119');
    const docNode = analysis.nodes.find((n) => n.entityType === 'confluence_page');
    const goalNode = analysis.nodes.find((n) => n.entityType === 'goal');
    const prNode = analysis.nodes.find((n) => n.entityType === 'pull_request');

    expect(chkNode?.tier).toBe('direct');
    expect(chkNode?.verified).toBe(true);

    expect(platNode?.tier).toBe('indirect');
    expect(platNode?.verified).toBe(true);

    expect(inferredNode?.tier).toBe('inferred');
    expect(inferredNode?.verified).toBe(false);

    expect(docNode?.sourceSystem).toBe('confluence');
    expect(goalNode?.sourceSystem).toBe('teamwork_graph');
    expect(prNode?.sourceSystem).toBe('teamwork_graph');

    const inferredEdge = analysis.edges.find((e) => e.target === 'issue:PAY-119');
    expect(inferredEdge?.verified).toBe(false);
    expect(inferredEdge?.tier).toBe('inferred');

    expect(analysis.fourQuestions.whatAffected).toContain('CHK-218');
  });
});
