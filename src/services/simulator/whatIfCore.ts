import type {
  Evidence,
  ImpactAnalysis,
  ImpactEdge,
  ImpactNode,
  JiraIssueRaw,
  OrganizationTeam,
  RecommendedAction,
  RiskLevel,
  SettingsConfig,
  WhatIfChangeScope,
  WhatIfChangeType,
  WhatIfComparison,
  WhatIfEntityImpact,
  WhatIfFactorDelta,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../../models/index';
import { DEFAULT_SETTINGS, clamp, sanitizeText } from '../../utils/validation';
import { generateRecommendations } from '../recommendations/recommendationEngine';
import { assessRisk, classifyRiskLevel } from '../risk-engine/riskEngine';

export interface RunWhatIfOptions {
  extraRealIssues?: JiraIssueRaw[];
  siteBaseUrl?: string;
  nowIso?: string;
}

const CHANGE_TYPE_META: Record<
  WhatIfChangeType,
  {
    label: string;
    keywords: string[];
    severityWeightBoost: number;
    impactsDocs: boolean;
    impactsSecurity: boolean;
    impactsSchemaOrContract: boolean;
  }
> = {
  authentication_change: {
    label: 'Authentication change',
    keywords: ['auth', 'oauth', 'token', 'security', 'credential'],
    severityWeightBoost: 12,
    impactsDocs: true,
    impactsSecurity: true,
    impactsSchemaOrContract: true,
  },
  api_modification: {
    label: 'API modification',
    keywords: ['api', 'contract', 'endpoint', 'breaking-contract'],
    severityWeightBoost: 10,
    impactsDocs: true,
    impactsSecurity: false,
    impactsSchemaOrContract: true,
  },
  database_schema_change: {
    label: 'Database schema change',
    keywords: ['schema', 'migration', 'database', 'storage'],
    severityWeightBoost: 14,
    impactsDocs: true,
    impactsSecurity: false,
    impactsSchemaOrContract: true,
  },
  service_replacement: {
    label: 'Service replacement',
    keywords: ['service', 'migration', 'gateway', 'replacement', 'auth'],
    severityWeightBoost: 15,
    impactsDocs: true,
    impactsSecurity: true,
    impactsSchemaOrContract: true,
  },
  dependency_upgrade: {
    label: 'Dependency upgrade',
    keywords: ['dependency', 'upgrade', 'version'],
    severityWeightBoost: 6,
    impactsDocs: false,
    impactsSecurity: false,
    impactsSchemaOrContract: false,
  },
  configuration_change: {
    label: 'Configuration change',
    keywords: ['config', 'configuration', 'toggle'],
    severityWeightBoost: 4,
    impactsDocs: false,
    impactsSecurity: false,
    impactsSchemaOrContract: false,
  },
};

const SCOPE_META: Record<
  WhatIfChangeScope,
  {
    label: string;
    includesIndirect: boolean;
    includesCrossProject: boolean;
    includesInferred: boolean;
    elevationDelta: number;
  }
> = {
  isolated: {
    label: 'Isolated (local component/project)',
    includesIndirect: false,
    includesCrossProject: false,
    includesInferred: false,
    elevationDelta: -6,
  },
  cross_component: {
    label: 'Cross-component (same product & shared components)',
    includesIndirect: false,
    includesCrossProject: false,
    includesInferred: true,
    elevationDelta: 6,
  },
  cross_project: {
    label: 'Cross-project (multi-team dependencies)',
    includesIndirect: true,
    includesCrossProject: true,
    includesInferred: true,
    elevationDelta: 12,
  },
  org_wide: {
    label: 'Org-wide (all connected teams, docs & goals)',
    includesIndirect: true,
    includesCrossProject: true,
    includesInferred: true,
    elevationDelta: 18,
  },
};

function severityToPriority(severity: RiskLevel): string {
  if (severity === 'Critical') return 'Highest';
  if (severity === 'High') return 'High';
  if (severity === 'Medium') return 'Medium';
  return 'Low';
}

function buildBrowseUrl(siteBaseUrl: string | undefined, issueKey: string): string | undefined {
  if (!siteBaseUrl) return undefined;
  return `${siteBaseUrl.replace(/\/$/, '')}/browse/${issueKey}`;
}

function cloneNode(n: ImpactNode): ImpactNode {
  return {
    ...n,
    evidenceIds: [...n.evidenceIds],
    simulationStatus: n.simulationStatus ?? 'unchanged',
  };
}

function cloneEdge(e: ImpactEdge): ImpactEdge {
  return { ...e };
}

function cloneEvidence(ev: Evidence): Evidence {
  return { ...ev };
}

function cloneTeam(t: OrganizationTeam): OrganizationTeam {
  return { ...t };
}

export function normalizeWhatIfScenario(
  input: Partial<WhatIfScenarioInput>,
  baseline: ImpactAnalysis
): WhatIfScenarioInput {
  const defaultComponent = baseline.rootIssue.components[0] || '';
  const defaultRelease = baseline.rootIssue.fixVersions[0] || '';
  const startingPointType =
    input.startingPointType === 'project' ||
    input.startingPointType === 'component' ||
    input.startingPointType === 'dependency'
      ? input.startingPointType
      : 'issue';

  const changeType: WhatIfChangeType =
    input.changeType && input.changeType in CHANGE_TYPE_META
      ? input.changeType
      : 'service_replacement';

  const changeScope: WhatIfChangeScope =
    input.changeScope && input.changeScope in SCOPE_META
      ? input.changeScope
      : 'cross_project';

  const estimatedSeverity: RiskLevel =
    input.estimatedSeverity === 'Low' ||
    input.estimatedSeverity === 'Medium' ||
    input.estimatedSeverity === 'High' ||
    input.estimatedSeverity === 'Critical'
      ? input.estimatedSeverity
      : baseline.risk.riskLevel;

  const cleanDesc =
    sanitizeText(input.changeDescription, 600) ||
    `Hypothetical ${CHANGE_TYPE_META[changeType].label.toLowerCase()} anchored on ${baseline.rootIssue.key}`;

  return {
    scenarioId: sanitizeText(input.scenarioId, 80) || undefined,
    name: sanitizeText(input.name, 120) || `${baseline.rootIssue.key} · ${CHANGE_TYPE_META[changeType].label}`,
    startingPointType,
    issueKey: baseline.rootIssue.key,
    projectKey: sanitizeText(input.projectKey, 40) || baseline.rootIssue.projectKey,
    componentName: sanitizeText(input.componentName, 80) || defaultComponent || undefined,
    dependencyKey: sanitizeText(input.dependencyKey, 80) || undefined,
    changeDescription: cleanDesc,
    affectedComponent: sanitizeText(input.affectedComponent, 80) || defaultComponent,
    changeType,
    changeScope,
    estimatedSeverity,
    proposedRelease:
      input.proposedRelease !== undefined
        ? sanitizeText(input.proposedRelease, 80)
        : defaultRelease,
  };
}

function isNodeInSimulatedScope(
  node: ImpactNode,
  rootNodeId: string,
  rootProjectKey: string,
  scenario: WhatIfScenarioInput,
  scopeCfg: (typeof SCOPE_META)[WhatIfChangeScope]
): boolean {
  if (node.id === rootNodeId) return true;
  if (node.entityType === 'project' && node.projectKey === rootProjectKey) return true;
  if (node.entityType === 'user' && node.projectKey === rootProjectKey) return true;

  const targetComponent = scenario.affectedComponent.trim().toLowerCase();
  const matchesTargetComponent =
    Boolean(targetComponent) &&
    (node.key.toLowerCase().includes(targetComponent) ||
      node.label.toLowerCase().includes(targetComponent) ||
      node.impactExplanation.toLowerCase().includes(targetComponent));

  if (matchesTargetComponent) return true;

  if (scenario.startingPointType === 'dependency' && scenario.dependencyKey) {
    if (node.key === scenario.dependencyKey) return true;
  }

  if (node.tier === 'inferred' && !scopeCfg.includesInferred) return false;
  if (node.tier === 'indirect' && !scopeCfg.includesIndirect) return false;

  if (!scopeCfg.includesCrossProject && node.projectKey && node.projectKey !== rootProjectKey) {
    // Direct cross-project blockers stay visible in baseline, but isolated scope treats only same-project/component as active blast radius
    if (scenario.changeScope === 'isolated') return false;
  }

  if (scenario.changeScope === 'isolated' && (node.entityType === 'goal' || node.entityType === 'team')) {
    return node.projectKey === rootProjectKey;
  }

  return true;
}

export function simulateWhatIfFromBaseline(
  baseline: ImpactAnalysis,
  rawScenario: Partial<WhatIfScenarioInput>,
  settings: SettingsConfig = DEFAULT_SETTINGS,
  options: RunWhatIfOptions = {}
): WhatIfSimulationResult {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const scenario = normalizeWhatIfScenario(rawScenario, baseline);
  const typeMeta = CHANGE_TYPE_META[scenario.changeType];
  const scopeCfg = SCOPE_META[scenario.changeScope];
  const rootNodeId = `issue:${baseline.rootIssue.key}`;
  const rootProjectKey = baseline.rootIssue.projectKey;

  const baselineNodeById = new Map<string, ImpactNode>(
    baseline.nodes.map((n) => [n.id, n])
  );

  // Clone baseline evidence, nodes, edges
  const simEvidence: Evidence[] = baseline.evidence.map(cloneEvidence);
  const simNodes: ImpactNode[] = baseline.nodes.map(cloneNode);
  const simEdges: ImpactEdge[] = baseline.edges.map(cloneEdge);
  const existingNodeIds = new Set(simNodes.map((n) => n.id));
  const existingEdgeIds = new Set(simEdges.map((e) => e.id));

  // Add ONLY real extra Jira issues discovered via Live JQL for affectedComponent / proposedRelease
  const extraIssues = options.extraRealIssues ?? [];
  for (const cand of extraIssues) {
    const candId = `issue:${cand.key}`;
    if (cand.key === baseline.rootIssue.key || existingNodeIds.has(candId)) continue;
    const candProject = cand.fields.project?.key ?? cand.key.split('-')[0];
    const candUrl = buildBrowseUrl(options.siteBaseUrl, cand.key);
    const matchedReasons: string[] = [];
    if (
      scenario.affectedComponent &&
      (cand.fields.components ?? []).some(
        (c) => c.name.toLowerCase() === scenario.affectedComponent.toLowerCase()
      )
    ) {
      matchedReasons.push(`component "${scenario.affectedComponent}"`);
    }
    if (
      scenario.proposedRelease &&
      (cand.fields.fixVersions ?? []).some(
        (v) => v.name.toLowerCase() === scenario.proposedRelease.toLowerCase()
      )
    ) {
      matchedReasons.push(`fixVersion "${scenario.proposedRelease}"`);
    }
    if (matchedReasons.length === 0) continue;

    const evId = `ev-sim-real-${cand.key}`;
    simEvidence.push({
      id: evId,
      sourceSystem: 'heuristic',
      sourceType: 'Inferred Simulation Overlap',
      sourceKey: cand.key,
      title: `Inferred overlap via ${matchedReasons.join(' and ')}: ${cand.key}`,
      summary: `Real Jira issue ${cand.key} shares ${matchedReasons.join(' and ')} with the simulated change, without an explicit Jira issue link.`,
      url: candUrl,
      verified: false,
      timestamp: cand.fields.updated,
    });

    const newNode: ImpactNode = {
      id: candId,
      key: cand.key,
      label: `${cand.key} · ${cand.fields.summary}`,
      entityType: 'issue',
      tier: 'inferred',
      sourceSystem: 'heuristic',
      verified: false,
      riskLevel: 'Medium',
      riskScore: clamp(44 + scopeCfg.elevationDelta, 20, 88),
      status: cand.fields.status?.name ?? 'Unknown',
      priority: cand.fields.priority?.name ?? 'Medium',
      ownerName: cand.fields.assignee?.displayName,
      projectKey: candProject,
      url: candUrl,
      impactExplanation: `Newly exposed in simulation via shared ${matchedReasons.join(' and ')} (inferred coupling, not an explicit link).`,
      relationshipToRoot: `Inferred via ${matchedReasons[0]}`,
      evidenceIds: [evId],
      updatedAt: cand.fields.updated,
      simulationStatus: 'newly_exposed',
    };
    newNode.riskLevel = classifyRiskLevel(newNode.riskScore);
    simNodes.push(newNode);
    existingNodeIds.add(candId);

    const edgeId = `edge-sim-${rootNodeId}-${candId}`;
    if (!existingEdgeIds.has(edgeId)) {
      simEdges.push({
        id: edgeId,
        source: rootNodeId,
        target: candId,
        relationship: 'CONNECTED_TO',
        label: `inferred (${matchedReasons[0]})`,
        tier: 'inferred',
        sourceSystem: 'heuristic',
        verified: false,
        evidenceId: evId,
      });
      existingEdgeIds.add(edgeId);
    }
  }

  // Record explicit hypothetical assumption evidence (never marked as verified organizational fact)
  const hypothesisEvId = `ev-hypothesis-${baseline.rootIssue.key}`;
  const assumptions: string[] = [
    `Hypothetical change type: ${typeMeta.label} (${scenario.estimatedSeverity} estimated severity).`,
    `Assumed blast-radius scope: ${scopeCfg.label}.`,
  ];
  if (scenario.affectedComponent) {
    assumptions.push(`Targeted component/service in simulation: "${scenario.affectedComponent}".`);
  }
  if (scenario.proposedRelease) {
    assumptions.push(`Proposed target release: "${scenario.proposedRelease}".`);
  } else {
    assumptions.push('No proposed release version specified; release proximity evaluates without a fixVersion.');
  }

  simEvidence.push({
    id: hypothesisEvId,
    sourceSystem: 'heuristic',
    sourceType: 'Hypothetical Assumption',
    sourceKey: scenario.affectedComponent || baseline.rootIssue.key,
    title: `Simulation hypothesis: ${scenario.name}`,
    summary: `${scenario.changeDescription} (Assumed ${typeMeta.label}, ${scopeCfg.label}, ${scenario.estimatedSeverity} severity). Simulation assumption only — not a verified organizational fact.`,
    verified: false,
    isHypothetical: true,
    timestamp: nowIso,
  });

  // Add a single clearly-labeled hypothetical target node ONLY if affectedComponent is not already represented in baseline nodes
  const targetCompLower = scenario.affectedComponent.trim().toLowerCase();
  const matchedExistingComp = targetCompLower
    ? simNodes.find(
        (n) =>
          (n.entityType === 'component' || n.entityType === 'service') &&
          n.key.toLowerCase() === targetCompLower
      )
    : undefined;

  if (scenario.affectedComponent && !matchedExistingComp) {
    const hypNodeId = `hypothesis:component:${scenario.affectedComponent}`;
    const hypScore = clamp(
      (scenario.estimatedSeverity === 'Critical'
        ? 82
        : scenario.estimatedSeverity === 'High'
          ? 68
          : scenario.estimatedSeverity === 'Medium'
            ? 45
            : 24) + Math.max(0, scopeCfg.elevationDelta),
      15,
      95
    );
    simNodes.push({
      id: hypNodeId,
      key: scenario.affectedComponent,
      label: `Hypothetical target: ${scenario.affectedComponent}`,
      entityType: 'service',
      tier: 'inferred',
      sourceSystem: 'heuristic',
      verified: false,
      riskLevel: classifyRiskLevel(hypScore),
      riskScore: hypScore,
      impactExplanation: `Hypothetical assumption: "${scenario.changeDescription}" targets ${scenario.affectedComponent}. Not a verified Jira/Teamwork Graph entity.`,
      relationshipToRoot: `Hypothetical (${typeMeta.label})`,
      evidenceIds: [hypothesisEvId],
      simulationStatus: 'hypothetical',
    });
    simEdges.push({
      id: `edge-hyp-${rootNodeId}-${hypNodeId}`,
      source: rootNodeId,
      target: hypNodeId,
      relationship: 'CONNECTED_TO',
      label: 'hypothetical change',
      tier: 'inferred',
      sourceSystem: 'heuristic',
      verified: false,
      isHypothetical: true,
      evidenceId: hypothesisEvId,
    });
  }

  // Filter active scope nodes for risk evaluation while keeping visual graph informative
  const scopedNodes = simNodes.filter((n) =>
    n.simulationStatus === 'hypothetical' ||
    n.simulationStatus === 'newly_exposed' ||
    isNodeInSimulatedScope(n, rootNodeId, rootProjectKey, scenario, scopeCfg)
  );
  const scopedNodeIds = new Set(scopedNodes.map((n) => n.id));
  const scopedEdges = simEdges.filter(
    (e) => scopedNodeIds.has(e.source) && scopedNodeIds.has(e.target)
  );

  // Recalculate simulated risk scores on each scoped non-root node cleanly
  const entityImpacts: WhatIfEntityImpact[] = [];
  for (const node of scopedNodes) {
    if (node.id === rootNodeId) continue;
    const baseNode = baselineNodeById.get(node.id);

    if (node.simulationStatus === 'hypothetical') {
      entityImpacts.push({
        nodeId: node.id,
        key: node.key,
        label: node.label,
        entityType: node.entityType,
        classification: 'hypothetical',
        baselineRiskScore: null,
        simulatedRiskScore: node.riskScore,
        riskLevel: node.riskLevel,
        status: 'hypothetical',
        reason: node.impactExplanation,
      });
      continue;
    }

    if (node.simulationStatus === 'newly_exposed') {
      entityImpacts.push({
        nodeId: node.id,
        key: node.key,
        label: node.label,
        entityType: node.entityType,
        classification: 'inferred',
        baselineRiskScore: null,
        simulatedRiskScore: node.riskScore,
        riskLevel: node.riskLevel,
        status: 'newly_affected',
        reason: node.impactExplanation,
      });
      continue;
    }

    // Evaluate whether hypothetical change elevates this existing baseline dependency
    let delta = 0;
    const reasons: string[] = [];

    if (
      targetCompLower &&
      (node.key.toLowerCase().includes(targetCompLower) ||
        node.label.toLowerCase().includes(targetCompLower) ||
        node.impactExplanation.toLowerCase().includes(targetCompLower))
    ) {
      delta += 12;
      reasons.push(`directly references "${scenario.affectedComponent}"`);
    }

    if (typeMeta.impactsDocs && node.entityType === 'confluence_page') {
      delta += 14;
      reasons.push(`${typeMeta.label.toLowerCase()} may require documentation updates`);
    }

    if (
      typeMeta.impactsSecurity &&
      (node.entityType === 'issue' || node.entityType === 'team') &&
      (/auth|security|token|payment|checkout/i.test(node.label) ||
        /security/i.test(node.teamName || ''))
    ) {
      delta += 10;
      reasons.push('touches security/auth boundary');
    }

    if (
      scenario.dependencyKey &&
      node.key === scenario.dependencyKey
    ) {
      delta += 10;
      reasons.push('selected as simulation focus dependency');
    }

    if (node.entityType === 'issue' && scopeCfg.elevationDelta !== 0) {
      const hasBlocking = scopedEdges.some(
        (e) =>
          (e.source === node.id || e.target === node.id) &&
          (e.relationship === 'BLOCKS' || e.relationship === 'IS_BLOCKED_BY')
      );
      if (hasBlocking || node.tier === 'direct') {
        delta += Math.round(scopeCfg.elevationDelta * 0.6);
        if (scopeCfg.elevationDelta > 0) {
          reasons.push(`${scenario.changeScope.replace('_', ' ')} blast radius`);
        }
      }
    }

    // Severity scaling adjustment
    if (scenario.estimatedSeverity === 'Critical') delta += 5;
    else if (scenario.estimatedSeverity === 'Low') delta -= 12;

    const nextScore = clamp((baseNode?.riskScore ?? node.riskScore) + delta, 10, 98);
    const scoreDiff = nextScore - (baseNode?.riskScore ?? node.riskScore);
    node.riskScore = nextScore;
    node.riskLevel = classifyRiskLevel(nextScore);

    if (scoreDiff >= 6) {
      node.simulationStatus = 'elevated';
      node.impactExplanation = `${node.impactExplanation} [Simulated: risk +${scoreDiff} due to ${reasons.join(', ') || typeMeta.label.toLowerCase()}.]`;
    } else {
      node.simulationStatus = 'unchanged';
    }

    const requiresReview =
      scoreDiff >= 6 ||
      node.riskLevel === 'Critical' ||
      node.riskLevel === 'High' ||
      (typeMeta.impactsDocs && node.entityType === 'confluence_page');

    entityImpacts.push({
      nodeId: node.id,
      key: node.key,
      label: node.label,
      entityType: node.entityType,
      classification: node.verified ? 'verified' : 'inferred',
      baselineRiskScore: baseNode?.riskScore ?? null,
      simulatedRiskScore: node.riskScore,
      riskLevel: node.riskLevel,
      status: scoreDiff >= 6 ? 'elevated_risk' : requiresReview ? 'requires_review' : 'unchanged',
      reason:
        reasons.length > 0
          ? `Existing ${node.verified ? 'verified' : 'inferred'} entity ${reasons.join(' and ')}.`
          : node.impactExplanation,
    });
  }

  // Recompute teams in scope without inventing new teams
  const scopedProjectKeys = new Set(
    scopedNodes.map((n) => n.projectKey).filter((p): p is string => Boolean(p))
  );
  const scopedTeams = baseline.teams
    .map(cloneTeam)
    .filter((t) => {
      if (scenario.changeScope !== 'isolated') return true;
      // In isolated scope keep teams tied to root project or teamwork graph nodes still in scope
      return (
        t.name.toLowerCase().includes(rootProjectKey.toLowerCase()) ||
        scopedNodes.some((n) => n.entityType === 'team' && n.key === t.name) ||
        Array.from(scopedProjectKeys).some((p) => t.name.toLowerCase().includes(p.toLowerCase()))
      );
    });

  // Determine integration availability from baseline integrations (never fabricate access)
  const confStatus = baseline.integrations.find((i) => i.id === 'confluence');
  const tgStatus = baseline.integrations.find((i) => i.id === 'teamwork_graph');
  const hasConfluenceAccess = confStatus?.status === 'connected';
  const hasTeamworkGraphAccess =
    tgStatus?.status === 'connected' || tgStatus?.status === 'partial';

  // Construct simulated root metadata reflecting scenario inputs for assessRisk()
  const mergedLabels = Array.from(
    new Set([...baseline.rootIssue.labels, ...typeMeta.keywords])
  );
  const simulatedFixVersions = scenario.proposedRelease
    ? [scenario.proposedRelease]
    : [];
  const simulatedPriority = severityToPriority(scenario.estimatedSeverity);
  const simulatedSummary = `${baseline.rootIssue.summary} — [What-if: ${scenario.changeDescription}]`;

  const simulatedRisk = assessRisk(
    {
      rootIssue: {
        key: baseline.rootIssue.key,
        summary: simulatedSummary,
        priority: simulatedPriority,
        status: baseline.rootIssue.status,
        dueDate: baseline.rootIssue.dueDate,
        fixVersions: simulatedFixVersions,
        labels: mergedLabels,
        updatedAt: baseline.rootIssue.updatedAt,
      },
      nodes: scopedNodes,
      edges: scopedEdges,
      teams: scopedTeams,
      evidence: simEvidence,
      hasConfluenceAccess,
      hasTeamworkGraphAccess,
      weights: settings.weights,
      staleDependencyDays: settings.staleDependencyDays,
    },
    nowIso
  );

  // Align root node risk in simulated graph
  const simRootNode = scopedNodes.find((n) => n.id === rootNodeId);
  if (simRootNode) {
    simRootNode.riskScore = simulatedRisk.overallScore;
    simRootNode.riskLevel = simulatedRisk.riskLevel;
    simRootNode.priority = simulatedPriority;
  }

  // Generate recommendations from existing engine + scenario-specific remediation proposals
  const baseRecommendations = generateRecommendations({
    rootIssue: {
      key: baseline.rootIssue.key,
      summary: `${baseline.rootIssue.summary} (${scenario.changeDescription})`,
      projectKey: baseline.rootIssue.projectKey,
      fixVersions: simulatedFixVersions,
      labels: mergedLabels,
      priority: simulatedPriority,
    },
    nodes: scopedNodes,
    edges: scopedEdges,
    teams: scopedTeams,
    risk: simulatedRisk,
    evidence: simEvidence,
  });

  const extraScenarioRecs: RecommendedAction[] = [];
  const hasCategory = (cat: RecommendedAction['category']) =>
    baseRecommendations.some((r) => r.category === cat);

  if (
    (scenario.changeType === 'api_modification' || scenario.changeType === 'service_replacement') &&
    !hasCategory('documentation_update')
  ) {
    extraScenarioRecs.push({
      id: `rec-sim-apidoc-${baseline.rootIssue.key}`,
      title: `Review API Documentation & Consumer Contracts (${scenario.affectedComponent || baseline.rootIssue.key})`,
      explanation: `Simulated ${typeMeta.label.toLowerCase()} may introduce contract changes for downstream consumers.`,
      reason: `Hypothetical scenario targets ${scenario.affectedComponent || baseline.rootIssue.key} under ${scopeCfg.label}.`,
      category: 'documentation_update',
      priority: simulatedRisk.overallScore >= 60 ? 'High' : 'Medium',
      targetOwnerOrTeam: baseline.rootIssue.assigneeName || 'Service Owner',
      relatedKey: baseline.rootIssue.key,
      suggestedNextStep: 'Audit OpenAPI/Confluence specs and confirm backwards compatibility before implementation.',
      evidenceIds: [hypothesisEvId],
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: baseline.rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap What-if] Review API & contract docs for ${baseline.rootIssue.key}`,
        description: `Simulated remediation task from What-if scenario "${scenario.name}".\n\nChange: ${scenario.changeDescription}\nComponent: ${scenario.affectedComponent || 'N/A'}\nSimulated Risk: ${simulatedRisk.overallScore}/100 (${simulatedRisk.riskLevel})`,
        labels: ['ripplemap-remediation', 'what-if-simulation', 'api-review'],
      },
    });
  }

  if (
    (scenario.changeType === 'service_replacement' ||
      scenario.changeType === 'dependency_upgrade' ||
      scenario.changeType === 'database_schema_change') &&
    !hasCategory('dependency_review')
  ) {
    extraScenarioRecs.push({
      id: `rec-sim-dep-${baseline.rootIssue.key}`,
      title: `Review Service Dependencies & Rollback Plan (${scenario.affectedComponent || baseline.rootIssue.key})`,
      explanation: `Simulated ${typeMeta.label.toLowerCase()} requires dependency sequencing and compatibility verification across connected issues.`,
      reason: `Hypothetical scenario estimates ${scenario.estimatedSeverity} severity with ${scopedNodes.filter((n) => n.id !== rootNodeId).length} scoped entities.`,
      category: 'dependency_review',
      priority: scenario.estimatedSeverity === 'Critical' ? 'Critical' : 'High',
      targetOwnerOrTeam: scopedTeams[0]?.name || 'Platform Engineering',
      relatedKey: baseline.rootIssue.key,
      suggestedNextStep: 'Verify dual-write / fallback behavior and stage rollout sequencing with downstream owners.',
      evidenceIds: [hypothesisEvId],
      canCreateJiraTask: true,
      suggestedTask: {
        projectKey: baseline.rootIssue.projectKey,
        issueType: 'Task',
        summary: `[RippleMap What-if] Review dependencies & rollback for ${scenario.affectedComponent || baseline.rootIssue.key}`,
        description: `Simulated remediation task from What-if scenario "${scenario.name}".\n\nChange Type: ${typeMeta.label}\nScope: ${scopeCfg.label}\nChange Description: ${scenario.changeDescription}\nSimulated Risk: ${simulatedRisk.overallScore}/100 (${simulatedRisk.riskLevel})`,
        labels: ['ripplemap-remediation', 'what-if-simulation', 'dependency-review'],
      },
    });
  }

  const simulatedRecommendations = [...baseRecommendations, ...extraScenarioRecs];

  // Build factor-by-factor diff explaining why each factor changed
  const factorDeltas: WhatIfFactorDelta[] = simulatedRisk.factors.map((simFactor) => {
    const baseFactor = baseline.risk.factors.find((f) => f.id === simFactor.id);
    const baselineRaw = baseFactor?.rawScore ?? 0;
    const baselineWeighted = baseFactor?.weightedContribution ?? 0;
    const rawDelta = simFactor.rawScore - baselineRaw;
    const weightedDelta = Number((simFactor.weightedContribution - baselineWeighted).toFixed(1));
    const changed = rawDelta !== 0 || Math.abs(weightedDelta) >= 0.1;

    let reason = 'No change relative to baseline under current scenario parameters.';
    if (changed) {
      if (simFactor.id === 'priority_severity') {
        reason = `Severity modeled as ${scenario.estimatedSeverity} (${simulatedPriority}) with ${typeMeta.label.toLowerCase()} domain signals (baseline priority: ${baseline.rootIssue.priority}).`;
      } else if (simFactor.id === 'release_deadline_proximity') {
        reason = scenario.proposedRelease
          ? `Proposed release "${scenario.proposedRelease}" evaluated against deadline rules (baseline: ${baseline.rootIssue.fixVersions.join(', ') || 'None'}).`
          : `Proposed release cleared in simulation (baseline had: ${baseline.rootIssue.fixVersions.join(', ') || 'None'}).`;
      } else if (simFactor.id === 'cross_team_impact') {
        reason = `Scope "${scopeCfg.label}" includes ${scopedTeams.length} team(s) across ${Math.max(1, scopedProjectKeys.size)} project(s) (baseline: ${baseline.teams.length} team(s)).`;
      } else if (simFactor.id === 'direct_dependency_impact') {
        reason = `Scope "${scopeCfg.label}" evaluates ${scopedNodes.filter((n) => n.id !== rootNodeId && n.entityType === 'issue').length} connected issue(s) (baseline: ${baseline.nodes.filter((n) => n.id !== rootNodeId && n.entityType === 'issue').length}).`;
      } else if (simFactor.id === 'documentation_review_gaps') {
        reason = simFactor.explanation;
      } else if (simFactor.id === 'dependency_staleness') {
        reason = simFactor.explanation;
      }
    }

    return {
      factorId: simFactor.id,
      factorName: simFactor.name,
      weight: simFactor.weight,
      baselineRawScore: baselineRaw,
      simulatedRawScore: simFactor.rawScore,
      rawDelta,
      baselineWeighted,
      simulatedWeighted: simFactor.weightedContribution,
      weightedDelta,
      changed,
      reason,
    };
  });

  const nonRootScoped = scopedNodes.filter((n) => n.id !== rootNodeId);
  const directCount = nonRootScoped.filter((n) => n.tier === 'direct').length;
  const indirectCount = nonRootScoped.filter((n) => n.tier === 'indirect').length;
  const inferredCount = nonRootScoped.filter((n) => n.tier === 'inferred').length;
  const verifiedCount = nonRootScoped.filter((n) => n.verified).length;
  const documentationCount = nonRootScoped.filter((n) => n.entityType === 'confluence_page').length;
  const pullRequestCount = nonRootScoped.filter((n) => n.entityType === 'pull_request').length;
  const goalCount = nonRootScoped.filter((n) => n.entityType === 'goal').length;

  const simulatedAnalysis: ImpactAnalysis = {
    analysisId: `sim-${baseline.rootIssue.key}-${Date.now()}`,
    analyzedAt: nowIso,
    mode: baseline.mode,
    rootIssue: {
      ...baseline.rootIssue,
      summary: simulatedSummary,
      priority: simulatedPriority,
      fixVersions: simulatedFixVersions,
      labels: mergedLabels,
      components: scenario.affectedComponent
        ? Array.from(new Set([...baseline.rootIssue.components, scenario.affectedComponent]))
        : baseline.rootIssue.components,
    },
    nodes: scopedNodes,
    edges: scopedEdges,
    teams: scopedTeams,
    risk: {
      ...simulatedRisk,
      classificationNotice: `${simulatedRisk.classificationNotice} Simulation results reflect hypothetical assumptions and do not modify Jira.`,
    },
    recommendations: simulatedRecommendations,
    evidence: simEvidence,
    integrations: baseline.integrations,
    fourQuestions: {
      whatAffected: `Simulation (${scopeCfg.label}): ${nonRootScoped.length} scoped entity/entities (${verifiedCount} verified baseline, ${inferredCount} inferred/hypothetical).`,
      whyAffected: simulatedRisk.summary,
      whoNeedsToKnow:
        scopedTeams.length > 0
          ? scopedTeams.map((t) => (t.leadName ? `${t.name} (${t.leadName})` : t.name)).join('; ')
          : `Primary owner: ${baseline.rootIssue.assigneeName ?? 'Unassigned'}.`,
      whatNext:
        simulatedRecommendations.length > 0
          ? `${simulatedRecommendations.length} simulated action(s), starting with: ${simulatedRecommendations[0].title}.`
          : 'No additional remediation actions flagged by the simulation.',
    },
    stats: {
      directCount,
      indirectCount,
      inferredCount,
      verifiedCount,
      affectedTeamsCount: scopedTeams.length,
      documentationCount,
      pullRequestCount,
      goalCount,
    },
  };

  const newlyAffectedEntities = entityImpacts.filter(
    (e) => e.status === 'newly_affected' || e.status === 'hypothetical'
  );
  const dependenciesRequiringReview = entityImpacts
    .filter((e) => e.status === 'elevated_risk' || e.status === 'requires_review')
    .sort((a, b) => b.simulatedRiskScore - a.simulatedRiskScore);

  const missingInformation = Array.from(
    new Set([
      ...simulatedRisk.missingEvidenceNotes,
      ...(scenario.affectedComponent ? [] : ['No specific affected component was specified in the scenario.']),
      ...(baseline.mode === 'demo'
        ? ['Demo Mode uses deterministic sample PAY-104 organization data rather than a live Jira tenant.']
        : []),
    ])
  );

  const comparison: WhatIfComparison = {
    baselineScore: baseline.risk.overallScore,
    baselineRiskLevel: baseline.risk.riskLevel,
    baselineConfidenceScore: baseline.risk.confidenceScore,
    baselineConfidenceLevel: baseline.risk.confidenceLevel,
    simulatedScore: simulatedRisk.overallScore,
    simulatedRiskLevel: simulatedRisk.riskLevel,
    simulatedConfidenceScore: simulatedRisk.confidenceScore,
    simulatedConfidenceLevel: simulatedRisk.confidenceLevel,
    riskDelta: simulatedRisk.overallScore - baseline.risk.overallScore,
    confidenceDelta: simulatedRisk.confidenceScore - baseline.risk.confidenceScore,
    factorDeltas,
    newlyAffectedEntities,
    dependenciesRequiringReview,
    missingInformation,
    assumptions,
  };

  return {
    simulationId: `whatif-${baseline.rootIssue.key}-${Date.now()}`,
    simulatedAt: nowIso,
    mode: baseline.mode,
    isSimulation: true,
    notice:
      baseline.mode === 'demo'
        ? 'SIMULATION IN DEMO MODE — Uses PAY-104 sample organization data. No live Jira data read or modified.'
        : 'READ-ONLY SIMULATION — Hypothetical changes are evaluated against real workspace data without modifying Jira.',
    scenario,
    baselineAnalysis: baseline,
    simulatedAnalysis,
    comparison,
  };
}
