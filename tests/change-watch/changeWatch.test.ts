import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const mockRequestJira = vi.fn();
const mockRequestConfluence = vi.fn();
const mockRequestTeamworkGraph = vi.fn();
const mockAnalyzeJiraIssueImpact = vi.fn();

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestJira: mockRequestJira,
      requestConfluence: mockRequestConfluence,
      requestTeamworkGraph: mockRequestTeamworkGraph,
    }),
    asApp: () => ({
      requestJira: mockRequestJira,
      requestConfluence: mockRequestConfluence,
      requestTeamworkGraph: mockRequestTeamworkGraph,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, s, i) => acc + s + (values[i] !== undefined ? String(values[i]) : ''), ''),
}));

vi.mock('../../src/services/impact-engine/impactEngine', () => ({
  analyzeJiraIssueImpact: (...args: unknown[]) => mockAnalyzeJiraIssueImpact(...args),
}));

import {
  actionGetChangeWatchAlerts,
  actionGetWatchSubscriptions,
  actionSummarizeProjectChanges,
} from '../../src/actions/rovoActions';
import type { ImpactAnalysis } from '../../src/models/index';
import {
  compareImpactAnalyses,
  parseJiraEventPayload,
} from '../../src/services/change-watch/changeDetection';
import {
  getUserChangeWatchDashboard,
  processJiraTriggerEvent,
  setNotificationReviewStatus,
} from '../../src/services/change-watch/changeWatchService';
import {
  createWatchSubscription,
  listUserWatches,
  removeWatchSubscription,
  setWatchEnabledState,
} from '../../src/services/change-watch/watchService';
import {
  appendTenantMonitoringActivity,
  getTenantChangeRecords,
  getTenantMonitoringActivity,
  getTenantNotifications,
  getTenantWatches,
  saveTenantCachedAnalysis,
  saveTenantWatches,
  upsertTenantChangeRecord,
  upsertTenantNotifications,
} from '../../src/storage/kvsStore';

function buildAnalysisFixture(overrides?: {
  issueKey?: string;
  projectKey?: string;
  score?: number;
  riskLevel?: ImpactAnalysis['risk']['riskLevel'];
  extraNodes?: ImpactAnalysis['nodes'];
  teams?: ImpactAnalysis['teams'];
}): ImpactAnalysis {
  const issueKey = overrides?.issueKey ?? 'PAY-104';
  const projectKey = overrides?.projectKey ?? 'PAYMENTS';
  const score = overrides?.score ?? 65;
  const riskLevel = overrides?.riskLevel ?? 'High';

  return {
    analysisId: `analysis-${issueKey}-${score}`,
    analyzedAt: '2026-12-10T10:00:00Z',
    mode: 'live',
    rootIssue: {
      id: '104',
      key: issueKey,
      summary: `${issueKey} payment token rotation`,
      description: 'Auth flow change',
      issueType: 'Story',
      status: 'In Progress',
      priority: 'High',
      projectKey,
      projectName: 'Payments Core',
      components: ['payment-auth-gateway'],
      fixVersions: ['2026.12-Release-1'],
      labels: ['auth'],
      updatedAt: '2026-12-10T10:00:00Z',
      createdAt: '2026-12-01T10:00:00Z',
      url: `https://example.atlassian.net/browse/${issueKey}`,
    },
    nodes: [
      {
        id: `issue:${issueKey}`,
        key: issueKey,
        label: issueKey,
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel,
        riskScore: score,
        projectKey,
        impactExplanation: 'Root issue',
        relationshipToRoot: 'Source',
        evidenceIds: ['ev-root'],
      },
      {
        id: 'issue:AUTH-42',
        key: 'AUTH-42',
        label: 'AUTH-42 · Signing key rotation',
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 70,
        projectKey: 'AUTH',
        impactExplanation: 'Direct dependency',
        relationshipToRoot: 'depends on',
        evidenceIds: ['ev-auth42'],
      },
      ...(overrides?.extraNodes ?? []),
    ],
    edges: [],
    teams: overrides?.teams ?? [
      {
        id: 'team:backend',
        name: 'Backend Engineering',
        sourceSystem: 'teamwork_graph',
        verified: true,
        impactedNodeCount: 2,
        directImpactCount: 2,
        inferredImpactCount: 0,
        highestRisk: riskLevel,
        reason: 'Owns root issue',
      },
    ],
    risk: {
      overallScore: score,
      riskLevel,
      confidenceScore: 85,
      confidenceLevel: 'High',
      confidenceReason: 'Verified Jira and Teamwork Graph evidence',
      summary: `${issueKey} risk ${score}/100`,
      factors: [
        {
          id: 'direct_dependency_impact',
          name: 'Direct dependency impact',
          weight: 30,
          rawScore: score,
          weightedContribution: Number(((score * 30) / 100).toFixed(1)),
          explanation: 'Direct links evaluated',
          affectedEntityIds: ['issue:AUTH-42'],
          evidenceIds: ['ev-auth42'],
          dataAvailable: true,
          mitigationHint: 'Review downstream dependencies',
        },
      ],
      missingEvidenceNotes: [],
      classificationNotice: 'App-defined',
    },
    recommendations: [],
    evidence: [
      {
        id: 'ev-root',
        sourceSystem: 'jira',
        sourceType: 'Jira Issue',
        sourceKey: issueKey,
        title: `${issueKey} issue evidence`,
        summary: 'Verified Jira issue metadata',
        verified: true,
        timestamp: '2026-12-10T10:00:00Z',
      },
    ],
    integrations: [
      {
        id: 'jira',
        name: 'Jira Cloud REST API',
        status: 'connected',
        detail: 'Connected',
        lastCheckedAt: '2026-12-10T10:00:00Z',
        scopesRequired: ['read:jira-work'],
      },
    ],
    fourQuestions: {
      whatAffected: 'AUTH-42',
      whyAffected: 'Direct link',
      whoNeedsToKnow: 'Backend Engineering',
      whatNext: 'Review',
    },
    stats: {
      directCount: 1,
      indirectCount: 0,
      inferredCount: 0,
      verifiedCount: 1,
      affectedTeamsCount: 1,
      documentationCount: 0,
      pullRequestCount: 0,
      goalCount: 0,
    },
  };
}

function setupJiraMockRoutes(issuesByRef: Record<string, { id: string; key: string; summary: string; projectId: string; projectKey: string; projectName: string }>) {
  mockRequestJira.mockImplementation(async (url: string) => {
    if (url.includes('/rest/api/3/serverInfo')) {
      return new Response(JSON.stringify({ baseUrl: 'https://acme.atlassian.net' }), { status: 200 });
    }
    const issueMatch = url.match(/\/rest\/api\/3\/issue\/([^?]+)/);
    if (issueMatch) {
      const ref = decodeURIComponent(issueMatch[1]);
      const found = issuesByRef[ref] || Object.values(issuesByRef).find((i) => i.id === ref || i.key === ref);
      if (!found) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          id: found.id,
          key: found.key,
          fields: {
            summary: found.summary,
            description: 'Details',
            issuetype: { name: 'Story' },
            status: { name: 'In Progress' },
            priority: { name: 'High' },
            project: { id: found.projectId, key: found.projectKey, name: found.projectName },
            components: [],
            fixVersions: [],
            labels: [],
            updated: '2026-12-10T10:00:00Z',
            created: '2026-12-01T10:00:00Z',
          },
        }),
        { status: 200 }
      );
    }
    const projMatch = url.match(/\/rest\/api\/3\/project\/([^?]+)/);
    if (projMatch) {
      const pKey = decodeURIComponent(projMatch[1]);
      const item = Object.values(issuesByRef).find((i) => i.projectKey === pKey);
      if (!item) {
        return new Response(JSON.stringify({ key: pKey, name: `${pKey} Project` }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ key: item.projectKey, name: item.projectName }),
        { status: 200 }
      );
    }
    return new Response('{}', { status: 404 });
  });
}

describe('Change Watch — Event-Driven Monitoring Regression Suite', () => {
  beforeEach(() => {
    (globalThis as Record<string, unknown>).__forge_runtime__ = { appContext: { appId: 'test' } };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__forge_runtime__;
    mockKvsStore.clear();
    mockRequestJira.mockReset();
    mockRequestConfluence.mockReset();
    mockRequestTeamworkGraph.mockReset();
    mockAnalyzeJiraIssueImpact.mockReset();
  });

  const defaultJiraIssues = {
    'PAY-104': {
      id: '10104',
      key: 'PAY-104',
      summary: 'Update payment OAuth2 flow',
      projectId: '20001',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
    },
    'CHK-218': {
      id: '10218',
      key: 'CHK-218',
      summary: 'Handle 401 refresh inside 3DS checkout',
      projectId: '20002',
      projectKey: 'CHECKOUT',
      projectName: 'Checkout Experience',
    },
    'PAY-119': {
      id: '10119',
      key: 'PAY-119',
      summary: 'Webhook settlement batching',
      projectId: '20001',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
    },
  };

  it('1-4. creates issue & project watches, prevents duplicates, and supports pause/resume & removal', async () => {
    setupJiraMockRoutes(defaultJiraIssues);

    const issueWatch = await createWatchSubscription(
      { watchType: 'issue', targetKey: 'pay-104' },
      'site-alpha',
      'user-1'
    );
    expect(issueWatch.watchType).toBe('issue');
    expect(issueWatch.targetKey).toBe('PAY-104');
    expect(issueWatch.issueId).toBe('10104');
    expect(issueWatch.projectKey).toBe('PAYMENTS');
    expect(issueWatch.enabled).toBe(true);

    const projectWatch = await createWatchSubscription(
      { watchType: 'project', targetKey: 'payments' },
      'site-alpha',
      'user-1'
    );
    expect(projectWatch.watchType).toBe('project');
    expect(projectWatch.targetKey).toBe('PAYMENTS');
    expect(projectWatch.targetLabel).toBe('Payments Core');

    // Duplicate prevention
    await expect(
      createWatchSubscription({ watchType: 'issue', targetKey: 'PAY-104' }, 'site-alpha', 'user-1')
    ).rejects.toThrow(/Duplicate watch prevented/i);

    await expect(
      createWatchSubscription({ watchType: 'project', targetKey: 'PAYMENTS' }, 'site-alpha', 'user-1')
    ).rejects.toThrow(/Duplicate watch prevented/i);

    // Pause / Resume
    const paused = await setWatchEnabledState(issueWatch.watchId, false, 'site-alpha', 'user-1');
    expect(paused.enabled).toBe(false);
    const resumed = await setWatchEnabledState(issueWatch.watchId, true, 'site-alpha', 'user-1');
    expect(resumed.enabled).toBe(true);

    // Removal
    const remaining = await removeWatchSubscription(projectWatch.watchId, 'site-alpha', 'user-1');
    expect(remaining).toHaveLength(1);
    expect(remaining[0].watchId).toBe(issueWatch.watchId);
  });

  it('5-6. parses issue updated, issue created, and issue link events cleanly', () => {
    const updated = parseJiraEventPayload(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: {
            summary: 'Update payment OAuth2 flow',
            project: { id: '20001', key: 'PAYMENTS' },
          },
        },
        changelog: {
          id: 'cl-55',
          items: [
            { field: 'priority', fieldId: 'priority', fromString: 'High', toString: 'Highest' },
            { field: 'Rank', fieldId: 'customfield_10019', fromString: '1', toString: '2' },
          ],
        },
      },
      { installContext: 'ari:cloud:jira::site/site-alpha' }
    );
    expect(updated.valid).toBe(true);
    expect(updated.cloudId).toBe('site-alpha');
    expect(updated.changedFields[0].field).toBe('Priority');
    expect(updated.changedFields[0].significance).toBe('high');
    expect(updated.changedFields[1].significance).toBe('low');

    const created = parseJiraEventPayload({
      eventType: 'avi:jira:created:issue',
      issue: {
        id: '10119',
        key: 'PAY-119',
        fields: { summary: 'New payment issue', project: { key: 'PAYMENTS' } },
      },
    });
    expect(created.valid).toBe(true);
    expect(created.isIssueCreatedEvent).toBe(true);
    expect(created.changedFields[0].field).toBe('Issue created');

    const linkDeleted = parseJiraEventPayload({
      eventType: 'avi:jira:deleted:issuelink',
      id: 'link-900',
      sourceIssueId: '10104',
      destinationIssueId: '10218',
      issueLinkType: { name: 'Blocks', outward: 'blocks' },
    });
    expect(linkDeleted.valid).toBe(true);
    expect(linkDeleted.isIssueLinkEvent).toBe(true);
    expect(linkDeleted.issueId).toBe('10104');
    expect(linkDeleted.secondaryIssueId).toBe('10218');
    expect(linkDeleted.primaryCategory).toBe('dependency');
  });

  it('7-8. filters self-generated events and skips unwatched issues/projects safely', async () => {
    setupJiraMockRoutes(defaultJiraIssues);

    const selfRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        selfGenerated: true,
        issue: { id: '10104', key: 'PAY-104' },
      },
      { cloudId: 'site-alpha' }
    );
    expect(selfRes.status).toBe('self_generated_skipped');

    const unwatchedRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10218',
          key: 'CHK-218',
          fields: { summary: 'Unwatched issue', project: { id: '20002', key: 'CHECKOUT' } },
        },
        changelog: {
          id: 'cl-unwatched',
          items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }],
        },
      },
      { cloudId: 'site-alpha' }
    );
    expect(unwatchedRes.status).toBe('unwatched');
    expect(await getTenantChangeRecords('site-alpha')).toHaveLength(0);
  });

  it('9-10. reassesses watched issues, calculates risk deltas & first-assessment baselines, and feeds Rovo actions', async () => {
    setupJiraMockRoutes(defaultJiraIssues);

    await createWatchSubscription({ watchType: 'issue', targetKey: 'PAY-104' }, 'site-alpha', 'user-1');

    // First assessment (no baseline stored yet)
    const firstAnalysis = buildAnalysisFixture({ issueKey: 'PAY-104', score: 65, riskLevel: 'High' });
    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(firstAnalysis);

    const firstRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: { summary: 'Update payment OAuth2 flow', project: { id: '20001', key: 'PAYMENTS' } },
        },
        changelog: {
          id: 'cl-first',
          items: [{ field: 'status', fromString: 'To Do', toString: 'In Progress' }],
        },
      },
      { cloudId: 'site-alpha' }
    );
    expect(firstRes.status).toBe('processed');

    let dash = await getUserChangeWatchDashboard('site-alpha', 'user-1');
    expect(dash.changes).toHaveLength(1);
    expect(dash.changes[0].impactStatus).toBe('first_assessment');
    expect(dash.changes[0].comparison?.isFirstAssessment).toBe(true);
    expect(dash.changes[0].comparison?.riskDelta).toBeUndefined();

    // Second event increases score and adds a new dependency + team
    const escalatedAnalysis = buildAnalysisFixture({
      issueKey: 'PAY-104',
      score: 84,
      riskLevel: 'Critical',
      extraNodes: [
        {
          id: 'issue:PAY-119',
          key: 'PAY-119',
          label: 'PAY-119 · Webhook settlement batching',
          entityType: 'issue',
          tier: 'direct',
          sourceSystem: 'jira',
          verified: true,
          riskLevel: 'High',
          riskScore: 76,
          projectKey: 'PAYMENTS',
          impactExplanation: 'New verified blocking link',
          relationshipToRoot: 'blocks',
          evidenceIds: ['ev-119'],
        },
      ],
      teams: [
        ...firstAnalysis.teams,
        {
          id: 'team:sec',
          name: 'Security Engineering',
          sourceSystem: 'teamwork_graph',
          verified: true,
          impactedNodeCount: 1,
          directImpactCount: 1,
          inferredImpactCount: 0,
          highestRisk: 'Critical',
          reason: 'Security sign-off needed',
        },
      ],
    });
    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(escalatedAnalysis);

    const linkEventRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:created:issuelink',
        id: 'link-pay104-pay119',
        sourceIssueId: '10104',
        destinationIssueId: '10119',
        sourceProjectId: '20001',
        destinationProjectId: '20001',
        issueLinkType: { name: 'Blocks', outward: 'blocks' },
      },
      { cloudId: 'site-alpha' }
    );
    expect(linkEventRes.status).toBe('processed');

    dash = await getUserChangeWatchDashboard('site-alpha', 'user-1');
    expect(dash.changes).toHaveLength(2);
    const latest = dash.changes[0];
    expect(latest.impactStatus).toBe('risk_increased');
    expect(latest.comparison?.isFirstAssessment).toBe(false);
    expect(latest.comparison?.previousRiskScore).toBe(65);
    expect(latest.comparison?.newRiskScore).toBe(84);
    expect(latest.comparison?.riskDelta).toBe(19);
    expect(latest.comparison?.newlyDetectedDependencies).toContain('PAY-119');
    expect(latest.comparison?.newlyAffectedTeams).toContain('Security Engineering');

    expect(dash.notifications.length).toBeGreaterThanOrEqual(2);
    expect(dash.monitoringActivity.some((m) => m.stage === 'risk_increased')).toBe(true);
    expect(dash.monitoringActivity.some((m) => m.stage === 'new_dependency_found')).toBe(true);

    // Rovo actions grounded strictly in stored Change Watch data
    const rovoAlerts = await actionGetChangeWatchAlerts(
      { onlyAttentionRequired: true },
      { cloudId: 'site-alpha', principal: { accountId: 'user-1' } }
    );
    expect('unreadNotifications' in rovoAlerts && rovoAlerts.unreadNotifications?.length).toBeGreaterThanOrEqual(2);

    const rovoWatches = await actionGetWatchSubscriptions(
      {},
      { cloudId: 'site-alpha', principal: { accountId: 'user-1' } }
    );
    expect('totalWatches' in rovoWatches && rovoWatches.totalWatches).toBe(1);

    const rovoSummary = await actionSummarizeProjectChanges(
      { projectKey: 'PAYMENTS' },
      { cloudId: 'site-alpha', principal: { accountId: 'user-1' } }
    );
    expect('riskIncreasesCount' in rovoSummary && rovoSummary.riskIncreasesCount).toBe(1);
  });

  it('11. handles missing changelog and omitted fromString/toString values without fabricating values', () => {
    const parsedMissingChangelog = parseJiraEventPayload({
      eventType: 'avi:jira:updated:issue',
      issue: { id: '10104', key: 'PAY-104' },
    });
    expect(parsedMissingChangelog.valid).toBe(true);
    expect(parsedMissingChangelog.changedFields[0].field).toBe('Issue updated');
    expect(parsedMissingChangelog.changedFields[0].previousValue).toBeUndefined();
    expect(parsedMissingChangelog.changedFields[0].newValue).toBeUndefined();

    const parsedPartialItem = parseJiraEventPayload({
      eventType: 'avi:jira:updated:issue',
      issue: { id: '10104', key: 'PAY-104' },
      changelog: {
        id: 'cl-partial',
        items: [{ field: 'components', fieldId: 'components', fromString: null, toString: null }],
      },
    });
    expect(parsedPartialItem.changedFields[0].previousValue).toBeUndefined();
    expect(parsedPartialItem.changedFields[0].newValue).toBeUndefined();

    // Missing baseline analysis returns isFirstAssessment without inventing prior score
    const comp = compareImpactAnalyses(
      undefined,
      buildAnalysisFixture({ issueKey: 'PAY-104', score: 52, riskLevel: 'Medium' })
    );
    expect(comp.isFirstAssessment).toBe(true);
    expect(comp.previousRiskScore).toBeUndefined();
    expect(comp.riskDelta).toBeUndefined();
  });

  it('12-13. enforces event idempotency and records processing_failed without marking failed events as processed', async () => {
    setupJiraMockRoutes(defaultJiraIssues);
    await createWatchSubscription({ watchType: 'issue', targetKey: 'PAY-104' }, 'site-alpha', 'user-1');

    // Simulate transient reassessment failure first
    mockAnalyzeJiraIssueImpact.mockRejectedValueOnce(new Error('Jira upstream 503 timeout'));
    const failedRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: { summary: 'OAuth rotation', project: { id: '20001', key: 'PAYMENTS' } },
        },
        changelog: {
          id: 'cl-retryable',
          items: [{ field: 'priority', fromString: 'High', toString: 'Critical' }],
        },
      },
      { cloudId: 'site-alpha' }
    );
    expect(failedRes.status).toBe('failed');
    const activityAfterFail = await getTenantMonitoringActivity('site-alpha');
    expect(activityAfterFail.some((m) => m.stage === 'processing_failed')).toBe(true);
    const changesAfterFail = await getTenantChangeRecords('site-alpha');
    expect(changesAfterFail[0].impactStatus).toBe('failed');
    expect(changesAfterFail[0].errorMessage).toContain('503');

    // Retry the exact same changelog event after recovery — should NOT be blocked as duplicate
    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(
      buildAnalysisFixture({ issueKey: 'PAY-104', score: 80, riskLevel: 'Critical' })
    );
    const retryRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: { summary: 'OAuth rotation', project: { id: '20001', key: 'PAYMENTS' } },
        },
        changelog: {
          id: 'cl-retryable',
          items: [{ field: 'priority', fromString: 'High', toString: 'Critical' }],
        },
      },
      { cloudId: 'site-alpha' }
    );
    expect(retryRes.status).toBe('processed');

    // Third delivery with same eventId must be skipped as duplicate
    const dupRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: { summary: 'OAuth rotation', project: { id: '20001', key: 'PAYMENTS' } },
        },
        changelog: {
          id: 'cl-retryable',
          items: [{ field: 'priority', fromString: 'High', toString: 'Critical' }],
        },
      },
      { cloudId: 'site-alpha' }
    );
    expect(dupRes.status).toBe('duplicate_skipped');
    expect(mockAnalyzeJiraIssueImpact).toHaveBeenCalledTimes(2);
  });

  it('14. isolates Demo Mode records from Live Forge KVS persistence', async () => {
    await saveTenantWatches('site-alpha', [
      {
        watchId: 'demo-w-1',
        cloudId: 'site-alpha',
        watchType: 'issue',
        targetKey: 'PAY-104',
        ownerAccountId: 'demo-user',
        createdAt: '2026-12-10T00:00:00Z',
        enabled: true,
        mode: 'demo',
      },
    ]);
    await upsertTenantChangeRecord('site-alpha', {
      changeId: 'demo-c-1',
      eventId: 'demo-e-1',
      cloudId: 'site-alpha',
      eventType: 'avi:jira:updated:issue',
      issueKey: 'PAY-104',
      issueSummary: 'Demo',
      projectKey: 'PAYMENTS',
      matchedWatchIds: ['demo-w-1'],
      watcherAccountIds: ['demo-user'],
      detectedAt: '2026-12-10T00:00:00Z',
      primaryCategory: 'priority',
      changedFields: [],
      impactStatus: 'risk_increased',
      evidenceIds: [],
      evidenceSummaries: [],
      mode: 'demo',
    });
    await upsertTenantNotifications('site-alpha', [
      {
        notificationId: 'demo-n-1',
        changeId: 'demo-c-1',
        cloudId: 'site-alpha',
        recipientAccountId: 'demo-user',
        issueKey: 'PAY-104',
        projectKey: 'PAYMENTS',
        title: 'Demo alert',
        whyItMatters: 'Demo',
        detectedChangeSummary: 'Demo',
        supportingEvidence: [],
        status: 'unread',
        createdAt: '2026-12-10T00:00:00Z',
        mode: 'demo',
      },
    ]);
    await appendTenantMonitoringActivity('site-alpha', {
      id: 'demo-m-1',
      cloudId: 'site-alpha',
      stage: 'event_received',
      title: 'Demo event',
      detail: 'Demo',
      timestamp: '2026-12-10T00:00:00Z',
      watcherAccountIds: ['demo-user'],
      mode: 'demo',
    });
    const demoAnalysis = buildAnalysisFixture({ issueKey: 'PAY-104' });
    demoAnalysis.mode = 'demo';
    await saveTenantCachedAnalysis('site-alpha', demoAnalysis);

    expect(await getTenantWatches('site-alpha')).toHaveLength(0);
    expect(await getTenantChangeRecords('site-alpha')).toHaveLength(0);
    expect(await getTenantNotifications('site-alpha')).toHaveLength(0);
    expect(await getTenantMonitoringActivity('site-alpha')).toHaveLength(0);
  });

  it('15. enforces user and tenant isolation across watches, changes, and notifications', async () => {
    setupJiraMockRoutes(defaultJiraIssues);

    // User A on Site Alpha watches PAY-104
    const watchUserA = await createWatchSubscription(
      { watchType: 'issue', targetKey: 'PAY-104' },
      'site-alpha',
      'account-A'
    );
    // User B on Site Beta watches CHK-218
    const watchUserB = await createWatchSubscription(
      { watchType: 'issue', targetKey: 'CHK-218' },
      'site-beta',
      'account-B'
    );

    mockAnalyzeJiraIssueImpact.mockResolvedValue(
      buildAnalysisFixture({ issueKey: 'PAY-104', score: 78, riskLevel: 'High' })
    );
    await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        issue: {
          id: '10104',
          key: 'PAY-104',
          fields: { summary: 'Update payment OAuth2 flow', project: { id: '20001', key: 'PAYMENTS' } },
        },
        changelog: {
          id: 'cl-isolation',
          items: [{ field: 'priority', fromString: 'Medium', toString: 'High' }],
        },
      },
      { cloudId: 'site-alpha' }
    );

    // User C on Site Alpha must NOT see User A's watches, changes, or notifications
    expect(await listUserWatches('site-alpha', 'account-C')).toHaveLength(0);
    const dashUserA = await getUserChangeWatchDashboard('site-alpha', 'account-A');
    const dashUserC = await getUserChangeWatchDashboard('site-alpha', 'account-C');
    const dashUserBSiteBeta = await getUserChangeWatchDashboard('site-beta', 'account-B');

    expect(dashUserA.changes).toHaveLength(1);
    expect(dashUserA.notifications).toHaveLength(1);
    expect(dashUserC.changes).toHaveLength(0);
    expect(dashUserC.notifications).toHaveLength(0);
    expect(dashUserBSiteBeta.watches).toHaveLength(1);
    expect(dashUserBSiteBeta.watches[0].watchId).toBe(watchUserB.watchId);
    expect(dashUserBSiteBeta.changes).toHaveLength(0);

    // Cross-user mutation attempts must throw unauthorized errors
    await expect(
      setWatchEnabledState(watchUserA.watchId, false, 'site-alpha', 'account-C')
    ).rejects.toThrow(/Unauthorized/i);
    await expect(
      removeWatchSubscription(watchUserA.watchId, 'site-alpha', 'account-C')
    ).rejects.toThrow(/Unauthorized/i);
    await expect(
      setNotificationReviewStatus(
        'site-alpha',
        'account-C',
        dashUserA.notifications[0].notificationId,
        'reviewed'
      )
    ).rejects.toThrow(/Unauthorized/i);
  });
});
