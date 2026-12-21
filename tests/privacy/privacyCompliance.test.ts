import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActivityEvent,
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ImpactAnalysis,
  MonitoringActivityEvent,
  WatchSubscription,
} from '../../src/models/index';

const {
  mockKvsStore,
  failingSetKeys,
  failingDeleteKeys,
  batchDeleteCalls,
  mockReportPersonalData,
  mockAsAppRequestJira,
  mockAsUserRequestJira,
} = vi.hoisted(() => ({
  mockKvsStore: new Map<string, unknown>(),
  failingSetKeys: new Set<string>(),
  failingDeleteKeys: new Set<string>(),
  batchDeleteCalls: [] as Array<Array<{ key: string }>>,
  mockReportPersonalData: vi.fn(),
  mockAsAppRequestJira: vi.fn(),
  mockAsUserRequestJira: vi.fn(),
}));

vi.mock('@forge/kvs', () => ({
  WhereConditions: {
    beginsWith: (prefix: string) => ({ prefix }),
  },
  kvs: {
    get: async (key: string) => mockKvsStore.get(key),
    set: async (key: string, value: unknown) => {
      if (failingSetKeys.has(key)) {
        throw new Error(`Injected KVS set failure for ${key}`);
      }
      mockKvsStore.set(key, structuredClone(value));
    },
    delete: async (key: string) => {
      if (failingDeleteKeys.has(key)) {
        throw new Error(`Injected KVS delete failure for ${key}`);
      }
      mockKvsStore.delete(key);
    },
    batchDelete: async (items: Array<{ key: string }>) => {
      batchDeleteCalls.push(items);
      for (const item of items) {
        if (failingDeleteKeys.has(item.key)) {
          throw new Error(`Injected KVS batchDelete failure for ${item.key}`);
        }
      }
      for (const item of items) {
        mockKvsStore.delete(item.key);
      }
      return { successfulKeys: items.map((i) => i.key), failedKeys: [] };
    },
    query: () => ({
      where: (_field: string, cond: { prefix: string }) => {
        const makeExecutor = (limitCount: number, cursorOffset = 0) => ({
          cursor: (cursor: string) => {
            const offset = Number(cursor) || 0;
            return {
              getMany: async () => execute(limitCount, offset),
            };
          },
          getMany: async () => execute(limitCount, cursorOffset),
        });

        const execute = (limitCount: number, offset: number) => {
          const allMatching = Array.from(mockKvsStore.keys())
            .filter((k) => k.startsWith(cond.prefix))
            .sort();
          const slice = allMatching.slice(offset, offset + limitCount);
          const nextOffset = offset + slice.length;
          return {
            results: slice.map((key) => ({ key, value: mockKvsStore.get(key) })),
            nextCursor: nextOffset < allMatching.length ? String(nextOffset) : undefined,
          };
        };

        return {
          limit: (n: number) => makeExecutor(n, 0),
        };
      },
    }),
  },
}));

vi.mock('@forge/api', () => {
  const apiDefault = {
    asApp: () => ({
      requestJira: mockAsAppRequestJira,
    }),
    asUser: () => ({
      requestJira: mockAsUserRequestJira,
    }),
  };
  return {
    default: apiDefault,
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
    privacy: {
      reportPersonalData: mockReportPersonalData,
    },
  };
});

import {
  clearLiveCache,
  saveAnalysis,
  saveTenantCachedAnalysis,
  saveTenantPassports,
  saveTenantWatches,
  upsertTenantChangeRecord,
  upsertTenantNotifications,
  appendActivity,
  appendTenantMonitoringActivity,
} from '../../src/storage/kvsStore';
import { clearMemoryFallback } from '../../src/storage/kvsClient';
import {
  getPrivacyRegistryRecord,
  getPrivacyReportCheckpoint,
  listPrivacyRegistryRecords,
  registerPersonalDataOccurrences,
} from '../../src/services/privacy/privacyRegistry';
import {
  handlePreUninstallCleanup,
  migrateLegacyPersonalData,
  processClosedAccount,
  runPrivacyReportingCycle,
} from '../../src/services/privacy/privacyService';
import { preUninstallTrigger, privacyReportTrigger } from '../../src/index';

function buildLiveAnalysis(
  issueKey: string,
  assigneeId: string,
  assigneeName: string,
  analyzedAt: string,
  reporterId = 'acc-reporter-1',
  reporterName = 'Riley Reporter'
): ImpactAnalysis {
  return {
    analysisId: `analysis-${issueKey}`,
    analyzedAt,
    mode: 'live',
    rootIssue: {
      id: `id-${issueKey}`,
      key: issueKey,
      summary: `Harden ${issueKey} gateway`,
      description: 'Core payment change',
      issueType: 'Story',
      status: 'In Progress',
      priority: 'High',
      projectKey: 'PAY',
      projectName: 'Payments Platform',
      assigneeName,
      assigneeAccountId: assigneeId,
      reporterName,
      reporterAccountId: reporterId,
      components: ['checkout'],
      fixVersions: ['v2.4'],
      labels: ['payments'],
      updatedAt: analyzedAt,
      createdAt: analyzedAt,
    },
    nodes: [
      {
        id: `issue:${issueKey}`,
        key: issueKey,
        label: `${issueKey} · Harden gateway`,
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 72,
        ownerId: assigneeId,
        ownerName: assigneeName,
        projectKey: 'PAY',
        impactExplanation: 'Root issue',
        relationshipToRoot: 'Source Change',
        evidenceIds: ['ev-1'],
      },
      {
        id: `user:${assigneeId}`,
        key: assigneeName,
        label: assigneeName,
        entityType: 'user',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'Low',
        riskScore: 25,
        ownerId: assigneeId,
        ownerName: assigneeName,
        projectKey: 'PAY',
        impactExplanation: `Owner for ${issueKey}`,
        relationshipToRoot: 'Assigned owner',
        evidenceIds: ['ev-1'],
      },
    ],
    edges: [
      {
        id: `edge-issue:${issueKey}-user:${assigneeId}`,
        source: `issue:${issueKey}`,
        target: `user:${assigneeId}`,
        relationship: 'ASSIGNED_TO',
        label: 'assigned to',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        evidenceId: 'ev-1',
      },
    ],
    teams: [
      {
        id: 'team-pay',
        name: 'Payments Team',
        sourceSystem: 'jira',
        verified: true,
        leadName: assigneeName,
        leadAccountId: assigneeId,
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'Owns PAY',
      },
    ],
    risk: {
      overallScore: 72,
      riskLevel: 'High',
      confidenceScore: 88,
      confidenceLevel: 'High',
      confidenceReason: 'Verified Jira links',
      summary: 'High risk payment change',
      factors: [],
      missingEvidenceNotes: [],
      classificationNotice: 'App-defined',
    },
    recommendations: [
      {
        id: 'rec-1',
        title: 'Coordinate review',
        explanation: `Coordinate rollout with ${assigneeName} before release.`,
        reason: 'High downstream risk',
        category: 'team_notification',
        priority: 'High',
        targetOwnerOrTeam: assigneeName,
        suggestedNextStep: `Notify ${assigneeName}`,
        evidenceIds: ['ev-1'],
        canCreateJiraTask: true,
      },
    ],
    evidence: [
      {
        id: 'ev-1',
        sourceSystem: 'jira',
        sourceType: 'Jira Issue',
        sourceKey: issueKey,
        title: issueKey,
        summary: `Assigned to ${assigneeName} and reported by ${reporterName}.`,
        verified: true,
        timestamp: analyzedAt,
      },
    ],
    integrations: [],
    fourQuestions: {
      whatAffected: '1 issue',
      whyAffected: 'High risk',
      whoNeedsToKnow: `Payments Team (${assigneeName})`,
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

function buildLivePassport(
  passportId: string,
  issueKey: string,
  authorId: string,
  authorName: string,
  reviewerId: string,
  reviewerName: string,
  createdAt: string
): ChangeReviewPassport {
  const analysis = buildLiveAnalysis(issueKey, authorId, authorName, createdAt, authorId, authorName);
  return {
    passportId,
    cloudId: 'site-1',
    title: `Review ${issueKey}`,
    sourceOrigin: 'impact_analysis',
    issueKey,
    projectKey: 'PAY',
    projectName: 'Payments Platform',
    changeOwnerName: authorName,
    changeOwnerAccountId: authorId,
    changeDescription: 'Payment gateway change',
    authorAccountId: authorId,
    authorDisplayName: authorName,
    authorVerifiedIdentity: true,
    createdAt,
    updatedAt: createdAt,
    workflowStatus: 'IN_REVIEW',
    requiresReassessment: false,
    analysisVersion: 1,
    snapshots: [
      {
        version: 1,
        capturedAt: createdAt,
        capturedByAccountId: authorId,
        reason: 'Initial',
        workflowStatusAtCapture: 'IN_REVIEW',
        analysis,
      },
    ],
    analysis,
    reviewers: [
      {
        accountId: reviewerId,
        displayName: reviewerName,
        verifiedIdentity: true,
        assignedAt: createdAt,
        assignedByAccountId: authorId,
      },
    ],
    decisions: [
      {
        decisionId: 'dec-1',
        reviewerAccountId: reviewerId,
        reviewerDisplayName: reviewerName,
        verifiedIdentity: true,
        decision: 'approved',
        comment: `Approved by ${reviewerName} after review with ${authorName}`,
        evidenceRefs: ['ev-1'],
        outstandingConcerns: [],
        analysisVersion: 1,
        decidedAt: createdAt,
        decisionNotice: 'Review recorded',
      },
    ],
    changeWatchEvents: [],
    auditHistory: [
      {
        eventId: 'aud-1',
        passportId,
        action: 'created',
        newState: 'IN_REVIEW',
        actorAccountId: authorId,
        actorDisplayName: authorName,
        timestamp: createdAt,
        comment: `Created by ${authorName}, assigned reviewer ${reviewerName}`,
        analysisVersion: 1,
      },
    ],
    confluencePublication: {
      status: 'not_published',
    },
    mode: 'live',
  };
}

describe('Atlassian Forge User Privacy Guidelines compliance', () => {
  beforeEach(() => {
    process.env.FORGE_LOCAL_STORAGE = '1';
    mockKvsStore.clear();
    clearMemoryFallback();
    failingSetKeys.clear();
    failingDeleteKeys.clear();
    batchDeleteCalls.length = 0;
    mockReportPersonalData.mockReset();
    mockReportPersonalData.mockResolvedValue([]);
    mockAsAppRequestJira.mockReset();
    mockAsUserRequestJira.mockReset();
  });

  afterEach(() => {
    delete process.env.FORGE_LOCAL_STORAGE;
  });

  it('registers personal data across all stores, excludes synthetic IDs, deduplicates, and preserves earliest retrieval timestamp', async () => {
    const t1 = '2026-01-01T10:00:00.000Z';
    const t2 = '2026-01-05T10:00:00.000Z';
    const t3 = '2026-01-10T10:00:00.000Z';

    // Save at T3 first, then T1 (earlier), then T2 (middle)
    await saveAnalysis(buildLiveAnalysis('PAY-101', 'acc-alice', 'Alice Eng', t3, 'acc-rep', 'Rep User'));
    await saveTenantCachedAnalysis(
      'site-1',
      buildLiveAnalysis('PAY-101', 'acc-alice', 'Alice Eng', t1, 'acc-rep', 'Rep User')
    );

    const watch: WatchSubscription = {
      watchId: 'w-1',
      cloudId: 'site-1',
      watchType: 'issue',
      targetKey: 'PAY-101',
      ownerAccountId: 'acc-alice',
      createdAt: t2,
      enabled: true,
      mode: 'live',
    };
    await saveTenantWatches('site-1', [watch]);

    const cwRecord: ChangeWatchRecord = {
      changeId: 'chg-1',
      eventId: 'evt-1',
      cloudId: 'site-1',
      issueKey: 'PAY-101',
      issueSummary: 'Harden PAY-101',
      projectKey: 'PAY',
      eventType: 'avi:jira:updated:issue',
      actorAccountId: 'acc-bob',
      matchedWatchIds: ['w-1'],
      primaryCategory: 'ownership',
      impactStatus: 'reassessed',
      changedFields: [
        {
          field: 'Assignee',
          category: 'ownership',
          significance: 'medium',
          previousValue: 'Bob',
          newValue: 'Alice Eng',
        },
      ],
      evidenceIds: [],
      evidenceSummaries: [],
      watcherAccountIds: ['acc-alice', 'unknown'],
      detectedAt: t2,
      processedAt: t2,
      mode: 'live',
    };
    await upsertTenantChangeRecord('site-1', cwRecord);

    const notif: ChangeWatchNotification = {
      notificationId: 'cwn-1',
      changeId: 'chg-1',
      cloudId: 'site-1',
      recipientAccountId: 'acc-carol',
      issueKey: 'PAY-101',
      projectKey: 'PAY',
      title: 'Changed',
      whyItMatters: 'Risk up',
      detectedChangeSummary: 'Assignee changed',
      supportingEvidence: [],
      status: 'unread',
      createdAt: t2,
      mode: 'live',
    };
    await upsertTenantNotifications('site-1', [notif]);

    const monitorEv: MonitoringActivityEvent = {
      id: 'mon-1',
      cloudId: 'site-1',
      stage: 'reassessment_completed',
      issueKey: 'PAY-101',
      projectKey: 'PAY',
      title: 'Reassessed PAY-101',
      detail: 'Checked',
      watcherAccountIds: ['acc-dan'],
      timestamp: t2,
      mode: 'live',
    };
    await appendTenantMonitoringActivity('site-1', monitorEv);

    const activityEv: ActivityEvent = {
      id: 'act-1',
      type: 'analysis_run',
      title: 'Manual check',
      detail: 'Checked PAY-101',
      issueKey: 'PAY-101',
      actor: 'acc-erin',
      timestamp: t2,
      mode: 'live',
    };
    await appendActivity(activityEv);

    const passport = buildLivePassport('pass-1', 'PAY-101', 'acc-alice', 'Alice Eng', 'acc-frank', 'Frank Rev', t2);
    await saveTenantPassports('site-1', [passport]);

    // Synthetic IDs must never be registered
    await registerPersonalDataOccurrences([
      { accountId: 'unknown', retrievedAt: t1, categories: ['account_identifier'] },
      { accountId: 'change-watch-system', retrievedAt: t1, categories: ['account_identifier'] },
      { accountId: 'demo-user-1', retrievedAt: t1, categories: ['account_identifier'] },
    ]);

    const alice = await getPrivacyRegistryRecord('acc-alice');
    expect(alice).toBeDefined();
    // Earliest timestamp across T3, T1, T2 must remain T1
    expect(alice!.earliestRetrievedAt).toBe(t1);
    expect(alice!.locations.globalAnalyses).toContain('PAY-101');
    expect(alice!.locations.tenantAnalyses).toEqual([{ tenant: 'site-1', issueKey: 'PAY-101' }]);
    expect(alice!.locations.tenantsWithWatches).toContain('site-1');
    expect(alice!.locations.tenantsWithChanges).toContain('site-1');
    expect(alice!.locations.tenantsWithPassports).toContain('site-1');

    expect(await getPrivacyRegistryRecord('unknown')).toBeUndefined();
    expect(await getPrivacyRegistryRecord('change-watch-system')).toBeUndefined();
    expect(await getPrivacyRegistryRecord('demo-user-1')).toBeUndefined();

    const summary = await runPrivacyReportingCycle({ now: new Date(t3), verifyLegacyAccounts: false });
    expect(summary.reportedAccountsCount).toBe(7); // alice, rep, bob, carol, dan, erin, frank
    expect(mockReportPersonalData).toHaveBeenCalledTimes(1);
    const payload = mockReportPersonalData.mock.calls[0][0] as Array<{ accountId: string; updatedAt: string }>;
    const aliceEntry = payload.find((p) => p.accountId === 'acc-alice');
    expect(aliceEntry?.updatedAt).toBe(t1);
    expect(new Set(payload.map((p) => p.accountId)).size).toBe(payload.length);

    // clearLiveCache cleans both global and tenant cached analyses & prunes registry analysis refs
    await clearLiveCache();
    expect(mockKvsStore.has('ripplemap:analysis:PAY-101')).toBe(false);
    expect(mockKvsStore.has('ripplemap:cw:site-1:analysis:PAY-101')).toBe(false);
    const aliceAfterClear = await getPrivacyRegistryRecord('acc-alice');
    expect(aliceAfterClear?.locations.globalAnalyses).toEqual([]);
    expect(aliceAfterClear?.locations.tenantAnalyses).toEqual([]);
  });

  it('enforces reporting cycle period, batches >90 accounts sequentially in chunks of 90, and resumes partial failures cleanly', async () => {
    const inputs = Array.from({ length: 205 }, (_, i) => ({
      accountId: `acct-batch-${String(i).padStart(3, '0')}`,
      retrievedAt: '2026-02-01T00:00:00.000Z',
      categories: ['account_identifier' as const],
    }));
    await registerPersonalDataOccurrences(inputs);

    // First cycle: batch 1 succeeds (90), batch 2 fails transiently across all retries
    mockReportPersonalData
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error('429 Rate Limit'));

    const run1 = await privacyReportTrigger();
    expect(run1.eligibleAccountsCount).toBe(205);
    expect(run1.batchesSucceeded).toBe(1);
    expect(run1.reportedAccountsCount).toBe(90);
    expect(run1.pendingRetryAccounts.length).toBe(115);

    const checkpoint1 = await getPrivacyReportCheckpoint();
    expect(checkpoint1?.status).toBe('partial_failure');
    expect(checkpoint1?.reportedAccountsCount).toBe(90);
    expect(checkpoint1?.pendingAccountsQueue.length).toBe(115);

    // Batch 1 accounts ARE marked reported; Batch 2 accounts are NOT marked reported
    const firstAcct = await getPrivacyRegistryRecord('acct-batch-000');
    const failedBatchAcct = await getPrivacyRegistryRecord('acct-batch-090');
    expect(firstAcct?.lastReportedAt).toBeDefined();
    expect(failedBatchAcct?.lastReportedAt).toBeUndefined();

    // Retry cycle immediately: only remaining 115 accounts should be reported (90 + 25)
    mockReportPersonalData.mockReset();
    mockReportPersonalData.mockResolvedValue([]);
    const run2 = await runPrivacyReportingCycle({
      now: new Date(Date.now() + 60_000),
      retryDelayMs: 0,
      verifyLegacyAccounts: false,
    });
    expect(run2.eligibleAccountsCount).toBe(115);
    expect(run2.batchesAttempted).toBe(2);
    expect(run2.batchesSucceeded).toBe(2);
    expect(run2.reportedAccountsCount).toBe(115);
    expect(mockReportPersonalData.mock.calls[0][0]).toHaveLength(90);
    expect(mockReportPersonalData.mock.calls[1][0]).toHaveLength(25);

    // Next immediate cycle within 7 days: 0 accounts due
    mockReportPersonalData.mockReset();
    const run3 = await runPrivacyReportingCycle({
      now: new Date(Date.now() + 120_000),
      verifyLegacyAccounts: false,
    });
    expect(run3.eligibleAccountsCount).toBe(0);
    expect(mockReportPersonalData).not.toHaveBeenCalled();

    // Cycle after 8 days: all 205 accounts due again (90 + 90 + 25)
    mockReportPersonalData.mockResolvedValue([]);
    const eightDaysLater = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const run4 = await runPrivacyReportingCycle({
      now: eightDaysLater,
      retryDelayMs: 0,
      verifyLegacyAccounts: false,
    });
    expect(run4.eligibleAccountsCount).toBe(205);
    expect(run4.batchesSucceeded).toBe(3);
    expect(mockReportPersonalData.mock.calls[0][0]).toHaveLength(90);
    expect(mockReportPersonalData.mock.calls[1][0]).toHaveLength(90);
    expect(mockReportPersonalData.mock.calls[2][0]).toHaveLength(25);
  });

  it('refreshes displayName across analyses and passports on updated status, handles 404 clearing, and retries transient failures', async () => {
    const t0 = '2026-02-01T00:00:00.000Z';
    const analysis = buildLiveAnalysis('PAY-200', 'acc-upd', 'Old Name', t0);
    await saveAnalysis(analysis);
    const passport = buildLivePassport('pass-upd', 'PAY-200', 'acc-upd', 'Old Name', 'acc-keep', 'Keep Reviewer', t0);
    await saveTenantPassports('site-1', [passport]);

    mockReportPersonalData.mockResolvedValueOnce([{ accountId: 'acc-upd', status: 'updated' }]);
    // Transient Jira 500 first
    mockAsAppRequestJira.mockResolvedValueOnce(new Response('Server Error', { status: 500 }));

    const runFail = await runPrivacyReportingCycle({
      now: new Date('2026-02-10T00:00:00.000Z'),
      retryDelayMs: 0,
      verifyLegacyAccounts: false,
    });
    expect(runFail.pendingRetryAccounts).toContain('acc-upd');
    const pendingRec = await getPrivacyRegistryRecord('acc-upd');
    expect(pendingRec?.pendingAction).toBe('updated');

    // Next cycle retries Jira lookup via api.asApp() and succeeds
    mockAsAppRequestJira.mockResolvedValueOnce(
      new Response(JSON.stringify({ accountId: 'acc-upd', displayName: 'New Verified Name' }), {
        status: 200,
      })
    );
    const runOk = await runPrivacyReportingCycle({
      now: new Date('2026-02-10T01:00:00.000Z'),
      retryDelayMs: 0,
      verifyLegacyAccounts: false,
    });
    expect(runOk.updatedAccountsHandled).toContain('acc-upd');

    const refreshedAnalysis = mockKvsStore.get('ripplemap:analysis:PAY-200') as ImpactAnalysis;
    expect(refreshedAnalysis.rootIssue.assigneeName).toBe('New Verified Name');
    expect(refreshedAnalysis.nodes.find((n) => n.id === 'user:acc-upd')?.label).toBe('New Verified Name');
    expect(refreshedAnalysis.teams[0].leadName).toBe('New Verified Name');

    const refreshedPassports = mockKvsStore.get('ripplemap:passports:site-1') as ChangeReviewPassport[];
    expect(refreshedPassports[0].authorDisplayName).toBe('New Verified Name');
    expect(refreshedPassports[0].changeOwnerName).toBe('New Verified Name');
    expect(refreshedPassports[0].auditHistory[0].actorDisplayName).toBe('New Verified Name');

    // 404 clears stale displayNames cleanly
    mockReportPersonalData.mockResolvedValueOnce([{ accountId: 'acc-upd', status: 'updated' }]);
    mockAsAppRequestJira.mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    await runPrivacyReportingCycle({
      forceReport: true,
      now: new Date('2026-02-11T00:00:00.000Z'),
      retryDelayMs: 0,
      verifyLegacyAccounts: false,
    });
    const clearedAnalysis = mockKvsStore.get('ripplemap:analysis:PAY-200') as ImpactAnalysis;
    expect(clearedAnalysis.rootIssue.assigneeName).toBeUndefined();
    const resolvedRec = await getPrivacyRegistryRecord('acc-upd');
    expect(resolvedRec?.pendingAction).toBeUndefined();
  });

  it('erases closed account PII across all stores while preserving unrelated business data, and retries on partial KVS failure', async () => {
    const t0 = '2026-02-01T00:00:00.000Z';
    const analysis = buildLiveAnalysis('PAY-300', 'acc-closed', 'Departing User', t0, 'acc-alive', 'Alive Reporter');
    await saveAnalysis(analysis);
    await saveTenantCachedAnalysis('site-1', analysis);

    await saveTenantWatches('site-1', [
      {
        watchId: 'w-closed',
        cloudId: 'site-1',
        watchType: 'issue',
        targetKey: 'PAY-300',
        ownerAccountId: 'acc-closed',
        createdAt: t0,
        enabled: true,
        mode: 'live',
      },
      {
        watchId: 'w-alive',
        cloudId: 'site-1',
        watchType: 'issue',
        targetKey: 'PAY-300',
        ownerAccountId: 'acc-alive',
        createdAt: t0,
        enabled: true,
        mode: 'live',
      },
    ]);

    await upsertTenantChangeRecord('site-1', {
      changeId: 'chg-300',
      eventId: 'evt-300',
      cloudId: 'site-1',
      issueKey: 'PAY-300',
      issueSummary: 'Harden PAY-300',
      projectKey: 'PAY',
      eventType: 'avi:jira:updated:issue',
      actorAccountId: 'acc-closed',
      matchedWatchIds: ['w-closed', 'w-alive'],
      primaryCategory: 'ownership',
      impactStatus: 'reassessed',
      changedFields: [
        {
          field: 'Assignee',
          category: 'ownership',
          significance: 'medium',
          previousValue: 'Departing User',
          newValue: 'Alive Reporter',
        },
      ],
      evidenceIds: [],
      evidenceSummaries: [
        {
          title: 'Jira risk delta',
          summary: 'Verified Jira dependency change',
          verified: true,
          sourceSystem: 'jira',
        },
      ],
      watcherAccountIds: ['acc-closed', 'acc-alive'],
      detectedAt: t0,
      processedAt: t0,
      mode: 'live',
    });

    await upsertTenantNotifications('site-1', [
      {
        notificationId: 'n-closed',
        changeId: 'chg-300',
        cloudId: 'site-1',
        recipientAccountId: 'acc-closed',
        issueKey: 'PAY-300',
        projectKey: 'PAY',
        title: 'Alert',
        whyItMatters: 'Risk up',
        detectedChangeSummary: 'Assignee Departing User',
        supportingEvidence: [],
        status: 'unread',
        createdAt: t0,
        mode: 'live',
      },
      {
        notificationId: 'n-alive',
        changeId: 'chg-300',
        cloudId: 'site-1',
        recipientAccountId: 'acc-alive',
        issueKey: 'PAY-300',
        projectKey: 'PAY',
        title: 'Alert',
        whyItMatters: 'Risk up',
        detectedChangeSummary: 'Assignee changed from Departing User',
        supportingEvidence: [],
        status: 'unread',
        createdAt: t0,
        mode: 'live',
      },
    ]);

    await appendTenantMonitoringActivity('site-1', {
      id: 'mon-300',
      cloudId: 'site-1',
      stage: 'reassessment_completed',
      issueKey: 'PAY-300',
      projectKey: 'PAY',
      title: 'Assessed PAY-300',
      detail: 'Assessed PAY-300',
      watcherAccountIds: ['acc-closed', 'acc-alive'],
      timestamp: t0,
      mode: 'live',
    });

    await appendActivity({
      id: 'act-300',
      type: 'analysis_run',
      title: 'Ran PAY-300',
      detail: 'Risk checked',
      issueKey: 'PAY-300',
      actor: 'acc-closed',
      timestamp: t0,
      mode: 'live',
    });

    const passport = buildLivePassport(
      'pass-300',
      'PAY-300',
      'acc-closed',
      'Departing User',
      'acc-alive',
      'Alive Reporter',
      t0
    );
    await saveTenantPassports('site-1', [passport]);

    // Simulate partial cleanup failure on passport key first
    failingSetKeys.add('ripplemap:passports:site-1');
    const partialRes = await processClosedAccount('acc-closed');
    expect(partialRes.completed).toBe(false);
    expect(partialRes.failedLocations).toContain('ripplemap:passports:site-1');

    // Registry record MUST remain with pendingAction='closed' so next cycle retries
    const failedClosedRec = await getPrivacyRegistryRecord('acc-closed');
    expect(failedClosedRec).toBeDefined();
    expect(failedClosedRec?.pendingAction).toBe('closed');
    expect(failedClosedRec?.status).toBe('closed');

    // Recover KVS and run reporting cycle — retries pending closed account and succeeds
    failingSetKeys.delete('ripplemap:passports:site-1');
    mockReportPersonalData.mockResolvedValue([]);
    const recoveryRun = await runPrivacyReportingCycle({
      now: new Date('2026-02-02T00:00:00.000Z'),
      verifyLegacyAccounts: false,
    });
    expect(recoveryRun.closedAccountsHandled).toContain('acc-closed');
    expect(await getPrivacyRegistryRecord('acc-closed')).toBeUndefined();

    // Verify all personal identifiers/names of acc-closed were erased across all stores
    const scrubbedAnalysis = mockKvsStore.get('ripplemap:analysis:PAY-300') as ImpactAnalysis;
    expect(scrubbedAnalysis.rootIssue.key).toBe('PAY-300'); // Business data preserved!
    expect(scrubbedAnalysis.risk.overallScore).toBe(72); // Risk preserved!
    expect(scrubbedAnalysis.rootIssue.assigneeAccountId).toBeUndefined();
    expect(scrubbedAnalysis.rootIssue.assigneeName).toBeUndefined();
    expect(scrubbedAnalysis.rootIssue.reporterAccountId).toBe('acc-alive'); // Alive user preserved!
    expect(scrubbedAnalysis.nodes.some((n) => n.id === 'user:former-user')).toBe(true);
    expect(JSON.stringify(scrubbedAnalysis)).not.toContain('acc-closed');
    expect(JSON.stringify(scrubbedAnalysis)).not.toContain('Departing User');

    const watches = mockKvsStore.get('ripplemap:cw:site-1:watches') as WatchSubscription[];
    expect(watches.map((w) => w.ownerAccountId)).toEqual(['acc-alive']);

    const changes = mockKvsStore.get('ripplemap:cw:site-1:changes') as ChangeWatchRecord[];
    expect(changes).toHaveLength(1); // Change history preserved!
    expect(changes[0].actorAccountId).toBeUndefined();
    expect(changes[0].watcherAccountIds).toEqual(['acc-alive']);

    const notifications = mockKvsStore.get('ripplemap:cw:site-1:notifications') as ChangeWatchNotification[];
    expect(notifications).toHaveLength(1);
    expect(notifications[0].recipientAccountId).toBe('acc-alive');
    expect(notifications[0].detectedChangeSummary).not.toContain('Departing User');

    const passports = mockKvsStore.get('ripplemap:passports:site-1') as ChangeReviewPassport[];
    expect(passports[0].passportId).toBe('pass-300');
    expect(passports[0].workflowStatus).toBe('IN_REVIEW');
    expect(passports[0].authorAccountId).toBe('former-user');
    expect(passports[0].decisions[0].reviewerAccountId).toBe('acc-alive');
    expect(JSON.stringify(passports)).not.toContain('acc-closed');
    expect(JSON.stringify(passports)).not.toContain('Departing User');
  });

  it('cleans up all RippleMap keys cleanly via preUninstall across paginated batches and handles time budget & idempotency', async () => {
    // Seed > 60 keys to force multiple query pages AND multiple 25-key batchDelete calls
    for (let i = 0; i < 65; i += 1) {
      mockKvsStore.set(`ripplemap:analysis:ISSUE-${i}`, { mode: 'live', rootIssue: { key: `ISSUE-${i}` } });
    }
    await registerPersonalDataOccurrences([
      { accountId: 'acc-uninst-1', retrievedAt: '2026-02-01T00:00:00.000Z', categories: ['account_identifier'] },
    ]);
    mockKvsStore.set('ripplemap:passports:site-1', []);
    mockKvsStore.set('ripplemap:cw:site-1:watches', []);
    mockKvsStore.set('ripplemap:activity', []);
    mockKvsStore.set('ripplemap:history', []);
    mockKvsStore.set('ripplemap:whatif:scenarios', []);
    mockKvsStore.set('ripplemap:settings', { staleDependencyDays: 14 });

    // Time-budget partial stop test (timeBudgetMs = 0 yields gracefully without throwing)
    const partial = await handlePreUninstallCleanup(
      {},
      { cloudId: 'site-1' },
      { timeBudgetMs: 0 }
    );
    // Note: if elapsed === 0ms it enters loop then stops cleanly or exits before first batch depending on >= 0
    expect(partial.timedOutEarly).toBe(true);
    expect(partial.completed).toBe(false);

    // Full preUninstall trigger execution
    const res1 = await preUninstallTrigger({}, { cloudId: 'site-1' });
    expect(res1.completed).toBe(true);
    expect(res1.failedKeys).toEqual([]);
    expect(res1.deletedKeysCount).toBeGreaterThanOrEqual(72);
    expect(mockKvsStore.size).toBe(0);
    // Ensure batchDelete respected <= 25 items per call
    expect(batchDeleteCalls.every((c) => c.length <= 25)).toBe(true);

    // Idempotent second run
    const res2 = await preUninstallTrigger({}, { cloudId: 'site-1' });
    expect(res2.completed).toBe(true);
    expect(res2.deletedKeysCount).toBe(0);
  });

  it('handles legacy records without inventing timestamps, strips stale unverified displayNames, and verifies idempotently', async () => {
    // Directly seed legacy records predating the privacy registry
    const legacyAnalysis = buildLiveAnalysis(
      'PAY-LEG',
      'acc-leg-1',
      'Stale Legacy Name',
      '2025-03-01T00:00:00.000Z',
      'acc-leg-rep',
      'Stale Reporter'
    );
    mockKvsStore.set('ripplemap:analysis:PAY-LEG', legacyAnalysis);

    // Watch with missing createdAt (must NEVER get a fabricated collection date!)
    const watchNoTimestamp: WatchSubscription = {
      watchId: 'w-legacy-no-ts',
      cloudId: 'site-1',
      watchType: 'issue',
      targetKey: 'PAY-LEG',
      ownerAccountId: 'acc-no-ts',
      createdAt: '',
      enabled: true,
      mode: 'live',
    };

    // Watch with genuine historical createdAt
    const watchWithTs: WatchSubscription = {
      watchId: 'w-legacy-ts',
      cloudId: 'site-1',
      watchType: 'issue',
      targetKey: 'PAY-LEG',
      ownerAccountId: 'acc-with-ts',
      createdAt: '2025-01-15T00:00:00.000Z',
      enabled: true,
      mode: 'live',
    };
    mockKvsStore.set('ripplemap:cw:site-1:watches', [watchNoTimestamp, watchWithTs]);

    // Step A: Migrate without live Jira calls -> never invents timestamps, strips unverified cache names
    const mig1 = await migrateLegacyPersonalData({ verifyLegacyAccounts: false });
    expect(mig1.ran).toBe(true);
    expect(mig1.state.status).toBe('completed');

    const cleanedCache = mockKvsStore.get('ripplemap:analysis:PAY-LEG') as ImpactAnalysis;
    expect(cleanedCache.rootIssue.assigneeName).toBeUndefined();
    expect(cleanedCache.rootIssue.reporterName).toBeUndefined();
    expect(cleanedCache.nodes.find((n) => n.id === 'user:acc-leg-1')?.label).toBe('Atlassian User');

    const noTsRec = await getPrivacyRegistryRecord('acc-no-ts');
    expect(noTsRec?.earliestRetrievedAt).toBeNull();
    expect(noTsRec?.legacyEarliestRecordTimestamp).toBeUndefined();
    expect(noTsRec?.hasLegacyUnknownTimestamp).toBe(true);

    const withTsRec = await getPrivacyRegistryRecord('acc-with-ts');
    expect(withTsRec?.earliestRetrievedAt).toBeNull();
    expect(withTsRec?.legacyEarliestRecordTimestamp).toBe('2025-01-15T00:00:00.000Z');
    expect(withTsRec?.hasLegacyUnknownTimestamp).toBe(true);

    // Reporting without verifying Jira: acc-no-ts MUST NOT receive a fabricated date!
    mockReportPersonalData.mockResolvedValue([]);
    const run1 = await runPrivacyReportingCycle({
      now: new Date('2026-03-01T00:00:00.000Z'),
      verifyLegacyAccounts: false,
    });
    const reportedIds = (mockReportPersonalData.mock.calls[0][0] as Array<{ accountId: string; updatedAt: string }>).map(
      (r) => r.accountId
    );
    expect(reportedIds).not.toContain('acc-no-ts');
    expect(reportedIds).toContain('acc-with-ts');
    expect(run1.pendingRetryAccounts).toContain('acc-no-ts');

    // Idempotent second call without force skips migration
    const mig2 = await migrateLegacyPersonalData({ verifyLegacyAccounts: false });
    expect(mig2.ran).toBe(false);
    expect(await listPrivacyRegistryRecords()).toHaveLength(4);
  });

  it('records genuine retrieval timestamp when legacy records are live-verified via Jira asApp and processes mixed updated/closed responses', async () => {
    mockKvsStore.set('ripplemap:cw:site-1:watches', [
      {
        watchId: 'w-leg-live',
        cloudId: 'site-1',
        watchType: 'issue',
        targetKey: 'PAY-400',
        ownerAccountId: 'acc-leg-verify',
        createdAt: '',
        enabled: true,
        mode: 'live',
      } satisfies WatchSubscription,
    ]);

    const verifiedAt = new Date('2026-03-10T12:00:00.000Z');
    mockAsAppRequestJira.mockResolvedValueOnce(
      new Response(JSON.stringify({ accountId: 'acc-leg-verify', displayName: 'Verified Legacy User' }), {
        status: 200,
      })
    );

    const mig = await migrateLegacyPersonalData({
      now: verifiedAt,
      verifyLegacyAccounts: true,
    });
    expect(mig.ran).toBe(true);
    expect(mockAsAppRequestJira).toHaveBeenCalledTimes(1);

    const rec = await getPrivacyRegistryRecord('acc-leg-verify');
    expect(rec?.earliestRetrievedAt).toBe(verifiedAt.toISOString());
    expect(rec?.hasLegacyUnknownTimestamp).toBe(false);

    // Register a second active user and handle mixed updated + closed updates from reportPersonalData
    await saveAnalysis(buildLiveAnalysis('PAY-401', 'acc-mixed-closed', 'Gone User', verifiedAt.toISOString()));
    mockReportPersonalData.mockResolvedValueOnce([
      { accountId: 'acc-leg-verify', status: 'updated' },
      { accountId: 'acc-mixed-closed', status: 'closed' },
    ]);
    mockAsAppRequestJira.mockResolvedValueOnce(
      new Response(JSON.stringify({ accountId: 'acc-leg-verify', displayName: 'Refreshed Legacy Name' }), {
        status: 200,
      })
    );

    const summary = await runPrivacyReportingCycle({
      now: new Date('2026-03-11T00:00:00.000Z'),
      verifyLegacyAccounts: false,
      retryDelayMs: 0,
    });
    expect(summary.updatedAccountsHandled).toContain('acc-leg-verify');
    expect(summary.closedAccountsHandled).toContain('acc-mixed-closed');
    expect(await getPrivacyRegistryRecord('acc-mixed-closed')).toBeUndefined();
    expect(await getPrivacyRegistryRecord('acc-leg-verify')).toBeDefined();
  });
});
