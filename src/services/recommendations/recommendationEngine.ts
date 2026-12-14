import type {
  Evidence,
  ImpactEdge,
  ImpactNode,
  OrganizationTeam,
  RecommendedAction,
  RiskAssessment,
} from '../../models/index';

export interface RecommendationInput {
  rootIssue: {
    key: string;
    summary: string;
    projectKey: string;
    fixVersions: string[];
    labels: string[];
    priority: string;
  };
  nodes: ImpactNode[];
  edges: ImpactEdge[];
  teams: OrganizationTeam[];
  risk: RiskAssessment;
  evidence: Evidence[];
}

export function generateRecommendations(input: RecommendationInput): RecommendedAction[] {
  const recommendations: RecommendedAction[] = [];
  const { rootIssue, nodes, edges, teams, risk } = input;
  const nonRootNodes = nodes.filter((n) => n.key !== rootIssue.key);

  const securityContext =
    /auth|security|token|oauth|pci|payment|encryption|credential/i.test(
      `${rootIssue.summary} ${rootIssue.labels.join(' ')}`
    ) ||
    nonRootNodes.some((n) => /auth|security|token/i.test(n.label) || /security/i.test(n.teamName || ''));

  const hasExistingSecurityReview = nonRootNodes.some(
    (n) => n.entityType === 'issue' && /security review|threat model|secops|pentest/i.test(n.label)
  );

  // 1. Security Review recommendation
  if (securityContext && !hasExistingSecurityReview) {
    const authProject =
      nonRootNodes.find((n) => n.projectKey === 'AUTH' || n.projectKey === 'SEC')?.projectKey ||
      rootIssue.projectKey;
    const secTeam = teams.find((t) => /security/i.test(t.name));
    recommendations.push({
      id: `rec-sec-${rootIssue.key}`,
      title: `Request Security Review for ${rootIssue.key}`,
      explanation: `Changes in ${rootIssue.key} touch authentication or payment security boundaries without a linked security review ticket.`,
      reason: `Matched domain sensitivity (${rootIssue.summary}) and ${risk.overallScore}/100 risk assessment.`,
      category: 'security_review',
      priority: risk.overallScore >= 60 ? 'Critical' : 'High',
      targetOwnerOrTeam: secTeam?.leadName ? `${secTeam.name} (${secTeam.leadName})` : secTeam?.name || 'Security Engineering',
      relatedKey: rootIssue.key,
      suggestedNextStep: 'Create a linked Security Review task and require sign-off before release deployment.',
      evidenceIds: input.evidence.slice(0, 2).map((e) => e.id),
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: authProject,
        issueType: 'Task',
        summary: `[RippleMap] Security review for ${rootIssue.key}: ${rootIssue.summary}`,
        description: `Automated RippleMap remediation recommendation.\n\nSource Issue: ${rootIssue.key}\nRisk Score: ${risk.overallScore}/100 (${risk.riskLevel})\nConfidence: ${risk.confidenceLevel}\n\nRationale: Changes affect authentication/payment security boundaries across ${teams.length} team(s). Verify threat model, token validation, and rollback safety prior to release.`,
        labels: ['ripplemap-remediation', 'security-review'],
      },
    });
  }

  // 2. Cross-team notification recommendation
  const externalTeams = teams.filter(
    (t) => t.impactedNodeCount > 0
  );
  if (externalTeams.length >= 2) {
    const teamNames = externalTeams.map((t) => (t.leadName ? `${t.name} (${t.leadName})` : t.name)).join(', ');
    recommendations.push({
      id: `rec-team-${rootIssue.key}`,
      title: `Notify Impacted Teams (${externalTeams.length} teams)`,
      explanation: `Downstream dependencies span multiple teams: ${teamNames}.`,
      reason: 'Cross-team changes frequently cause integration regressions when downstream owners are notified late.',
      category: 'team_notification',
      priority: externalTeams.length >= 3 ? 'High' : 'Medium',
      targetOwnerOrTeam: teamNames,
      relatedKey: rootIssue.key,
      suggestedNextStep: 'Share the RippleMap impact summary with each team lead and align on contract changes.',
      evidenceIds: nonRootNodes
        .filter((n) => n.entityType === 'team' || n.entityType === 'issue')
        .slice(0, 4)
        .flatMap((n) => n.evidenceIds),
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap] Cross-team dependency sync for ${rootIssue.key}`,
        description: `Coordinate change impact across affected teams: ${teamNames}.\n\nSource Issue: ${rootIssue.key}\nRisk Score: ${risk.overallScore}/100 (${risk.riskLevel}).`,
        labels: ['ripplemap-remediation', 'cross-team-sync'],
      },
    });
  }

  // 3. Confluence Documentation Update recommendation
  const docNodes = nonRootNodes.filter((n) => n.entityType === 'confluence_page');
  if (docNodes.length > 0) {
    const primaryDoc = docNodes[0];
    recommendations.push({
      id: `rec-doc-${rootIssue.key}`,
      title: `Update Confluence Documentation: "${primaryDoc.label}"`,
      explanation: `${docNodes.length} Confluence page(s) reference related components or keywords and may become outdated after ${rootIssue.key} ships.`,
      reason: `Matched Confluence artifact (${primaryDoc.label}) via organizational search.`,
      category: 'documentation_update',
      priority: 'Medium',
      targetOwnerOrTeam: primaryDoc.ownerName || 'Documentation Owner',
      relatedKey: primaryDoc.key,
      relatedUrl: primaryDoc.url,
      suggestedNextStep: `Review "${primaryDoc.label}" and update API contracts, sequence diagrams, or runbooks.`,
      evidenceIds: primaryDoc.evidenceIds,
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap] Update Confluence doc "${primaryDoc.label}" for ${rootIssue.key}`,
        description: `Update documentation "${primaryDoc.label}"${primaryDoc.url ? ` (${primaryDoc.url})` : ''} to reflect changes introduced by ${rootIssue.key}.`,
        labels: ['ripplemap-remediation', 'docs-update'],
      },
    });
  }

  // 4. Blocking / Unresolved High-Impact Dependency Review
  const blockingIssues = nonRootNodes.filter(
    (n) =>
      n.entityType === 'issue' &&
      !/done|closed|resolved/i.test(n.status || '') &&
      edges.some(
        (e) =>
          (e.source === n.id || e.target === n.id) &&
          (e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY')
      )
  );
  if (blockingIssues.length > 0) {
    const keys = blockingIssues.map((i) => i.key).join(', ');
    recommendations.push({
      id: `rec-dep-${rootIssue.key}`,
      title: `Escalate & Review ${blockingIssues.length} Unresolved Blocking Dependency(${blockingIssues.length > 1 ? 'ies' : 'y'})`,
      explanation: `Unresolved blocking/blocked issues detected: ${keys}.`,
      reason: 'Active blocking links create critical-path slippage and runtime incompatibility risks.',
      category: 'escalation',
      priority: risk.overallScore >= 70 ? 'Critical' : 'High',
      targetOwnerOrTeam: blockingIssues[0]?.ownerName || 'Dependency Owners',
      relatedKey: blockingIssues[0]?.key,
      relatedUrl: blockingIssues[0]?.url,
      suggestedNextStep: `Triage ${keys} with assignees to verify sequencing and compatibility.`,
      evidenceIds: blockingIssues.flatMap((i) => i.evidenceIds),
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: blockingIssues[0]?.projectKey || rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap] Resolve blocking dependency chain for ${rootIssue.key} (${keys})`,
        description: `Review unresolved blocking dependencies (${keys}) connected to ${rootIssue.key} before merging or releasing.`,
        labels: ['ripplemap-remediation', 'dependency-escalation'],
      },
    });
  }

  // 5. Missing QA / Integration Test Coverage
  const hasQaTask = nonRootNodes.some(
    (n) =>
      n.entityType === 'issue' &&
      (/qa|test|e2e|regression|verification/i.test(n.label) || /qa/i.test(n.teamName || ''))
  );
  if (!hasQaTask && nonRootNodes.some((n) => n.entityType === 'issue')) {
    const qaTeam = teams.find((t) => /qa|quality/i.test(t.name));
    recommendations.push({
      id: `rec-qa-${rootIssue.key}`,
      title: `Create Missing QA Regression Test Task for ${rootIssue.key}`,
      explanation: 'No linked QA or end-to-end regression testing issue was found for the affected dependency chain.',
      reason: 'Changes with downstream issue dependencies require explicit integration test verification.',
      category: 'qa_testing',
      priority: risk.overallScore >= 60 ? 'High' : 'Medium',
      targetOwnerOrTeam: qaTeam?.leadName ? `${qaTeam.name} (${qaTeam.leadName})` : 'QA Engineering',
      relatedKey: rootIssue.key,
      suggestedNextStep: 'Create a QA regression verification task covering downstream integration paths.',
      evidenceIds: input.evidence.slice(0, 1).map((e) => e.id),
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap] QA integration & regression tests for ${rootIssue.key}`,
        description: `Verify end-to-end regression behavior across dependencies impacted by ${rootIssue.key}.`,
        labels: ['ripplemap-remediation', 'qa-coverage'],
      },
    });
  }

  // 6. Release Readiness Review if fixVersions exist
  if (rootIssue.fixVersions.length > 0) {
    recommendations.push({
      id: `rec-rel-${rootIssue.key}`,
      title: `Review Release Impact (${rootIssue.fixVersions.join(', ')})`,
      explanation: `${rootIssue.key} is targeted at release version(s) ${rootIssue.fixVersions.join(', ')} with ${nonRootNodes.filter((n) => n.entityType === 'issue').length} connected issue(s).`,
      reason: 'Targeted release versions risk scope creep or broken builds if linked dependencies ship out of order.',
      category: 'release_review',
      priority: risk.overallScore >= 60 ? 'High' : 'Medium',
      targetOwnerOrTeam: 'Release Manager / Platform Engineering',
      relatedKey: rootIssue.key,
      suggestedNextStep: `Confirm all dependent issues in ${rootIssue.fixVersions.join(', ')} are aligned in the release cut.`,
      evidenceIds: input.evidence.slice(0, 1).map((e) => e.id),
      canCreateJiraTask: false,
    });
  }

  return recommendations;
}
