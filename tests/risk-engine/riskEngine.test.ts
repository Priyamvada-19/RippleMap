import { describe, expect, it } from 'vitest';
import { assessRisk, classifyConfidence, classifyRiskLevel } from '../../src/services/risk-engine/riskEngine';
import type { Evidence, ImpactEdge, ImpactNode, OrganizationTeam } from '../../src/models/index';

describe('Risk Intelligence Engine', () => {
  it('classifies risk thresholds accurately', () => {
    expect(classifyRiskLevel(15)).toBe('Low');
    expect(classifyRiskLevel(30)).toBe('Medium');
    expect(classifyRiskLevel(60)).toBe('High');
    expect(classifyRiskLevel(80)).toBe('Critical');
  });

  it('produces higher risk for multi-team blocking stale issues and tracks confidence separately', () => {
    const nodes: ImpactNode[] = [
      {
        id: 'issue:PAY-104',
        key: 'PAY-104',
        label: 'PAY-104',
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 70,
        projectKey: 'PAYMENTS',
        impactExplanation: 'root',
        relationshipToRoot: 'root',
        evidenceIds: ['ev-1'],
      },
      {
        id: 'issue:CHK-218',
        key: 'CHK-218',
        label: 'CHK-218',
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 75,
        status: 'To Do',
        projectKey: 'CHECKOUT',
        impactExplanation: 'blocked',
        relationshipToRoot: 'blocks',
        evidenceIds: ['ev-2'],
        updatedAt: '2026-11-01T10:00:00Z',
      },
      {
        id: 'issue:AUTH-42',
        key: 'AUTH-42',
        label: 'AUTH-42',
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 70,
        status: 'In Progress',
        projectKey: 'AUTH',
        impactExplanation: 'dep',
        relationshipToRoot: 'depends on',
        evidenceIds: ['ev-3'],
        updatedAt: '2026-12-05T10:00:00Z',
      },
    ];

    const edges: ImpactEdge[] = [
      {
        id: 'e1',
        source: 'issue:PAY-104',
        target: 'issue:CHK-218',
        relationship: 'BLOCKS',
        label: 'blocks',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
      },
    ];

    const teams: OrganizationTeam[] = [
      {
        id: 't1',
        name: 'Payments',
        sourceSystem: 'teamwork_graph',
        verified: true,
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'r',
      },
      {
        id: 't2',
        name: 'Checkout',
        sourceSystem: 'teamwork_graph',
        verified: true,
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'r',
      },
      {
        id: 't3',
        name: 'Auth',
        sourceSystem: 'teamwork_graph',
        verified: true,
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'r',
      },
    ];

    const evidence: Evidence[] = [
      { id: 'ev-1', sourceSystem: 'jira', sourceType: 'Jira', sourceKey: 'PAY-104', title: 't', summary: 's', verified: true },
      { id: 'ev-2', sourceSystem: 'jira', sourceType: 'Jira', sourceKey: 'CHK-218', title: 't', summary: 's', verified: true },
      { id: 'ev-3', sourceSystem: 'jira', sourceType: 'Jira', sourceKey: 'AUTH-42', title: 't', summary: 's', verified: true },
    ];

    const fullAccess = assessRisk(
      {
        rootIssue: {
          key: 'PAY-104',
          summary: 'Update payment authentication flow',
          priority: 'Highest',
          status: 'In Progress',
          dueDate: '2026-12-08',
          fixVersions: ['2026.12'],
          labels: ['auth', 'payment'],
          updatedAt: '2026-12-06T12:00:00Z',
        },
        nodes,
        edges,
        teams,
        evidence,
        hasConfluenceAccess: true,
        hasTeamworkGraphAccess: true,
      },
      '2026-12-06T18:00:00Z'
    );

    const limitedAccess = assessRisk(
      {
        rootIssue: {
          key: 'PAY-104',
          summary: 'Update payment authentication flow',
          priority: 'Highest',
          status: 'In Progress',
          fixVersions: [],
          labels: ['auth', 'payment'],
          updatedAt: '2026-12-06T12:00:00Z',
        },
        nodes,
        edges,
        teams,
        evidence,
        hasConfluenceAccess: false,
        hasTeamworkGraphAccess: false,
      },
      '2026-12-06T18:00:00Z'
    );

    expect(fullAccess.overallScore).toBeGreaterThanOrEqual(60);
    expect(fullAccess.confidenceScore).toBeGreaterThan(limitedAccess.confidenceScore);
    expect(limitedAccess.missingEvidenceNotes.length).toBeGreaterThanOrEqual(2);
    expect(classifyConfidence(fullAccess.confidenceScore)).toBe('High');
  });
});
