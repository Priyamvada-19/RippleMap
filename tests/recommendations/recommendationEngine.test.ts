import { describe, expect, it } from 'vitest';
import { generateRecommendations } from '../../src/services/recommendations/recommendationEngine';
import type { Evidence, ImpactEdge, ImpactNode, OrganizationTeam, RiskAssessment } from '../../src/models/index';

describe('Recommendation Engine', () => {
  it('generates security review, team notification, doc update, escalation, QA, and release recommendations', () => {
    const nodes: ImpactNode[] = [
      {
        id: 'issue:CHK-218',
        key: 'CHK-218',
        label: 'CHK-218 · Handle 401 token refresh',
        entityType: 'issue',
        tier: 'direct',
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'High',
        riskScore: 78,
        status: 'To Do',
        ownerName: 'Elena Vance',
        projectKey: 'CHECKOUT',
        impactExplanation: 'Blocked by PAY-104',
        relationshipToRoot: 'blocks',
        evidenceIds: ['ev-1'],
      },
      {
        id: 'confluence:doc-1',
        key: 'doc-1',
        label: 'Payment Auth Gateway API v3 Spec',
        entityType: 'confluence_page',
        tier: 'direct',
        sourceSystem: 'confluence',
        verified: true,
        riskLevel: 'Medium',
        riskScore: 50,
        ownerName: 'Maya Lin',
        impactExplanation: 'Needs doc update',
        relationshipToRoot: 'documents',
        evidenceIds: ['ev-2'],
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
        name: 'Backend Engineering',
        sourceSystem: 'teamwork_graph',
        verified: true,
        leadName: 'Maya Lin',
        impactedNodeCount: 2,
        directImpactCount: 2,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'Owns gateway',
      },
      {
        id: 't2',
        name: 'Security Engineering',
        sourceSystem: 'teamwork_graph',
        verified: true,
        leadName: 'Arjun Mehta',
        impactedNodeCount: 1,
        directImpactCount: 1,
        inferredImpactCount: 0,
        highestRisk: 'High',
        reason: 'Owns auth',
      },
    ];

    const risk: RiskAssessment = {
      overallScore: 80,
      riskLevel: 'Critical',
      confidenceScore: 85,
      confidenceLevel: 'High',
      confidenceReason: 'High',
      summary: 'Critical risk',
      factors: [],
      missingEvidenceNotes: [],
      classificationNotice: 'App-defined',
    };

    const evidence: Evidence[] = [
      { id: 'ev-1', sourceSystem: 'jira', sourceType: 'Jira', sourceKey: 'CHK-218', title: 't', summary: 's', verified: true },
      { id: 'ev-2', sourceSystem: 'confluence', sourceType: 'Confluence', sourceKey: 'doc-1', title: 't', summary: 's', verified: true },
    ];

    const recs = generateRecommendations({
      rootIssue: {
        key: 'PAY-104',
        summary: 'Update payment authentication flow',
        projectKey: 'PAYMENTS',
        fixVersions: ['2026.12-Release-1'],
        labels: ['auth', 'payment'],
        priority: 'Highest',
      },
      nodes,
      edges,
      teams,
      risk,
      evidence,
    });

    const categories = recs.map((r) => r.category);
    expect(categories).toContain('security_review');
    expect(categories).toContain('team_notification');
    expect(categories).toContain('documentation_update');
    expect(categories).toContain('escalation');
    expect(categories).toContain('qa_testing');
    expect(categories).toContain('release_review');
    expect(recs.find((r) => r.category === 'security_review')?.suggestedTask?.summary).toContain('PAY-104');
  });
});
