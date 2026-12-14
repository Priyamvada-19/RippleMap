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

import type { ImpactAnalysis, WhatIfSimulationResult } from '../../src/models/index';
import {
  handleAssignPassportReviewer,
  handleCreatePassport,
  handleGetPassport,
  handleListPassports,
  handlePublishPassportToConfluence,
  handleRecordPassportDecision,
  handleTransitionPassportStatus,
} from '../../src/resolvers/ripplemapResolver';
import { processJiraTriggerEvent } from '../../src/services/change-watch/changeWatchService';
import { createWatchSubscription } from '../../src/services/change-watch/watchService';
import {
  applyWorkflowTransition,
  buildPassportConfluenceXhtml,
  isValidWorkflowTransition,
} from '../../src/services/passport/passportCore';
import {
  assignLivePassportReviewer,
  attachLiveWhatIfToPassport,
  createLivePassport,
  createLivePassportJiraTask,
  getUserPassport,
  listUserPassports,
  previewLivePassportConfluence,
  publishLivePassportToConfluence,
  reassessLivePassport,
  recordLivePassportDecision,
  reopenLivePassport,
  transitionLivePassportStatus,
} from '../../src/services/passport/passportService';
import { assessRisk } from '../../src/services/risk-engine/riskEngine';
import {
  getTenantNotifications,
  saveTenantCachedAnalysis,
  upsertTenantChangeRecord,
  upsertTenantPassport,
} from '../../src/storage/kvsStore';
import { DEFAULT_SETTINGS } from '../../src/utils/validation';

function makeAnalysis(overrides?: {
  issueKey?: string;
  score?: number;
  riskLevel?: ImpactAnalysis['risk']['riskLevel'];
  extraNodes?: ImpactAnalysis['nodes'];
  mode?: 'live' | 'demo';
}): ImpactAnalysis {
  const issueKey = overrides?.issueKey ?? 'PAY-104';
  const score = overrides?.score ?? 74;
  const riskLevel = overrides?.riskLevel ?? 'High';
  const nodes: ImpactAnalysis['nodes'] = [
    {
      id: `issue:${issueKey}`,
      key: issueKey,
      label: `${issueKey} · Update payment auth flow`,
      entityType: 'issue',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      riskLevel,
      riskScore: score,
      ownerName: 'Maya Lin',
      projectKey: 'PAYMENTS',
      url: `https://example.atlassian.net/browse/${issueKey}`,
      impactExplanation: 'Root change issue.',
      relationshipToRoot: 'Source Change',
      evidenceIds: ['ev-root'],
    },
    {
      id: 'issue:AUTH-42',
      key: 'AUTH-42',
      label: 'AUTH-42 · Rotate signing keys',
      entityType: 'issue',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      riskLevel: 'High',
      riskScore: 71,
      ownerName: 'Arjun Mehta',
      projectKey: 'AUTH',
      url: 'https://example.atlassian.net/browse/AUTH-42',
      impactExplanation: 'Direct dependency.',
      relationshipToRoot: 'depends on',
      evidenceIds: ['ev-auth'],
    },
    ...(overrides?.extraNodes ?? []),
  ];

  const teams: ImpactAnalysis['teams'] = [
    {
      id: 'team:payments',
      name: 'Backend Engineering',
      sourceSystem: 'teamwork_graph',
      verified: true,
      leadName: 'Maya Lin',
      impactedNodeCount: 1,
      directImpactCount: 1,
      inferredImpactCount: 0,
      highestRisk: riskLevel,
      reason: 'Owns PAYMENTS.',
    },
    {
      id: 'team:security',
      name: 'Security Engineering',
      sourceSystem: 'teamwork_graph',
      verified: true,
      leadName: 'Arjun Mehta',
      impactedNodeCount: 1,
      directImpactCount: 1,
      inferredImpactCount: 0,
      highestRisk: 'High',
      reason: 'Owns AUTH-42.',
    },
  ];

  const evidence: ImpactAnalysis['evidence'] = [
    {
      id: 'ev-root',
      sourceSystem: 'jira',
      sourceType: 'Jira Issue',
      sourceKey: issueKey,
      title: `${issueKey}: Update payment auth flow`,
      summary: 'Verified Jira issue record.',
      url: `https://example.atlassian.net/browse/${issueKey}`,
      verified: true,
      timestamp: '2026-12-10T10:00:00Z',
    },
    {
      id: 'ev-auth',
      sourceSystem: 'jira',
      sourceType: 'Jira Issue Link',
      sourceKey: 'AUTH-42',
      title: `${issueKey} depends on AUTH-42`,
      summary: 'Verified dependency link.',
      url: 'https://example.atlassian.net/browse/AUTH-42',
      verified: true,
      timestamp: '2026-12-10T10:00:00Z',
    },
  ];

  const assessed = assessRisk(
    {
      rootIssue: {
        key: issueKey,
        summary: 'Update payment auth flow',
        priority: 'Highest',
        status: 'In Progress',
        dueDate: '2026-12-12',
        fixVersions: ['2026.12-Release-1'],
        labels: ['auth'],
        updatedAt: '2026-12-10T10:00:00Z',
      },
      nodes,
      edges: [
        {
          id: 'edge-1',
          source: `issue:${issueKey}`,
          target: 'issue:AUTH-42',
          relationship: 'DEPENDS_ON',
          label: 'depends on',
          tier: 'direct',
          sourceSystem: 'jira',
          verified: true,
          evidenceId: 'ev-auth',
        },
      ],
      teams,
      evidence,
      hasConfluenceAccess: true,
      hasTeamworkGraphAccess: true,
      weights: DEFAULT_SETTINGS.weights,
      staleDependencyDays: DEFAULT_SETTINGS.staleDependencyDays,
    },
    '2026-12-10T10:00:00Z'
  );

  return {
    analysisId: `analysis-${issueKey}-${score}`,
    analyzedAt: '2026-12-10T10:00:00Z',
    mode: overrides?.mode ?? 'live',
    rootIssue: {
      id: '104',
      key: issueKey,
      summary: 'Update payment auth flow',
      description: 'Replace static bearer tokens with rotating OAuth2 tokens.',
      issueType: 'Story',
      status: 'In Progress',
      priority: 'Highest',
      projectKey: 'PAYMENTS',
      projectName: 'Payments Core',
      assigneeName: 'Maya Lin',
      assigneeAccountId: 'acct-maya',
      components: ['payment-auth-gateway'],
      fixVersions: ['2026.12-Release-1'],
      labels: ['auth'],
      updatedAt: '2026-12-10T10:00:00Z',
      createdAt: '2026-12-01T10:00:00Z',
      url: `https://example.atlassian.net/browse/${issueKey}`,
    },
    nodes,
    edges: [
      {
        id: 'edge-1',
        source: `issue:${issueKey}`,
        target: 'issue:AUTH-42',
        relationship: 'DEPENDS_ON',
        label: 'depends on',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        evidenceId: 'ev-auth',
      },
    ],
    teams,
    risk: {
      ...assessed,
      overallScore: score,
      riskLevel,
    },
    recommendations: [
      {
        id: 'rec-sec-1',
        title: 'Run Security Review',
        explanation: 'Validate token rotation boundary.',
        reason: 'Critical auth boundary change.',
        category: 'security_review',
        priority: 'High',
        suggestedNextStep: 'Create security review task in AUTH.',
        evidenceIds: ['ev-auth'],
        canCreateJiraTask: true,
        suggestedTask: {
          projectKey: 'AUTH',
          issueType: 'Task',
          summary: '[RippleMap] Security review for PAY-104',
          description: 'Review rotating OAuth2 tokens.',
          labels: ['ripplemap-remediation'],
        },
      },
    ],
    evidence,
    integrations: [],
    fourQuestions: {
      whatAffected: 'AUTH-42 across Security Engineering.',
      whyAffected: 'Direct blocking dependency.',
      whoNeedsToKnow: 'Backend Engineering, Security Engineering.',
      whatNext: 'Run Security Review.',
    },
    stats: {
      directCount: 1,
      indirectCount: 0,
      inferredCount: 0,
      verifiedCount: 2,
      affectedTeamsCount: 2,
      documentationCount: 0,
      pullRequestCount: 0,
      goalCount: 0,
    },
  };
}

function makeSimulationFixture(base: ImpactAnalysis): WhatIfSimulationResult {
  return {
    simulationId: 'sim-1',
    simulatedAt: '2026-12-10T11:00:00Z',
    mode: 'live',
    isSimulation: true,
    notice: 'Hypothetical simulation only.',
    scenario: {
      scenarioId: 'sim-1',
      name: 'Auth Broker Replacement Simulation',
      startingPointType: 'issue',
      issueKey: base.rootIssue.key,
      projectKey: base.rootIssue.projectKey,
      changeDescription: 'Hypothetical replacement of token broker.',
      affectedComponent: 'payment-auth-gateway',
      changeType: 'service_replacement',
      changeScope: 'cross_project',
      estimatedSeverity: 'Critical',
      proposedRelease: '2026.12-Release-1',
    },
    baselineAnalysis: base,
    simulatedAnalysis: {
      ...base,
      risk: { ...base.risk, overallScore: 86, riskLevel: 'Critical' },
    },
    comparison: {
      baselineScore: base.risk.overallScore,
      baselineRiskLevel: base.risk.riskLevel,
      baselineConfidenceScore: base.risk.confidenceScore,
      baselineConfidenceLevel: base.risk.confidenceLevel,
      simulatedScore: 86,
      simulatedRiskLevel: 'Critical',
      simulatedConfidenceScore: 76,
      simulatedConfidenceLevel: 'Medium',
      riskDelta: 86 - base.risk.overallScore,
      confidenceDelta: 76 - base.risk.confidenceScore,
      factorDeltas: [],
      newlyAffectedEntities: [],
      dependenciesRequiringReview: [],
      missingInformation: [],
      assumptions: ['Hypothetical assumption'],
    },
  };
}

describe('Change Review Passport Backend & Lifecycle', () => {
  beforeEach(() => {
    process.env.FORGE_LOCAL_STORAGE = '1';
    mockKvsStore.clear();
    mockRequestJira.mockReset();
    mockRequestConfluence.mockReset();
    mockRequestTeamworkGraph.mockReset();
    mockAnalyzeJiraIssueImpact.mockReset();

    const defaultAnalysis = makeAnalysis();
    mockAnalyzeJiraIssueImpact.mockResolvedValue(defaultAnalysis);

    mockRequestJira.mockImplementation(async (url: string, opts?: { method?: string }) => {
      if (url.includes('/rest/api/3/myself')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ accountId: 'acct-maya', displayName: 'Maya Lin' }),
        };
      }
      if (url.includes('/rest/api/3/user')) {
        const accountId = url.split('accountId=')[1] || 'acct-arjun';
        const displayName = accountId === 'acct-arjun' ? 'Arjun Mehta' : accountId;
        return {
          ok: true,
          status: 200,
          json: async () => ({ accountId, displayName }),
        };
      }
      if (url.includes('/rest/api/3/serverInfo')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ baseUrl: 'https://example.atlassian.net' }),
        };
      }
      if (url.includes('/rest/api/3/issue/') && (!opts?.method || opts.method === 'GET')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: '104',
            key: 'PAY-104',
            fields: {
              summary: 'Update payment auth flow',
              project: { id: '100', key: 'PAYMENTS', name: 'Payments Core' },
              priority: { name: 'Highest' },
              status: { name: 'In Progress' },
            },
          }),
        };
      }
      if (url.includes('/rest/api/3/issue') && opts?.method === 'POST') {
        return {
          ok: true,
          status: 201,
          json: async () => ({ id: '9001', key: 'AUTH-99' }),
        };
      }
      if (url.includes('/rest/api/3/issueLink') && opts?.method === 'POST') {
        return { ok: true, status: 201, json: async () => ({}) };
      }
      return { ok: false, status: 404, text: async () => 'Not found' };
    });
  });

  afterEach(() => {
    delete process.env.FORGE_LOCAL_STORAGE;
  });

  it('1. creates passports from impact analysis, Jira issue, Change Watch event, and What-if simulation', async () => {
    const tenant = 'site-alpha';
    await upsertTenantChangeRecord(tenant, {
      changeId: 'cw-104',
      eventId: 'evt-104',
      cloudId: tenant,
      eventType: 'avi:jira:updated:issue',
      issueKey: 'PAY-104',
      issueSummary: 'Update payment auth flow',
      projectKey: 'PAYMENTS',
      matchedWatchIds: ['w-1'],
      watcherAccountIds: ['acct-maya'],
      detectedAt: '2026-12-10T09:00:00Z',
      primaryCategory: 'priority',
      changedFields: [{ field: 'priority', category: 'priority', significance: 'high' }],
      impactStatus: 'risk_increased',
      evidenceIds: ['ev-root'],
      evidenceSummaries: [],
      mode: 'live',
    });

    const pImpact = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      tenant,
      'acct-maya'
    );
    const pIssue = await createLivePassport(
      { sourceOrigin: 'jira_issue', issueKey: 'PAY-104', initialStatus: 'IN_REVIEW' },
      tenant,
      'acct-maya'
    );
    const pCw = await createLivePassport(
      { sourceOrigin: 'change_watch', issueKey: 'PAY-104', sourceChangeWatchId: 'cw-104' },
      tenant,
      'acct-maya'
    );
    const sim = makeSimulationFixture(makeAnalysis());
    const pSim = await createLivePassport(
      { sourceOrigin: 'what_if_simulation', issueKey: 'PAY-104', whatIfSimulationResult: sim },
      tenant,
      'acct-maya'
    );

    expect(pImpact.sourceOrigin).toBe('impact_analysis');
    expect(pIssue.workflowStatus).toBe('IN_REVIEW');
    expect(pCw.changeWatchEvents.some((e) => e.changeId === 'cw-104')).toBe(true);
    expect(pSim.attachedWhatIf?.isHypothetical).toBe(true);
  });

  it('2 & 3. retrieves passports and enforces tenant and user access restrictions', async () => {
    const created = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );

    const mine = await listUserPassports('tenant-a', 'acct-maya');
    expect(mine.passports).toHaveLength(1);
    expect(mine.metrics.totalPassports).toBe(1);

    const fetched = await getUserPassport('tenant-a', 'acct-maya', created.passportId);
    expect(fetched.passportId).toBe(created.passportId);

    // Cross-tenant denied
    const crossTenant = await listUserPassports('tenant-b', 'acct-maya');
    expect(crossTenant.passports).toHaveLength(0);
    await expect(getUserPassport('tenant-b', 'acct-maya', created.passportId)).rejects.toThrow(
      /not found or access denied/i
    );

    // Unauthorized user in same tenant denied
    const strangerList = await listUserPassports('tenant-a', 'acct-stranger');
    expect(strangerList.passports).toHaveLength(0);
    await expect(getUserPassport('tenant-a', 'acct-stranger', created.passportId)).rejects.toThrow(
      /not found or access denied/i
    );

    // Assigning reviewer grants access to that reviewer
    await assignLivePassportReviewer(
      created.passportId,
      { accountId: 'acct-arjun', role: 'Security Lead' },
      'tenant-a',
      'acct-maya'
    );
    const reviewerAccess = await getUserPassport('tenant-a', 'acct-arjun', created.passportId);
    expect(reviewerAccess.reviewers.some((r) => r.accountId === 'acct-arjun')).toBe(true);
  });

  it('4 & 5. preserves traceable evidence links and reuses RippleMap Risk Engine weights', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );

    expect(p.analysis.evidence.every((ev) => Boolean(ev.url))).toBe(true);
    const totalWeight = p.analysis.risk.factors.reduce((sum, f) => sum + f.weight, 0);
    expect(totalWeight).toBe(100);
    expect(p.analysis.risk.classificationNotice).toContain('application-defined');
  });

  it('6. reassessment creates a new snapshot version while preserving earlier snapshots untouched', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );

    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(
      makeAnalysis({ issueKey: 'PAY-104', score: 88, riskLevel: 'Critical' })
    );

    const reassessed = await reassessLivePassport(p.passportId, 'tenant-a', 'acct-maya');
    expect(reassessed.analysisVersion).toBe(2);
    expect(reassessed.analysis.risk.overallScore).toBe(88);
    expect(reassessed.snapshots).toHaveLength(2);
    expect(reassessed.snapshots.find((s) => s.version === 1)?.analysis.risk.overallScore).toBe(74);
  });

  it('7 & 8. validates allowed workflow transitions and rejects invalid ones', async () => {
    const draft = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104', initialStatus: 'DRAFT' },
      'tenant-a',
      'acct-maya'
    );

    // Invalid shortcuts from DRAFT
    expect(isValidWorkflowTransition('DRAFT', 'APPROVED')).toBe(false);
    expect(isValidWorkflowTransition('DRAFT', 'VERIFIED')).toBe(false);
    await expect(
      transitionLivePassportStatus(draft.passportId, 'APPROVED', undefined, 'tenant-a', 'acct-maya')
    ).rejects.toThrow(/Invalid workflow transition/i);
    expect(() => applyWorkflowTransition(draft, 'VERIFIED', { accountId: 'acct-maya' })).toThrow(
      /Invalid workflow transition/i
    );

    // DRAFT -> IN_REVIEW -> APPROVED -> VERIFIED
    const inReview = await transitionLivePassportStatus(
      draft.passportId,
      'IN_REVIEW',
      'Ready for security sign-off',
      'tenant-a',
      'acct-maya'
    );
    expect(inReview.workflowStatus).toBe('IN_REVIEW');

    // Invalid shortcut IN_REVIEW -> VERIFIED
    await expect(
      transitionLivePassportStatus(draft.passportId, 'VERIFIED', undefined, 'tenant-a', 'acct-maya')
    ).rejects.toThrow(/Invalid workflow transition/i);

    const approved = await recordLivePassportDecision(
      draft.passportId,
      { decision: 'approved', comment: 'Verified AUTH-42 boundary.' },
      'tenant-a',
      'acct-maya'
    );
    expect(approved.workflowStatus).toBe('APPROVED');

    const verified = await transitionLivePassportStatus(
      draft.passportId,
      'VERIFIED',
      'Verified post-release telemetry.',
      'tenant-a',
      'acct-maya'
    );
    expect(verified.workflowStatus).toBe('VERIFIED');

    // Reopen VERIFIED -> IN_REVIEW
    const reopened = await reopenLivePassport(
      draft.passportId,
      'Scope expanded to Checkout 3DS',
      'tenant-a',
      'acct-maya'
    );
    expect(reopened.workflowStatus).toBe('IN_REVIEW');

    // IN_REVIEW -> CHANGES_REQUESTED -> IN_REVIEW (cannot jump directly to APPROVED)
    const changesReq = await recordLivePassportDecision(
      draft.passportId,
      { decision: 'changes_requested', comment: 'Need retry test.' },
      'tenant-a',
      'acct-maya'
    );
    expect(changesReq.workflowStatus).toBe('CHANGES_REQUESTED');
    await expect(
      transitionLivePassportStatus(draft.passportId, 'APPROVED', undefined, 'tenant-a', 'acct-maya')
    ).rejects.toThrow(/Invalid workflow transition/i);
  });

  it('9. enforces authenticated reviewer identity and records non-official review disclaimer', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104', initialStatus: 'IN_REVIEW' },
      'tenant-a',
      'acct-maya'
    );

    await expect(
      recordLivePassportDecision(
        p.passportId,
        {
          reviewerAccountId: 'acct-impersonated',
          decision: 'approved',
          comment: 'Spoof attempt',
        },
        'tenant-a',
        'acct-maya'
      )
    ).rejects.toThrow(/Unauthorized/i);

    const decided = await recordLivePassportDecision(
      p.passportId,
      {
        decision: 'commented',
        comment: 'Checked PAY-104 against AUTH-42.',
        evidenceRefs: ['ev-auth'],
      },
      'tenant-a',
      'acct-maya'
    );
    expect(decided.decisions[0].reviewerAccountId).toBe('acct-maya');
    expect(decided.decisions[0].verifiedIdentity).toBe(true);
    expect(decided.decisions[0].decisionNotice).toContain('RippleMap');
  });

  it('10. flags approved passports for reassessment on material Change Watch event without losing history', async () => {
    const tenant = 'tenant-cw';
    await createWatchSubscription(
      { watchType: 'issue', targetKey: 'PAY-104' },
      tenant,
      'acct-maya'
    );
    const baseline = makeAnalysis({ issueKey: 'PAY-104', score: 65, riskLevel: 'High' });
    await saveTenantCachedAnalysis(tenant, baseline);

    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104', initialStatus: 'IN_REVIEW' },
      tenant,
      'acct-maya'
    );
    await assignLivePassportReviewer(
      p.passportId,
      { accountId: 'acct-arjun', role: 'Security Lead' },
      tenant,
      'acct-maya'
    );
    const approved = await recordLivePassportDecision(
      p.passportId,
      { decision: 'approved', comment: 'Approved baseline v1.' },
      tenant,
      'acct-maya'
    );
    expect(approved.workflowStatus).toBe('APPROVED');

    // Simulate material Change Watch trigger raising risk from 65 -> 84 and adding CHK-218
    const updatedAnalysis = makeAnalysis({
      issueKey: 'PAY-104',
      score: 84,
      riskLevel: 'Critical',
      extraNodes: [
        {
          id: 'issue:CHK-218',
          key: 'CHK-218',
          label: 'CHK-218 · Checkout 3DS retry',
          entityType: 'issue',
          tier: 'direct',
          sourceSystem: 'jira',
          verified: true,
          riskLevel: 'Critical',
          riskScore: 80,
          projectKey: 'CHECKOUT',
          impactExplanation: 'Blocked by PAY-104.',
          relationshipToRoot: 'blocks',
          evidenceIds: ['ev-root'],
        },
      ],
    });
    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(updatedAnalysis);

    const triggerRes = await processJiraTriggerEvent(
      {
        eventType: 'avi:jira:updated:issue',
        id: 'evt-cw-material-1',
        issue: {
          id: '104',
          key: 'PAY-104',
          fields: {
            summary: 'Update payment auth flow',
            project: { id: '100', key: 'PAYMENTS', name: 'Payments Core' },
            priority: { name: 'Blocker' },
          },
        },
        changelog: {
          id: 'cl-1',
          items: [{ field: 'priority', fieldId: 'priority', fromString: 'High', toString: 'Blocker' }],
        },
      },
      { cloudId: tenant }
    );

    expect(triggerRes.status).toBe('processed');

    const refreshed = await getUserPassport(tenant, 'acct-maya', p.passportId);
    expect(refreshed.requiresReassessment).toBe(true);
    expect(refreshed.workflowStatus).toBe('IN_REVIEW');
    expect(refreshed.lastApprovedVersion).toBe(1);
    expect(refreshed.decisions).toHaveLength(1);
    expect(refreshed.snapshots).toHaveLength(1);
    expect(refreshed.changeWatchEvents.length).toBeGreaterThanOrEqual(1);

    // Direct approval blocked until reassessment completes
    await expect(
      recordLivePassportDecision(
        refreshed.passportId,
        { decision: 'approved', comment: 'Try re-approving prematurely' },
        tenant,
        'acct-maya'
      )
    ).rejects.toThrow(/reassessment/i);

    const notifs = await getTenantNotifications(tenant);
    expect(notifs.some((n) => n.recipientAccountId === 'acct-arjun' && n.title.includes('Passport'))).toBe(
      true
    );
  });

  it('11. keeps attached What-if simulations explicitly marked hypothetical and separate from live evidence', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );
    const sim = makeSimulationFixture(p.analysis);
    const withSim = await attachLiveWhatIfToPassport(
      p.passportId,
      { simulationResult: sim },
      'tenant-a',
      'acct-maya'
    );

    expect(withSim.attachedWhatIf?.isHypothetical).toBe(true);
    expect(withSim.attachedWhatIf?.notice).toContain('HYPOTHETICAL SIMULATION');
    expect(withSim.analysis.evidence.every((e) => !e.isHypothetical)).toBe(true);

    const xhtml = buildPassportConfluenceXhtml(withSim);
    expect(xhtml).toContain('HYPOTHETICAL SIMULATION ONLY');
  });

  it('12. requires explicit confirmation before creating a Jira remediation task from a passport', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );

    await expect(
      createLivePassportJiraTask(
        p.passportId,
        {
          projectKey: 'AUTH',
          summary: 'Security check',
          description: 'Run check',
          confirmed: false,
        },
        'tenant-a',
        'acct-maya'
      )
    ).rejects.toThrow(/Explicit user confirmation is required/i);

    const created = await createLivePassportJiraTask(
      p.passportId,
      {
        projectKey: 'AUTH',
        summary: 'Security check for PAY-104',
        description: 'Run check',
        recommendationId: 'rec-sec-1',
        confirmed: true,
      },
      'tenant-a',
      'acct-maya'
    );

    expect(created.result.success).toBe(true);
    expect(created.result.issueKey).toBe('AUTH-99');
    expect(created.passport.auditHistory[0].action).toBe('task_created');
    expect(created.passport.analysis.recommendations[0].executedIssueKey).toBe('AUTH-99');
  });

  it('13. validates Confluence publication confirmation, scope_missing handling, and successful v2 publish', async () => {
    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );

    const preview = await previewLivePassportConfluence(p.passportId, 'tenant-a', 'acct-maya');
    expect(preview.readiness.scopeConfiguredInManifest).toBe(false);
    expect(preview.readiness.missingScopes).toContain('write:page:confluence');

    // Requires explicit confirmation
    await expect(
      publishLivePassportToConfluence(
        p.passportId,
        { spaceId: '12345', confirmed: false },
        'tenant-a',
        'acct-maya'
      )
    ).rejects.toThrow(/Explicit user confirmation is required/i);

    // 403 scope missing returns graceful scope_missing status without pretending success
    mockRequestConfluence.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: async () => 'Forbidden: missing write:page:confluence',
    });
    const missingScopeResult = await publishLivePassportToConfluence(
      p.passportId,
      { spaceId: '12345', spaceKey: 'ENG', confirmed: true },
      'tenant-a',
      'acct-maya'
    );
    expect(missingScopeResult.confluencePublication.status).toBe('scope_missing');
    expect(missingScopeResult.confluencePublication.requiredManifestScopes).toContain(
      'write:page:confluence'
    );

    // Authorized HTTP 200 creates page and records real URL
    mockRequestConfluence.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: '777888',
        title: 'Change Review Passport — PAY-104',
        spaceId: '12345',
        _links: {
          base: 'https://example.atlassian.net/wiki',
          webui: '/spaces/ENG/pages/777888',
        },
      }),
    });
    const published = await publishLivePassportToConfluence(
      p.passportId,
      { spaceId: '12345', spaceKey: 'ENG', confirmed: true },
      'tenant-a',
      'acct-maya'
    );
    expect(published.confluencePublication.status).toBe('published');
    expect(published.confluencePublication.pageUrl).toBe(
      'https://example.atlassian.net/wiki/spaces/ENG/pages/777888'
    );
  });

  it('14. isolates Demo Mode from Live Forge KVS and enforces resolver context auth', async () => {
    const demoAnalysis = makeAnalysis({ mode: 'demo' });
    mockAnalyzeJiraIssueImpact.mockResolvedValueOnce(demoAnalysis);

    await expect(
      createLivePassport({ sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' }, 'tenant-a', 'acct-maya')
    ).rejects.toThrow(/Demo analysis cannot be saved/i);

    const p = await createLivePassport(
      { sourceOrigin: 'impact_analysis', issueKey: 'PAY-104' },
      'tenant-a',
      'acct-maya'
    );
    await expect(
      upsertTenantPassport('tenant-a', { ...p, mode: 'demo' })
    ).rejects.toThrow(/Demo passports cannot be persisted/i);

    // Resolver handlers check authenticated accountId
    const unauth = await handleListPassports({ cloudId: 'tenant-a' });
    expect(unauth.ok).toBe(false);

    const listRes = await handleListPassports({ cloudId: 'tenant-a', accountId: 'acct-maya' });
    expect(listRes.ok).toBe(true);
    expect(listRes.data?.passports.length).toBe(1);

    const getRes = await handleGetPassport(
      { passportId: p.passportId },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(getRes.ok).toBe(true);

    const createRes = await handleCreatePassport(
      { sourceOrigin: 'jira_issue', issueKey: 'PAY-104' },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(createRes.ok).toBe(true);

    const transRes = await handleTransitionPassportStatus(
      { passportId: p.passportId, nextStatus: 'IN_REVIEW' },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(transRes.ok).toBe(true);

    const assignRes = await handleAssignPassportReviewer(
      { passportId: p.passportId, accountId: 'acct-arjun', role: 'Reviewer' },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(assignRes.ok).toBe(true);

    const decRes = await handleRecordPassportDecision(
      { passportId: p.passportId, decision: 'approved', comment: 'Looks solid' },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(decRes.ok).toBe(true);

    const pubUnconfirmed = await handlePublishPassportToConfluence(
      { passportId: p.passportId, spaceId: '123', confirmed: false },
      { cloudId: 'tenant-a', accountId: 'acct-maya' }
    );
    expect(pubUnconfirmed.ok).toBe(false);
  });
});
