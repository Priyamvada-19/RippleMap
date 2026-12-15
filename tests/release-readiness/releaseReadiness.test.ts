import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  actionCalculateReleaseReadiness,
  actionCreateRemediationIssue,
  actionGetReleaseIssues,
  actionGetReviewPassportStatus,
} from '../../src/actions/rovoActions';
import type {
  ChangeReviewPassport,
  ChangeWatchRecord,
  ImpactAnalysis,
  IntegrationStatus,
  JiraIssueRaw,
} from '../../src/models/index';
import {
  handleAssessReleaseReadiness,
  handleListProjectVersions,
  handleListReleaseProjects,
} from '../../src/resolvers/ripplemapResolver';
import { fetchReleaseScopedIssues } from '../../src/services/jira/jiraService';
import {
  evaluateReleaseReadiness,
  normalizeJiraIssuesToReleaseDetails,
} from '../../src/services/release-readiness/releaseReadinessCore';
import {
  saveTenantCachedAnalysis,
  upsertTenantChangeRecord,
  upsertTenantPassport,
} from '../../src/storage/kvsStore';
import {
  DEMO_ANALYSES,
  DEMO_CHANGE_WATCH_INITIAL,
  DEMO_PASSPORTS_INITIAL,
} from '../../static/ripplemap-ui/src/demo/sampleOrg';
import { runDemoReleaseReadiness } from '../../static/ripplemap-ui/src/services/releaseReadinessClient';

function jsonResponse(ok: boolean, status: number, body: unknown) {
  return {
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function makeIntegration(
  id: IntegrationStatus['id'],
  status: IntegrationStatus['status'],
  detail = `${id} ${status}`
): IntegrationStatus {
  return {
    id,
    name: id,
    status,
    detail,
    lastCheckedAt: '2026-12-10T10:00:00Z',
    scopesRequired: [],
  };
}

function makeAnalysis(issueKey: string, score: number, riskLevel: ImpactAnalysis['risk']['riskLevel']): ImpactAnalysis {
  return {
    analysisId: `an-${issueKey}`,
    analyzedAt: '2026-12-10T09:00:00Z',
    mode: 'live',
    rootIssue: {
      id: `id-${issueKey}`,
      key: issueKey,
      summary: `Summary for ${issueKey}`,
      description: 'Desc',
      issueType: 'Story',
      status: 'In Progress',
      priority: score >= 80 ? 'Highest' : 'High',
      projectKey: issueKey.split('-')[0] === 'PAY' ? 'PAYMENTS' : issueKey.split('-')[0],
      projectName: 'Payments Core',
      assigneeName: 'Maya Lin',
      components: ['payment-auth-gateway'],
      fixVersions: ['Payment Platform v2.4'],
      labels: [],
      updatedAt: '2026-12-10T09:00:00Z',
      createdAt: '2026-12-01T09:00:00Z',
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
        status: 'In Progress',
        impactExplanation: 'Root issue',
        relationshipToRoot: 'Source',
        evidenceIds: ['ev-1'],
      },
    ],
    edges: [],
    teams: [
      {
        id: 'team:backend',
        name: 'Backend Engineering',
        sourceSystem: 'teamwork_graph',
        verified: true,
        leadName: 'Maya Lin',
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: riskLevel,
        reason: 'Verified Teamwork Graph ownership',
      },
    ],
    risk: {
      overallScore: score,
      riskLevel,
      confidenceScore: 85,
      confidenceLevel: 'High',
      confidenceReason: 'Verified sources',
      summary: `Score ${score}`,
      factors: [],
      missingEvidenceNotes: [],
      classificationNotice: 'Deterministic score',
    },
    recommendations: [],
    evidence: [
      {
        id: 'ev-1',
        sourceSystem: 'jira',
        sourceType: 'Jira Issue',
        sourceKey: issueKey,
        title: issueKey,
        summary: 'Root Jira issue',
        verified: true,
      },
    ],
    integrations: [],
    fourQuestions: {
      whatAffected: '1 issue',
      whyAffected: 'Direct',
      whoNeedsToKnow: 'Backend',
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

function makeRawIssue(overrides: {
  key: string;
  projectKey?: string;
  fixVersion?: string;
  status?: string;
  statusCategory?: string;
  resolution?: string | null;
  priority?: string;
  assignee?: string | null;
  issuelinks?: JiraIssueRaw['fields']['issuelinks'];
  subtasks?: JiraIssueRaw['fields']['subtasks'];
}): JiraIssueRaw {
  return {
    id: `id-${overrides.key}`,
    key: overrides.key,
    fields: {
      summary: `Summary for ${overrides.key}`,
      issuetype: { name: 'Story' },
      status: {
        name: overrides.status ?? 'In Progress',
        statusCategory: { key: overrides.statusCategory ?? 'indeterminate' },
      },
      priority: { name: overrides.priority ?? 'High' },
      resolution: overrides.resolution ? { name: overrides.resolution } : null,
      project: {
        key: overrides.projectKey ?? 'PAYMENTS',
        name: 'Payments Core',
      },
      assignee:
        overrides.assignee === null
          ? null
          : { accountId: 'acc-1', displayName: overrides.assignee ?? 'Maya Lin' },
      components: [{ name: 'payment-auth-gateway' }],
      fixVersions: overrides.fixVersion ? [{ name: overrides.fixVersion }] : [],
      labels: [],
      updated: '2026-12-10T09:00:00Z',
      subtasks: overrides.subtasks ?? [],
      issuelinks: overrides.issuelinks ?? [],
    },
  };
}

function makePassport(overrides: {
  passportId: string;
  issueKey: string;
  projectKey?: string;
  workflowStatus: ChangeReviewPassport['workflowStatus'];
  requiresReassessment?: boolean;
}): ChangeReviewPassport {
  const analysis = makeAnalysis(overrides.issueKey, 65, 'High');
  return {
    passportId: overrides.passportId,
    cloudId: 'tenant-1',
    title: `Passport ${overrides.issueKey}`,
    sourceOrigin: 'impact_analysis',
    issueId: `id-${overrides.issueKey}`,
    issueKey: overrides.issueKey,
    projectKey: overrides.projectKey ?? 'PAYMENTS',
    projectName: 'Payments Core',
    changeOwnerAccountId: 'user-1',
    changeOwnerName: 'Maya Lin',
    changeDescription: 'Change description',
    authorAccountId: 'user-1',
    authorDisplayName: 'Maya Lin',
    authorVerifiedIdentity: true,
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    workflowStatus: overrides.workflowStatus,
    requiresReassessment: Boolean(overrides.requiresReassessment),
    analysisVersion: 1,
    analysis,
    snapshots: [],
    changeWatchEvents: [],
    reviewers: [
      {
        accountId: 'user-2',
        displayName: 'Arjun Mehta',
        verifiedIdentity: true,
        assignedAt: '2026-12-09T10:00:00Z',
        assignedByAccountId: 'user-1',
      },
    ],
    decisions:
      overrides.workflowStatus === 'APPROVED' || overrides.workflowStatus === 'VERIFIED'
        ? [
            {
              decisionId: 'dec-1',
              reviewerAccountId: 'user-2',
              reviewerDisplayName: 'Arjun Mehta',
              verifiedIdentity: true,
              decision: 'approved',
              comment: 'Approved',
              evidenceRefs: ['ev-1'],
              outstandingConcerns: [],
              analysisVersion: 1,
              decidedAt: '2026-12-10T09:30:00Z',
              decisionNotice: 'Verified',
            },
          ]
        : [],
    auditHistory: [],
    confluencePublication: { status: 'not_published' },
    mode: 'live',
  };
}

describe('RippleMap Release Readiness Agent', () => {
  beforeEach(() => {
    mockKvsStore.clear();
    mockRequestJira.mockReset();
    mockRequestConfluence.mockReset();
    mockRequestTeamworkGraph.mockReset();
    mockAnalyzeJiraIssueImpact.mockReset();
  });

  it('1 & 2. Retrieves and strictly filters Jira release-scoped issues without pulling unrelated projects or versions', async () => {
    mockRequestJira.mockImplementation(async (url: string) => {
      if (url.includes('/rest/api/3/serverInfo')) {
        return jsonResponse(true, 200, { baseUrl: 'https://example.atlassian.net' });
      }
      if (url.includes('/rest/api/3/project/PAYMENTS/versions')) {
        return jsonResponse(true, 200, [
          { id: 'v24', name: 'Payment Platform v2.4', released: false, releaseDate: '2026-12-18' },
        ]);
      }
      if (url.includes('/rest/api/3/project/PAYMENTS')) {
        return jsonResponse(true, 200, { key: 'PAYMENTS', name: 'Payments Core', components: [], versions: [] });
      }
      if (url.includes('/rest/api/3/search/jql')) {
        return jsonResponse(true, 200, {
          issues: [
            makeRawIssue({ key: 'PAY-104', projectKey: 'PAYMENTS', fixVersion: 'Payment Platform v2.4' }),
            makeRawIssue({ key: 'OTHER-9', projectKey: 'OTHER', fixVersion: 'Payment Platform v2.4' }),
            makeRawIssue({ key: 'PAY-200', projectKey: 'PAYMENTS', fixVersion: 'Unrelated v1.0' }),
          ],
        });
      }
      return jsonResponse(false, 404, {});
    });

    const scope = await fetchReleaseScopedIssues({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
    });

    expect(scope.ok).toBe(true);
    expect(scope.releaseFound).toBe(true);
    expect(scope.issues.map((i) => i.key)).toEqual(['PAY-104']);

    const actionRes = await actionGetReleaseIssues({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
    });
    expect(actionRes).toMatchObject({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
      totalIssues: 1,
    });
  });

  it('3. Handles missing release info or unverified Fix Version cleanly without fabricating scope', async () => {
    const missingReleaseAction = await actionGetReleaseIssues({ projectKey: 'PAYMENTS' });
    expect(missingReleaseAction).toMatchObject({ status: 'error' });

    const missingProjectCalc = await actionCalculateReleaseReadiness({
      releaseName: 'Payment Platform v2.4',
    });
    expect(missingProjectCalc).toMatchObject({ status: 'error' });

    const resolverMissing = await handleAssessReleaseReadiness({ projectKey: 'PAYMENTS', releaseName: '' });
    expect(resolverMissing.ok).toBe(false);
  });

  it('4 & 5. Identifies unresolved critical blockers, blocking dependency chains, and deterministic risk scores -> NOT_READY', () => {
    const blockerIssue = makeRawIssue({
      key: 'PAY-104',
      fixVersion: 'Payment Platform v2.4',
      status: 'In Progress',
      priority: 'Highest',
      issuelinks: [
        {
          id: 'l-1',
          type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
          outwardIssue: {
            id: 'id-chk',
            key: 'CHK-218',
            fields: {
              summary: 'Checkout 3DS retry',
              status: { name: 'To Do', statusCategory: { key: 'new' } },
              priority: { name: 'High' },
              project: { key: 'CHECKOUT', name: 'Checkout' },
            },
          },
        },
      ],
    });

    const report = evaluateReleaseReadiness({
      mode: 'live',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      releaseName: 'Payment Platform v2.4',
      releaseFound: true,
      jiraAvailable: true,
      issues: normalizeJiraIssuesToReleaseDetails([blockerIssue], 'https://example.atlassian.net'),
      analyses: [makeAnalysis('PAY-104', 84, 'Critical')],
      confluenceStatus: makeIntegration('confluence', 'connected'),
      confluencePages: [{ id: 'doc-1', title: 'Payment Auth Spec' }],
      teamworkGraphStatus: makeIntegration('teamwork_graph', 'connected'),
      changeWatchRecords: [],
      changeWatchNotifications: [],
      passports: [],
    });

    expect(report.classification).toBe('NOT_READY');
    expect(report.overallRiskScore).toBe(84);
    expect(report.blockingConditions.some((b) => b.ruleId === 'RULE_CRITICAL_PRIORITY_UNRESOLVED')).toBe(true);
    expect(report.blockingConditions.some((b) => b.ruleId === 'RULE_ACTIVE_BLOCKING_LINKS')).toBe(true);
    expect(report.blockingConditions.some((b) => b.ruleId === 'RULE_CRITICAL_RISK_SCORE')).toBe(true);
    expect(report.dimensions.dependencyReadiness.crossProjectDependencies[0]).toMatchObject({
      projectKey: 'CHECKOUT',
      issueKeys: ['CHK-218'],
    });
  });

  it('6. Assesses Change Review Passports for missing, incomplete, CHANGES_REQUESTED, and requiresReassessment', async () => {
    const pApproved = makePassport({
      passportId: 'crp-1',
      issueKey: 'PAY-101',
      workflowStatus: 'APPROVED',
      requiresReassessment: true,
    });
    const pChangesReq = makePassport({
      passportId: 'crp-2',
      issueKey: 'PAY-102',
      workflowStatus: 'CHANGES_REQUESTED',
    });
    await upsertTenantPassport('tenant-1', pApproved);
    await upsertTenantPassport('tenant-1', pChangesReq);

    mockRequestJira.mockImplementation(async (url: string) => {
      if (url.includes('/rest/api/3/project/PAYMENTS/versions')) {
        return jsonResponse(true, 200, [{ id: 'v1', name: 'Payment Platform v2.4' }]);
      }
      if (url.includes('/rest/api/3/project/PAYMENTS')) {
        return jsonResponse(true, 200, { key: 'PAYMENTS', name: 'Payments Core', components: [], versions: [] });
      }
      if (url.includes('/rest/api/3/search/jql')) {
        return jsonResponse(true, 200, {
          issues: [
            makeRawIssue({ key: 'PAY-101', fixVersion: 'Payment Platform v2.4', priority: 'High' }),
            makeRawIssue({ key: 'PAY-102', fixVersion: 'Payment Platform v2.4', priority: 'High' }),
            makeRawIssue({ key: 'PAY-103', fixVersion: 'Payment Platform v2.4', priority: 'High' }),
          ],
        });
      }
      return jsonResponse(true, 200, { baseUrl: 'https://example.atlassian.net' });
    });

    const passportStatus = await actionGetReviewPassportStatus(
      { projectKey: 'PAYMENTS', releaseName: 'Payment Platform v2.4' },
      { actorAccountId: 'user-1', cloudId: 'tenant-1' }
    );

    expect(passportStatus).toMatchObject({
      totalPassports: 2,
      missingHighPriorityPassports: ['PAY-103'],
      summary: {
        changesRequested: 1,
        approved: 1,
        requiringReassessment: 1,
      },
    });
  });

  it('7. Integrates Change Watch escalations and NEVER reports queued or processing events as analyzed changes', () => {
    const issue = makeRawIssue({
      key: 'PAY-110',
      fixVersion: 'Payment Platform v2.4',
      status: 'Done',
      statusCategory: 'done',
      resolution: 'Done',
      priority: 'Medium',
    });

    const queuedRecord: ChangeWatchRecord = {
      changeId: 'cw-queued',
      eventId: 'ev-q',
      cloudId: 'tenant-1',
      eventType: 'avi:jira:updated:issue',
      issueId: 'id-PAY-110',
      issueKey: 'PAY-110',
      issueSummary: 'Summary',
      projectKey: 'PAYMENTS',
      matchedWatchIds: ['w-1'],
      watcherAccountIds: ['user-1'],
      detectedAt: '2026-12-10T10:00:00Z',
      primaryCategory: 'dependency',
      changedFields: [{ field: 'Link', fieldId: 'issuelinks', category: 'dependency', significance: 'high' }],
      impactStatus: 'queued',
      evidenceIds: [],
      evidenceSummaries: [],
      mode: 'live',
    };

    const processingRecord: ChangeWatchRecord = {
      ...queuedRecord,
      changeId: 'cw-proc',
      eventId: 'ev-p',
      impactStatus: 'processing',
    };

    const reportQueuedOnly = evaluateReleaseReadiness({
      mode: 'live',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      releaseName: 'Payment Platform v2.4',
      releaseFound: true,
      jiraAvailable: true,
      issues: normalizeJiraIssuesToReleaseDetails([issue]),
      analyses: [makeAnalysis('PAY-110', 30, 'Medium')],
      confluenceStatus: makeIntegration('confluence', 'connected'),
      confluencePages: [{ id: 'd-1', title: 'Release Plan' }],
      teamworkGraphStatus: makeIntegration('teamwork_graph', 'connected'),
      changeWatchRecords: [queuedRecord, processingRecord],
      changeWatchNotifications: [],
      passports: [makePassport({ passportId: 'p-110', issueKey: 'PAY-110', workflowStatus: 'APPROVED' })],
    });

    expect(reportQueuedOnly.dimensions.changeWatch.recentChangesCount).toBe(0);
    expect(reportQueuedOnly.dimensions.changeWatch.queuedEventsCount).toBe(2);
    expect(reportQueuedOnly.dimensions.changeWatch.items).toHaveLength(0);
    expect(reportQueuedOnly.classification).toBe('AT_RISK');
  });

  it('8. Clearly distinguishes inaccessible/unauthorized Confluence docs from actually missing docs', () => {
    const cleanIssue = makeRawIssue({
      key: 'PAY-120',
      fixVersion: 'Payment Platform v2.4',
      status: 'Done',
      statusCategory: 'done',
      resolution: 'Done',
      priority: 'Medium',
    });

    const unauthorizedDocsReport = evaluateReleaseReadiness({
      mode: 'live',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      releaseName: 'Payment Platform v2.4',
      releaseFound: true,
      jiraAvailable: true,
      issues: normalizeJiraIssuesToReleaseDetails([cleanIssue]),
      analyses: [makeAnalysis('PAY-120', 22, 'Low')],
      confluenceStatus: makeIntegration('confluence', 'awaiting_authorization', '403 scope missing'),
      confluencePages: [],
      teamworkGraphStatus: makeIntegration('teamwork_graph', 'connected'),
      changeWatchRecords: [],
      changeWatchNotifications: [],
      passports: [makePassport({ passportId: 'p-1', issueKey: 'PAY-120', workflowStatus: 'APPROVED' })],
    });

    expect(unauthorizedDocsReport.dimensions.documentationReadiness.status).toBe('awaiting_authorization');
    expect(unauthorizedDocsReport.dimensions.documentationReadiness.detail).toContain('unauthorized');
    expect(unauthorizedDocsReport.classification).toBe('AT_RISK');

    const missingDocsReport = evaluateReleaseReadiness(
      {
        mode: 'live',
        projectKey: 'PAYMENTS',
        projectName: 'Payments Core',
        releaseName: 'Payment Platform v2.4',
        releaseFound: true,
        jiraAvailable: true,
        issues: normalizeJiraIssuesToReleaseDetails([cleanIssue]),
        analyses: [makeAnalysis('PAY-120', 22, 'Low')],
        confluenceStatus: makeIntegration('confluence', 'connected'),
        confluencePages: [],
        teamworkGraphStatus: makeIntegration('teamwork_graph', 'connected'),
        changeWatchRecords: [],
        changeWatchNotifications: [],
        passports: [makePassport({ passportId: 'p-1', issueKey: 'PAY-120', workflowStatus: 'APPROVED' })],
      },
      { requireConfluenceDocumentation: true }
    );

    expect(missingDocsReport.dimensions.documentationReadiness.status).toBe('missing_docs');
    expect(missingDocsReport.classification).toBe('NOT_READY');
  });

  it('9, 10 & 11. Produces READY (with disclaimer), AT_RISK, NOT_READY, INSUFFICIENT_DATA & accurate evidence coverage', () => {
    const doneIssue = makeRawIssue({
      key: 'PAY-95',
      fixVersion: 'Payment Platform v2.3',
      status: 'Done',
      statusCategory: 'done',
      resolution: 'Done',
      priority: 'Medium',
    });

    const readyReport = evaluateReleaseReadiness({
      mode: 'live',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      releaseName: 'Payment Platform v2.3',
      releaseFound: true,
      jiraAvailable: true,
      issues: normalizeJiraIssuesToReleaseDetails([doneIssue]),
      analyses: [makeAnalysis('PAY-95', 20, 'Low')],
      confluenceStatus: makeIntegration('confluence', 'connected'),
      confluencePages: [{ id: 'doc-95', title: 'v2.3 Release Sign-off' }],
      teamworkGraphStatus: makeIntegration('teamwork_graph', 'connected'),
      changeWatchRecords: [],
      changeWatchNotifications: [],
      passports: [makePassport({ passportId: 'p-95', issueKey: 'PAY-95', workflowStatus: 'APPROVED' })],
    });

    expect(readyReport.classification).toBe('READY');
    expect(readyReport.disclaimer).toContain('does not guarantee a successful production deployment');
    expect(readyReport.evidenceCoverage.coveragePercent).toBe(100);
    expect(readyReport.formattedReport).toContain('### RELEASE READINESS REPORT');

    const insufficientReport = evaluateReleaseReadiness({
      mode: 'live',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      releaseName: 'Payment Platform v2.4',
      releaseFound: true,
      jiraAvailable: true,
      issues: normalizeJiraIssuesToReleaseDetails([doneIssue]),
      analyses: [],
      confluenceStatus: makeIntegration('confluence', 'unavailable', '503'),
      confluencePages: [],
      teamworkGraphStatus: makeIntegration('teamwork_graph', 'unavailable', '503'),
      changeWatchRecords: [],
      changeWatchNotifications: [],
      changeWatchAvailable: false,
      passports: [],
      passportsAvailable: false,
    });

    expect(insufficientReport.classification).toBe('INSUFFICIENT_DATA');
    expect(insufficientReport.evidenceCoverage.coveragePercent).toBeLessThan(45);
    expect(insufficientReport.evidenceCoverage.unavailableSources.length).toBeGreaterThanOrEqual(4);
  });

  it('12. Preserves human-in-the-loop confirmation before creating any Jira remediation issue', async () => {
    const res = await actionCreateRemediationIssue({
      projectKey: 'PAYMENTS',
      summary: 'Follow up release blocker CHK-218',
      description: 'Verify 401 retry before Payment Platform v2.4.',
      confirmed: false,
    });
    expect(res).toMatchObject({
      status: 'confirmation_required',
    });
    expect(mockRequestJira).not.toHaveBeenCalled();
  });

  it('13. Demo Mode dynamically evaluates seeded data, clearly labels DEMO DATA, and isolates live state', async () => {
    const demoNotReady = runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    });

    expect(demoNotReady.mode).toBe('demo');
    expect(demoNotReady.isDemoData).toBe(true);
    expect(demoNotReady.classification).toBe('NOT_READY');
    expect(demoNotReady.readinessSummary).toContain('DEMO DATA');
    expect(demoNotReady.formattedReport).toContain('DEMO DATA');
    expect(demoNotReady.issues.map((i) => i.key)).toEqual(['PAY-104', 'PAY-119', 'PAY-98']);
    expect(demoNotReady.dimensions.teamReadiness.unassignedIssueKeys).toContain('PAY-119');
    expect(demoNotReady.dimensions.issueCompletion.incompleteSubtasksCount).toBe(2);

    const demoReady = runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.3',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    });

    expect(demoReady.isDemoData).toBe(true);
    expect(demoReady.classification).toBe('READY');
    expect(mockKvsStore.size).toBe(0);
  });

  it('Live service + resolvers coordinate projects, versions, and full assessment cleanly', async () => {
    const cachedPay = makeAnalysis('PAY-104', 82, 'Critical');
    await saveTenantCachedAnalysis('tenant-1', cachedPay);
    await upsertTenantChangeRecord('tenant-1', {
      changeId: 'cw-1',
      eventId: 'ev-1',
      cloudId: 'tenant-1',
      eventType: 'avi:jira:updated:issue',
      issueId: 'id-PAY-104',
      issueKey: 'PAY-104',
      issueSummary: 'OAuth2 rotation',
      projectKey: 'PAYMENTS',
      matchedWatchIds: ['w-1'],
      watcherAccountIds: ['user-1'],
      detectedAt: '2026-12-10T08:00:00Z',
      primaryCategory: 'priority',
      changedFields: [{ field: 'priority', fieldId: 'priority', category: 'priority', significance: 'high' }],
      impactStatus: 'risk_increased',
      comparison: {
        comparable: true,
        isFirstAssessment: false,
        previousRiskScore: 70,
        previousRiskLevel: 'High',
        newRiskScore: 82,
        newRiskLevel: 'Critical',
        riskDelta: 12,
        newConfidenceScore: 88,
        newlyDetectedDependencies: ['CHK-218'],
        removedDependencies: [],
        changedRelationships: [],
        newlyAffectedTeams: ['Backend Engineering'],
        changedRiskContributions: [],
        evidenceAvailabilityChanges: [],
      },
      evidenceIds: [],
      evidenceSummaries: [],
      mode: 'live',
    });

    mockRequestJira.mockImplementation(async (url: string) => {
      if (url.includes('/rest/api/3/project/search')) {
        return jsonResponse(true, 200, {
          values: [{ id: 'p-1', key: 'PAYMENTS', name: 'Payments Core' }],
        });
      }
      if (url.includes('/rest/api/3/project/PAYMENTS/versions')) {
        return jsonResponse(true, 200, [
          { id: 'v24', name: 'Payment Platform v2.4', released: false },
        ]);
      }
      if (url.includes('/rest/api/3/project/PAYMENTS')) {
        return jsonResponse(true, 200, { key: 'PAYMENTS', name: 'Payments Core', components: [], versions: [] });
      }
      if (url.includes('/rest/api/3/search/jql')) {
        return jsonResponse(true, 200, {
          issues: [
            makeRawIssue({
              key: 'PAY-104',
              projectKey: 'PAYMENTS',
              fixVersion: 'Payment Platform v2.4',
              priority: 'Highest',
              status: 'In Progress',
            }),
          ],
        });
      }
      if (url.includes('/rest/api/3/myself')) {
        return jsonResponse(true, 200, { displayName: 'Maya Lin', accountId: 'user-1' });
      }
      if (url.includes('/rest/api/3/serverInfo')) {
        return jsonResponse(true, 200, { baseUrl: 'https://example.atlassian.net' });
      }
      return jsonResponse(false, 404, {});
    });

    mockRequestConfluence.mockResolvedValue(
      jsonResponse(true, 200, {
        results: [
          {
            content: { id: 'c-1', title: 'Payment Platform v2.4 Runbook' },
            excerpt: 'Runbook',
          },
        ],
      })
    );

    mockRequestTeamworkGraph.mockResolvedValue(
      jsonResponse(true, 200, { data: { team: { atlassianUserInTeams: { edges: [] } } } })
    );

    const projectsRes = await handleListReleaseProjects();
    expect(projectsRes.ok).toBe(true);
    expect(projectsRes.data?.projects[0]?.key).toBe('PAYMENTS');

    const versionsRes = await handleListProjectVersions({ projectKey: 'PAYMENTS' });
    expect(versionsRes.ok).toBe(true);
    expect(versionsRes.data?.versions[0]?.name).toBe('Payment Platform v2.4');

    const assessRes = await handleAssessReleaseReadiness(
      { projectKey: 'PAYMENTS', releaseName: 'Payment Platform v2.4' },
      { cloudId: 'tenant-1', accountId: 'user-1' }
    );
    expect(assessRes.ok).toBe(true);
    expect(assessRes.data?.classification).toBe('NOT_READY');
    expect(assessRes.data?.dimensions.changeWatch.riskEscalationsCount).toBe(1);
    expect(assessRes.data?.dimensions.documentationReadiness.documents).toHaveLength(1);
  });
});
