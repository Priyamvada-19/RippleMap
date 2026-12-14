import type {
  ConfidenceLevel,
  Evidence,
  ImpactEdge,
  ImpactNode,
  OrganizationTeam,
  RiskAssessment,
  RiskFactor,
  RiskLevel,
  RiskWeights,
} from '../../models/index';
import { clamp, normalizeWeights } from '../../utils/validation';

export interface RiskInput {
  rootIssue: {
    key: string;
    summary: string;
    priority: string;
    status: string;
    dueDate?: string;
    fixVersions: string[];
    labels: string[];
    updatedAt: string;
  };
  nodes: ImpactNode[];
  edges: ImpactEdge[];
  teams: OrganizationTeam[];
  evidence: Evidence[];
  hasConfluenceAccess: boolean;
  hasTeamworkGraphAccess: boolean;
  weights?: Partial<RiskWeights>;
  staleDependencyDays?: number;
}

export function classifyRiskLevel(score: number): RiskLevel {
  if (score >= 80) return 'Critical';
  if (score >= 60) return 'High';
  if (score >= 30) return 'Medium';
  return 'Low';
}

export function classifyConfidence(score: number): ConfidenceLevel {
  if (score >= 70) return 'High';
  if (score >= 45) return 'Medium';
  return 'Low';
}

function priorityBaseScore(priority: string): number {
  const p = priority.toLowerCase();
  if (p.includes('highest') || p.includes('blocker') || p.includes('critical') || p === 'p0') return 95;
  if (p.includes('high') || p === 'p1') return 75;
  if (p.includes('medium') || p === 'p2') return 45;
  if (p.includes('low') || p === 'p3') return 20;
  if (p.includes('lowest') || p === 'p4') return 10;
  return 40;
}

function daysBetween(isoA: string, isoB: string): number {
  const a = Date.parse(isoA);
  const b = Date.parse(isoB);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return (b - a) / (1000 * 60 * 60 * 24);
}

export function assessRisk(input: RiskInput, nowIso = new Date().toISOString()): RiskAssessment {
  const weights = normalizeWeights(input.weights);
  const staleThresholdDays = input.staleDependencyDays ?? 14;
  const missingEvidenceNotes: string[] = [];

  const nonRootNodes = input.nodes.filter((n) => n.key !== input.rootIssue.key);
  const directNodes = nonRootNodes.filter((n) => n.tier === 'direct');
  const indirectNodes = nonRootNodes.filter((n) => n.tier === 'indirect');
  const inferredNodes = nonRootNodes.filter((n) => n.tier === 'inferred');
  const blockingEdges = input.edges.filter(
    (e) => e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY'
  );

  // 1. Direct dependency impact (30%)
  const directIssueNodes = directNodes.filter((n) => n.entityType === 'issue');
  const directRaw = clamp(
    directIssueNodes.length * 14 +
      blockingEdges.filter((e) => e.verified).length * 16 +
      indirectNodes.filter((n) => n.entityType === 'issue').length * 6,
    0,
    100
  );
  const directAffectedIds = [...directIssueNodes, ...indirectNodes.filter((n) => n.entityType === 'issue')]
    .slice(0, 8)
    .map((n) => n.id);
  const directEvidenceIds = Array.from(
    new Set(directIssueNodes.flatMap((n) => n.evidenceIds))
  );

  // 2. Cross-team impact (20%)
  const distinctProjects = new Set(
    nonRootNodes.map((n) => n.projectKey).filter((k): k is string => Boolean(k))
  );
  const verifiedTeams = input.teams.filter((t) => t.verified);
  const crossTeamCount = Math.max(input.teams.length, distinctProjects.size);
  const crossTeamRaw =
    crossTeamCount <= 1
      ? crossTeamCount * 18
      : clamp(32 + (crossTeamCount - 1) * 20 + (verifiedTeams.length > 1 ? 10 : 0), 0, 100);
  const teamEvidenceIds = Array.from(
    new Set(
      nonRootNodes
        .filter((n) => n.entityType === 'team' || n.entityType === 'project')
        .flatMap((n) => n.evidenceIds)
    )
  );

  // 3. Priority and severity (15%)
  const rootPriorityScore = priorityBaseScore(input.rootIssue.priority);
  const criticalKeywords = ['auth', 'payment', 'security', 'token', 'checkout', 'billing', 'migration', 'schema'];
  const summaryLower = `${input.rootIssue.summary} ${input.rootIssue.labels.join(' ')}`.toLowerCase();
  const sensitivityBonus = criticalKeywords.some((kw) => summaryLower.includes(kw)) ? 15 : 0;
  const priorityRaw = clamp(rootPriorityScore * 0.85 + sensitivityBonus, 0, 100);

  // 4. Release and deadline proximity (15%)
  let releaseRaw = 0;
  let releaseDataAvailable = false;
  let releaseExplanation = 'No due date or fixVersion release metadata is attached to this issue.';
  if (input.rootIssue.dueDate) {
    releaseDataAvailable = true;
    const daysRemaining = daysBetween(nowIso, input.rootIssue.dueDate);
    if (daysRemaining <= 0) {
      releaseRaw = 95;
      releaseExplanation = `Due date (${input.rootIssue.dueDate}) has already passed while dependencies remain connected.`;
    } else if (daysRemaining <= 3) {
      releaseRaw = 88;
      releaseExplanation = `Due date (${input.rootIssue.dueDate}) is within ${Math.ceil(daysRemaining)} day(s).`;
    } else if (daysRemaining <= 7) {
      releaseRaw = 70;
      releaseExplanation = `Due date (${input.rootIssue.dueDate}) is within 7 days.`;
    } else if (daysRemaining <= 14) {
      releaseRaw = 45;
      releaseExplanation = `Due date (${input.rootIssue.dueDate}) is within 14 days.`;
    } else {
      releaseRaw = 20;
      releaseExplanation = `Due date (${input.rootIssue.dueDate}) is ${Math.ceil(daysRemaining)} days away.`;
    }
  }
  if (input.rootIssue.fixVersions.length > 0) {
    releaseDataAvailable = true;
    releaseRaw = clamp(Math.max(releaseRaw, 45) + input.rootIssue.fixVersions.length * 10, 0, 100);
    releaseExplanation = `${
      input.rootIssue.dueDate ? releaseExplanation + ' ' : ''
    }Targeted for release version(s): ${input.rootIssue.fixVersions.join(', ')}.`;
  }
  if (!releaseDataAvailable) {
    missingEvidenceNotes.push('Release date and due date metadata are missing; deadline proximity was not penalized.');
  }

  // 5. Documentation and review gaps (10%)
  const docNodes = nonRootNodes.filter((n) => n.entityType === 'confluence_page');
  const prNodes = nonRootNodes.filter((n) => n.entityType === 'pull_request');
  const qaOrSecNodes = nonRootNodes.filter(
    (n) =>
      /qa|test|security|review|audit/i.test(n.label) ||
      /qa|security/i.test(n.teamName || '')
  );

  let docReviewRaw = 0;
  let docReviewAvailable = true;
  let docReviewExplanation = '';
  if (!input.hasConfluenceAccess) {
    docReviewAvailable = false;
    docReviewRaw = directIssueNodes.length > 0 && qaOrSecNodes.length === 0 ? 35 : 15;
    docReviewExplanation =
      'Confluence integration is unavailable or unauthorized; documentation coverage could not be verified.';
    missingEvidenceNotes.push(
      'Confluence search was unavailable; documentation gap risk is partially unverified and not treated as confirmed.'
    );
  } else if (docNodes.length === 0 && directIssueNodes.length > 0) {
    docReviewRaw = 75;
    docReviewExplanation =
      'No related Confluence specifications or runbooks were found despite active cross-issue dependencies.';
  } else {
    const staleDocs = docNodes.filter(
      (d) => d.updatedAt && daysBetween(d.updatedAt, nowIso) > staleThresholdDays * 2
    );
    docReviewRaw = clamp(
      staleDocs.length * 25 + (qaOrSecNodes.length === 0 ? 25 : 0) + (prNodes.length === 0 ? 10 : 0),
      10,
      90
    );
    docReviewExplanation =
      staleDocs.length > 0
        ? `${staleDocs.length} linked Confluence page(s) have not been updated recently and may drift from this change.`
        : `${docNodes.length} Confluence page(s) located; verify review alignment with ${qaOrSecNodes.length} QA/security item(s).`;
  }

  // 6. Dependency staleness (10%)
  const datedDeps = nonRootNodes.filter((n) => n.entityType === 'issue' && Boolean(n.updatedAt));
  let stalenessRaw = 0;
  let stalenessExplanation = 'No connected issue timestamps available to evaluate staleness.';
  const staleNodes: ImpactNode[] = [];
  if (datedDeps.length > 0) {
    for (const dep of datedDeps) {
      if (!dep.updatedAt) continue;
      const ageDays = daysBetween(dep.updatedAt, nowIso);
      const isDone = /done|closed|resolved/i.test(dep.status || '');
      if (!isDone && ageDays >= staleThresholdDays) {
        staleNodes.push(dep);
      }
    }
    stalenessRaw = clamp(staleNodes.length * 32, 0, 100);
    stalenessExplanation =
      staleNodes.length > 0
        ? `${staleNodes.length} open dependent issue(s) have had no updates for ≥${staleThresholdDays} days (${staleNodes
            .map((s) => s.key)
            .join(', ')}).`
        : `All ${datedDeps.length} connected Jira issues were updated within the ${staleThresholdDays}-day threshold.`;
  } else {
    missingEvidenceNotes.push('No connected Jira issue timestamps available to calculate staleness.');
  }

  const factors: RiskFactor[] = [
    {
      id: 'direct_dependency_impact',
      name: 'Direct dependency impact',
      weight: weights.directDependencyImpact,
      rawScore: Math.round(directRaw),
      weightedContribution: Number(((directRaw * weights.directDependencyImpact) / 100).toFixed(1)),
      explanation: `${directIssueNodes.length} directly linked Jira issue(s), ${blockingEdges.length} blocking relationship(s), and ${indirectNodes.length} second-hop entity/entities detected.`,
      affectedEntityIds: directAffectedIds,
      evidenceIds: directEvidenceIds,
      dataAvailable: true,
      mitigationHint: 'Review blocking and blocked issues with downstream owners before merging.',
    },
    {
      id: 'cross_team_impact',
      name: 'Cross-team impact',
      weight: weights.crossTeamImpact,
      rawScore: Math.round(crossTeamRaw),
      weightedContribution: Number(((crossTeamRaw * weights.crossTeamImpact) / 100).toFixed(1)),
      explanation: `${input.teams.length} team(s) across ${Math.max(1, distinctProjects.size)} Jira project(s) may be affected (${input.teams.map((t) => t.name).join(', ') || 'Single team'}).`,
      affectedEntityIds: nonRootNodes
        .filter((n) => n.entityType === 'team' || n.entityType === 'project')
        .map((n) => n.id),
      evidenceIds: teamEvidenceIds,
      dataAvailable: input.hasTeamworkGraphAccess || distinctProjects.size > 0,
      mitigationHint: 'Send proactive change notifications to each affected engineering lead.',
    },
    {
      id: 'priority_severity',
      name: 'Priority and severity',
      weight: weights.priorityAndSeverity,
      rawScore: Math.round(priorityRaw),
      weightedContribution: Number(((priorityRaw * weights.priorityAndSeverity) / 100).toFixed(1)),
      explanation: `Root issue priority is ${input.rootIssue.priority}${sensitivityBonus > 0 ? ' with high-sensitivity domain keywords (auth/payment/security/schema).' : '.'}`,
      affectedEntityIds: [`issue:${input.rootIssue.key}`],
      evidenceIds: input.evidence.slice(0, 1).map((e) => e.id),
      dataAvailable: true,
      mitigationHint: 'Require peer/security sign-off proportional to issue severity.',
    },
    {
      id: 'release_deadline_proximity',
      name: 'Release and deadline proximity',
      weight: weights.releaseAndDeadlineProximity,
      rawScore: Math.round(releaseRaw),
      weightedContribution: Number(((releaseRaw * weights.releaseAndDeadlineProximity) / 100).toFixed(1)),
      explanation: releaseExplanation,
      affectedEntityIds: [`issue:${input.rootIssue.key}`],
      evidenceIds: input.evidence.slice(0, 1).map((e) => e.id),
      dataAvailable: releaseDataAvailable,
      mitigationHint: 'Confirm release readiness with release managers if fixVersions or due dates are imminent.',
    },
    {
      id: 'documentation_review_gaps',
      name: 'Documentation and review gaps',
      weight: weights.documentationAndReviewGaps,
      rawScore: Math.round(docReviewRaw),
      weightedContribution: Number(((docReviewRaw * weights.documentationAndReviewGaps) / 100).toFixed(1)),
      explanation: docReviewExplanation,
      affectedEntityIds: [...docNodes, ...qaOrSecNodes].map((n) => n.id),
      evidenceIds: [...docNodes, ...qaOrSecNodes].flatMap((n) => n.evidenceIds),
      dataAvailable: docReviewAvailable,
      mitigationHint: 'Schedule a Confluence doc update and verify QA/security review tasks exist.',
    },
    {
      id: 'dependency_staleness',
      name: 'Dependency staleness',
      weight: weights.dependencyStaleness,
      rawScore: Math.round(stalenessRaw),
      weightedContribution: Number(((stalenessRaw * weights.dependencyStaleness) / 100).toFixed(1)),
      explanation: stalenessExplanation,
      affectedEntityIds: staleNodes.map((n) => n.id),
      evidenceIds: staleNodes.flatMap((n) => n.evidenceIds),
      dataAvailable: datedDeps.length > 0,
      mitigationHint: 'Ping owners of stale dependent tickets to confirm current status.',
    },
  ];

  const overallScore = clamp(
    Math.round(factors.reduce((sum, f) => sum + f.weightedContribution, 0)),
    0,
    100
  );
  const riskLevel = classifyRiskLevel(overallScore);

  // Separate confidence calculation based purely on evidence completeness and verification ratio
  const verifiedEvidenceCount = input.evidence.filter((e) => e.verified).length;
  const totalEvidenceCount = input.evidence.length;
  const verifiedRatio = totalEvidenceCount > 0 ? verifiedEvidenceCount / totalEvidenceCount : 0;

  let confidenceScore = 35; // Jira root issue retrieved
  if (directIssueNodes.length > 0 || input.evidence.length > 1) confidenceScore += 20;
  if (input.hasConfluenceAccess) confidenceScore += 15;
  if (input.hasTeamworkGraphAccess) confidenceScore += 20;
  if (releaseDataAvailable) confidenceScore += 10;
  if (inferredNodes.length > directNodes.length && directNodes.length === 0) {
    confidenceScore -= 15;
  }
  confidenceScore = clamp(Math.round(confidenceScore * (0.75 + 0.25 * verifiedRatio)), 15, 98);
  const confidenceLevel = classifyConfidence(confidenceScore);

  if (!input.hasTeamworkGraphAccess) {
    missingEvidenceNotes.push(
      'Teamwork Graph data was unavailable or unauthorized; cross-team and goal mappings rely only on Jira metadata.'
    );
  }

  const confidenceReason = `Confidence is ${confidenceLevel} (${confidenceScore}%) based on ${verifiedEvidenceCount} verified evidence source(s)${
    input.hasTeamworkGraphAccess ? ' including Teamwork Graph' : ' without Teamwork Graph'
  }${input.hasConfluenceAccess ? ' and Confluence search' : ' (Confluence unavailable)'}.`;

  const summary = `${input.rootIssue.key} carries a ${riskLevel} application-defined risk score (${overallScore}/100) driven primarily by ${
    [...factors].sort((a, b) => b.weightedContribution - a.weightedContribution)[0]?.name.toLowerCase() ??
    'dependency scope'
  }.`;

  return {
    overallScore,
    riskLevel,
    confidenceScore,
    confidenceLevel,
    confidenceReason,
    summary,
    factors,
    missingEvidenceNotes,
    classificationNotice:
      'Risk classifications (Low 0-29, Medium 30-59, High 60-79, Critical 80-100) are RippleMap application-defined scores, not official Atlassian risk ratings.',
  };
}
