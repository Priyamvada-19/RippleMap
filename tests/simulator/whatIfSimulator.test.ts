import { describe, expect, it, vi } from 'vitest';
import type { ImpactAnalysis, JiraIssueRaw, SavedWhatIfScenario } from '../../src/models/index';
import { simulateWhatIfFromBaseline } from '../../src/services/simulator/whatIfCore';
import { buildImpactAnalysisFromData } from '../../src/services/impact-engine/impactEngine';
import { DEFAULT_SETTINGS } from '../../src/utils/validation';

vi.mock('@forge/kvs', () => {
  const store = new Map<string, unknown>();
  return {
    kvs: {
      get: vi.fn(async (key: string) => store.get(key)),
      set: vi.fn(async (key: string, val: unknown) => {
        store.set(key, val);
      }),
    },
  };
});

vi.mock('@forge/api', () => {
  const mockRequestJira = vi.fn(async (routeObj: unknown) => {
    const routeStr = String(routeObj);
    if (routeStr.includes('/rest/api/3/serverInfo')) {
      return new Response(JSON.stringify({ baseUrl: 'https://ripplemap-live.atlassian.net' }), { status: 200 });
    }
    if (routeStr.includes('/rest/api/3/issue/PAY-104')) {
      return new Response(
        JSON.stringify({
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
            duedate: '2026-12-10',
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
            ],
          },
        }),
        { status: 200 }
      );
    }
    if (routeStr.includes('/rest/api/3/search/jql')) {
      return new Response(JSON.stringify({ issues: [] }), { status: 200 });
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

import { handleRunWhatIfSimulation } from '../../src/resolvers/ripplemapResolver';
import {
  deleteWhatIfScenario,
  getActivityLog,
  getAnalysisHistory,
  getSavedScenarios,
  saveWhatIfScenario,
} from '../../src/storage/kvsStore';

function makeBaselineFixture(): ImpactAnalysis {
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
      fixVersions: [{ name: '2026.12-Release-1' }],
      labels: ['auth', 'payment'],
      duedate: '2026-12-10',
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

  return buildImpactAnalysisFromData(
    {
      mode: 'live',
      rootIssue,
      secondaryIssues: [],
      sameComponentOrVersionIssues: [],
      confluencePages: [
        {
          id: 'doc-881',
          title: 'Payment Auth Gateway API v3 Spec',
          spaceKey: 'PAY',
          excerpt: 'OAuth2 token contract',
          lastModified: '2026-09-18T10:00:00Z',
        },
      ],
      confluenceStatus: {
        id: 'confluence',
        name: 'Confluence',
        status: 'connected',
        detail: 'Connected',
        lastCheckedAt: '2026-12-06T18:00:00Z',
        scopesRequired: [],
      },
      teamworkGraph: {
        status: {
          id: 'teamwork_graph',
          name: 'Teamwork Graph',
          status: 'connected',
          detail: 'Connected',
          lastCheckedAt: '2026-12-06T18:00:00Z',
          scopesRequired: [],
        },
        teams: [
          { id: 'team:backend', name: 'Backend Engineering' },
          { id: 'team:security', name: 'Security Engineering' },
        ],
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
      siteBaseUrl: 'https://ripplemap-live.atlassian.net',
      nowIso: '2026-12-06T18:00:00Z',
    },
    DEFAULT_SETTINGS
  );
}

describe('What-if Impact Simulator Core Engine & Guardrails', () => {
  it('reuses riskEngine and responds deterministically to scope, severity, and changeType', () => {
    const baseline = makeBaselineFixture();

    const lowIsolated = simulateWhatIfFromBaseline(
      baseline,
      {
        name: 'Low isolated config toggle',
        changeType: 'configuration_change',
        changeScope: 'isolated',
        estimatedSeverity: 'Low',
        affectedComponent: 'payment-auth-gateway',
        proposedRelease: '',
      },
      DEFAULT_SETTINGS,
      { nowIso: '2026-12-06T18:35:00Z' }
    );

    const critOrgWide = simulateWhatIfFromBaseline(
      baseline,
      {
        name: 'Critical org-wide service replacement',
        changeType: 'service_replacement',
        changeScope: 'org_wide',
        estimatedSeverity: 'Critical',
        affectedComponent: 'oauth2-token-broker-v2',
        proposedRelease: '2026.12-Release-1',
      },
      DEFAULT_SETTINGS,
      { nowIso: '2026-12-06T18:35:00Z' }
    );

    expect(critOrgWide.comparison.simulatedScore).toBeGreaterThan(
      lowIsolated.comparison.simulatedScore
    );
    expect(critOrgWide.comparison.factorDeltas).toHaveLength(6);
    expect(lowIsolated.comparison.factorDeltas.some((f) => f.changed)).toBe(true);
    expect(critOrgWide.simulatedAnalysis.recommendations.length).toBeGreaterThan(0);
    expect(critOrgWide.isSimulation).toBe(true);
  });

  it('clearly separates verified organizational facts, inferred signals, and hypothetical assumptions', () => {
    const baseline = makeBaselineFixture();

    const extraIssue: JiraIssueRaw = {
      id: '901',
      key: 'BILL-901',
      fields: {
        summary: 'Billing webhook signature check',
        status: { name: 'In Progress' },
        priority: { name: 'High' },
        project: { key: 'BILLING', name: 'Billing' },
        components: [{ name: 'oauth2-token-broker-v2' }],
        fixVersions: [],
        updated: '2026-12-05T10:00:00Z',
      },
    };

    const result = simulateWhatIfFromBaseline(
      baseline,
      {
        name: 'Auth broker migration',
        changeType: 'authentication_change',
        changeScope: 'cross_project',
        estimatedSeverity: 'High',
        affectedComponent: 'oauth2-token-broker-v2',
        proposedRelease: '2026.12-Release-1',
      },
      DEFAULT_SETTINGS,
      {
        extraRealIssues: [extraIssue],
        siteBaseUrl: 'https://ripplemap-live.atlassian.net',
        nowIso: '2026-12-06T18:35:00Z',
      }
    );

    const hypNode = result.simulatedAnalysis.nodes.find(
      (n) => n.simulationStatus === 'hypothetical'
    );
    expect(hypNode).toBeDefined();
    expect(hypNode?.verified).toBe(false);

    const hypEvidence = result.simulatedAnalysis.evidence.find((e) => e.isHypothetical);
    expect(hypEvidence).toBeDefined();
    expect(hypEvidence?.verified).toBe(false);

    const inferredRealNode = result.simulatedAnalysis.nodes.find((n) => n.key === 'BILL-901');
    expect(inferredRealNode).toBeDefined();
    expect(inferredRealNode?.verified).toBe(false);
    expect(inferredRealNode?.tier).toBe('inferred');
    expect(inferredRealNode?.simulationStatus).toBe('newly_exposed');

    // Verified baseline node CHK-218 remains verified
    const verifiedNode = result.simulatedAnalysis.nodes.find((n) => n.key === 'CHK-218');
    expect(verifiedNode?.verified).toBe(true);
  });

  it('runs resolver simulation strictly read-only without mutating history or activity logs, and rejects persisting demo scenarios', async () => {
    const res = await handleRunWhatIfSimulation(
      {
        startingPointType: 'issue',
        issueKey: 'PAY-104',
        changeType: 'authentication_change',
        changeScope: 'cross_project',
        estimatedSeverity: 'Critical',
        affectedComponent: 'payment-auth-gateway',
        changeDescription: 'Simulate short-lived OAuth2 token rotation rollout.',
      },
      { cloudId: 'cloud-123' }
    );

    expect(res.ok).toBe(true);
    expect(res.data?.baselineAnalysis.rootIssue.key).toBe('PAY-104');
    expect(res.data?.isSimulation).toBe(true);

    // Must not pollute live review history or activity feed
    const history = await getAnalysisHistory();
    const activity = await getActivityLog();
    expect(history).toHaveLength(0);
    expect(activity).toHaveLength(0);

    // Must ignore/never persist demo scenarios in live KVS storage
    const demoScenario: SavedWhatIfScenario = {
      scenarioId: 'demo-test-1',
      name: '[DEMO] Scenario',
      savedAt: '2026-12-06T18:35:00Z',
      mode: 'demo',
      scenario: res.data!.scenario,
      summary: {
        issueKey: 'PAY-104',
        baselineScore: res.data!.comparison.baselineScore,
        simulatedScore: res.data!.comparison.simulatedScore,
        riskDelta: res.data!.comparison.riskDelta,
        simulatedRiskLevel: res.data!.comparison.simulatedRiskLevel,
        confidenceLevel: res.data!.comparison.simulatedConfidenceLevel,
        affectedTeamsCount: res.data!.simulatedAnalysis.stats.affectedTeamsCount,
        newlyAffectedCount: res.data!.comparison.newlyAffectedEntities.length,
      },
    };
    const afterDemoAttempt = await saveWhatIfScenario(demoScenario);
    expect(afterDemoAttempt).toEqual([]);
    expect(await getSavedScenarios()).toEqual([]);

    // Live scenarios can be saved and deleted cleanly
    const liveSaved = await saveWhatIfScenario({ ...demoScenario, mode: 'live', scenarioId: 'live-test-1', name: 'Live Auth Sim' });
    expect(liveSaved).toHaveLength(1);
    expect(liveSaved[0].scenarioId).toBe('live-test-1');
    const afterDelete = await deleteWhatIfScenario('live-test-1');
    expect(afterDelete).toEqual([]);
  });
});
