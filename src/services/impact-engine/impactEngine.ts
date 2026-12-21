import type {
  ConfluencePageMatch,
  Evidence,
  ImpactAnalysis,
  ImpactEdge,
  ImpactNode,
  IntegrationStatus,
  JiraIssueRaw,
  OrganizationTeam,
  RelationshipType,
  SettingsConfig,
  TeamworkGraphContext,
} from '../../models/index';
import { DEFAULT_SETTINGS } from '../../utils/validation';
import { searchRelatedConfluenceDocs } from '../confluence/confluenceService';
import {
  buildBrowseUrl,
  extractIssueDescription,
  fetchIssueByKey,
  fetchProjectDetails,
  getSiteBaseUrl,
  searchRelatedIssuesByJql,
  type ForgeAuthMode,
  type JiraProjectDetails,
} from '../jira/jiraService';
import { generateRecommendations } from '../recommendations/recommendationEngine';
import { assessRisk, classifyRiskLevel } from '../risk-engine/riskEngine';
import { fetchTeamworkGraphContext } from '../teamwork-graph/teamworkGraphService';

export interface ImpactAnalysisInput {
  mode: 'live' | 'demo';
  rootIssue: JiraIssueRaw;
  secondaryIssues: JiraIssueRaw[];
  sameComponentOrVersionIssues: JiraIssueRaw[];
  projectDetails?: JiraProjectDetails;
  confluencePages: ConfluencePageMatch[];
  confluenceStatus: IntegrationStatus;
  teamworkGraph: TeamworkGraphContext;
  jiraStatus: IntegrationStatus;
  siteBaseUrl?: string;
  nowIso?: string;
}

function mapJiraLinkRelationship(typeName: string, direction: 'inward' | 'outward', labelText: string): {
  relationship: RelationshipType;
  label: string;
} {
  const combined = `${typeName} ${labelText}`.toLowerCase();
  if (combined.includes('is blocked by')) {
    return { relationship: 'IS_BLOCKED_BY', label: labelText || 'is blocked by' };
  }
  if (combined.includes('blocks')) {
    return { relationship: 'BLOCKS', label: labelText || 'blocks' };
  }
  if (combined.includes('depends')) {
    return { relationship: 'DEPENDS_ON', label: labelText || 'depends on' };
  }
  return { relationship: 'RELATES_TO', label: labelText || 'relates to' };
}

function scoreNodeRisk(status: string | undefined, priority: string | undefined, tier: 'direct' | 'indirect' | 'inferred', relationship: RelationshipType): number {
  const isDone = /done|closed|resolved/i.test(status || '');
  let base = tier === 'direct' ? 58 : tier === 'indirect' ? 42 : 34;
  if (relationship === 'BLOCKS' || relationship === 'IS_BLOCKED_BY') base += 20;
  if (/highest|critical|blocker/i.test(priority || '')) base += 18;
  else if (/high/i.test(priority || '')) base += 10;
  if (isDone) base -= 28;
  return Math.max(10, Math.min(96, base));
}

export function buildImpactAnalysisFromData(
  input: ImpactAnalysisInput,
  settings: SettingsConfig = DEFAULT_SETTINGS
): ImpactAnalysis {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const root = input.rootIssue;
  const rootProjectKey = root.fields.project?.key ?? root.key.split('-')[0];
  const rootProjectName = root.fields.project?.name ?? rootProjectKey;
  const rootDescription = extractIssueDescription(root);
  const rootComponents = (root.fields.components ?? []).map((c) => c.name);
  const rootFixVersions = (root.fields.fixVersions ?? []).map((v) => v.name);
  const rootLabels = root.fields.labels ?? [];
  const rootUrl = buildBrowseUrl(input.siteBaseUrl, root.key);

  const nodesMap = new Map<string, ImpactNode>();
  const edgesMap = new Map<string, ImpactEdge>();
  const evidenceList: Evidence[] = [];

  const addEvidence = (ev: Evidence): string => {
    evidenceList.push(ev);
    return ev.id;
  };

  const addNode = (node: ImpactNode) => {
    const existing = nodesMap.get(node.id);
    if (!existing) {
      nodesMap.set(node.id, node);
      return;
    }
    // Prefer verified/direct over inferred
    const tierOrder = { direct: 0, indirect: 1, inferred: 2 };
    if (
      (node.verified && !existing.verified) ||
      tierOrder[node.tier] < tierOrder[existing.tier]
    ) {
      nodesMap.set(node.id, {
        ...existing,
        ...node,
        evidenceIds: Array.from(new Set([...existing.evidenceIds, ...node.evidenceIds])),
      });
    } else {
      existing.evidenceIds = Array.from(new Set([...existing.evidenceIds, ...node.evidenceIds]));
    }
  };

  const addEdge = (edge: ImpactEdge) => {
    if (edge.source === edge.target) return;
    if (!edgesMap.has(edge.id)) {
      edgesMap.set(edge.id, edge);
    }
  };

  const rootEvidenceId = addEvidence({
    id: `ev-root-${root.key}`,
    sourceSystem: 'jira',
    sourceType: 'Jira Issue',
    sourceKey: root.key,
    title: `${root.key}: ${root.fields.summary}`,
    summary: `Root change issue (${root.fields.issuetype?.name ?? 'Issue'}, ${root.fields.status?.name ?? 'Unknown'}, Priority: ${root.fields.priority?.name ?? 'Medium'}).`,
    url: rootUrl,
    verified: true,
    timestamp: root.fields.updated,
  });

  const rootNodeId = `issue:${root.key}`;
  addNode({
    id: rootNodeId,
    key: root.key,
    label: `${root.key} · ${root.fields.summary}`,
    entityType: 'issue',
    tier: 'direct',
    sourceSystem: 'jira',
    verified: true,
    riskLevel: 'High',
    riskScore: 70,
    status: root.fields.status?.name ?? 'In Progress',
    priority: root.fields.priority?.name ?? 'Medium',
    ownerName: root.fields.assignee?.displayName,
    ownerId: root.fields.assignee?.accountId,
    projectKey: rootProjectKey,
    url: rootUrl,
    impactExplanation: 'Selected source issue being analyzed for downstream organizational impact.',
    relationshipToRoot: 'Source Change',
    evidenceIds: [rootEvidenceId],
    updatedAt: root.fields.updated,
  });

  // Root Project node
  const rootProjectNodeId = `project:${rootProjectKey}`;
  const projectEvidenceId = addEvidence({
    id: `ev-proj-${rootProjectKey}`,
    sourceSystem: 'jira',
    sourceType: 'Jira Project',
    sourceKey: rootProjectKey,
    title: `Project ${rootProjectName} (${rootProjectKey})`,
    summary: `Root issue belongs to Jira project ${rootProjectName}.`,
    verified: true,
  });
  addNode({
    id: rootProjectNodeId,
    key: rootProjectKey,
    label: `${rootProjectName} (${rootProjectKey})`,
    entityType: 'project',
    tier: 'direct',
    sourceSystem: 'jira',
    verified: true,
    riskLevel: 'Medium',
    riskScore: 45,
    ownerName: input.projectDetails?.leadName,
    ownerId: input.projectDetails?.leadAccountId,
    projectKey: rootProjectKey,
    url: input.siteBaseUrl ? `${input.siteBaseUrl.replace(/\/$/, '')}/browse/${rootProjectKey}` : undefined,
    impactExplanation: `Originating project hosting ${root.key}.`,
    relationshipToRoot: 'Belongs to project',
    evidenceIds: [projectEvidenceId],
  });
  addEdge({
    id: `edge-${rootNodeId}-${rootProjectNodeId}`,
    source: rootNodeId,
    target: rootProjectNodeId,
    relationship: 'BELONGS_TO',
    label: 'belongs to',
    tier: 'direct',
    sourceSystem: 'jira',
    verified: true,
    evidenceId: projectEvidenceId,
  });

  // Root Assignee node
  if (root.fields.assignee) {
    const userNodeId = `user:${root.fields.assignee.accountId}`;
    addNode({
      id: userNodeId,
      key: root.fields.assignee.displayName,
      label: root.fields.assignee.displayName,
      entityType: 'user',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      riskLevel: 'Low',
      riskScore: 25,
      ownerName: root.fields.assignee.displayName,
      ownerId: root.fields.assignee.accountId,
      projectKey: rootProjectKey,
      impactExplanation: `Primary assignee responsible for ${root.key}.`,
      relationshipToRoot: 'Assigned owner',
      evidenceIds: [rootEvidenceId],
    });
    addEdge({
      id: `edge-${rootNodeId}-${userNodeId}`,
      source: rootNodeId,
      target: userNodeId,
      relationship: 'ASSIGNED_TO',
      label: 'assigned to',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      evidenceId: rootEvidenceId,
    });
  }

  // Components
  for (const comp of root.fields.components ?? []) {
    const matchedComp = input.projectDetails?.components.find((c) => c.name === comp.name);
    const compLead = comp.lead?.displayName || matchedComp?.leadName;
    const compLeadId = comp.lead?.accountId || matchedComp?.leadAccountId;
    const compNodeId = `component:${rootProjectKey}:${comp.name}`;
    const compEvId = addEvidence({
      id: `ev-comp-${rootProjectKey}-${comp.name}`,
      sourceSystem: 'jira',
      sourceType: 'Jira Component',
      sourceKey: comp.name,
      title: `Component: ${comp.name}`,
      summary: `${root.key} modifies component "${comp.name}" in ${rootProjectKey}${compLead ? ` (Lead: ${compLead})` : ''}.`,
      verified: true,
    });
    addNode({
      id: compNodeId,
      key: comp.name,
      label: comp.name,
      entityType: 'component',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      riskLevel: 'Medium',
      riskScore: 48,
      ownerName: compLead,
      ownerId: compLeadId,
      projectKey: rootProjectKey,
      impactExplanation: `Software component directly tagged on ${root.key}.`,
      relationshipToRoot: 'Touches component',
      evidenceIds: [compEvId],
    });
    addEdge({
      id: `edge-${rootNodeId}-${compNodeId}`,
      source: rootNodeId,
      target: compNodeId,
      relationship: 'DEPENDS_ON',
      label: 'depends on',
      tier: 'direct',
      sourceSystem: 'jira',
      verified: true,
      evidenceId: compEvId,
    });
  }

  // Helper to attach linked Jira issues (direct and 2nd-hop)
  const directLinkedKeys = new Set<string>();

  const attachLinkedIssue = (
    parentNodeId: string,
    parentKey: string,
    linked: {
      id: string;
      key: string;
      summary?: string;
      status?: string;
      priority?: string;
      projectKey?: string;
      projectName?: string;
      assigneeName?: string;
      assigneeId?: string;
      updatedAt?: string;
    },
    rel: RelationshipType,
    relLabel: string,
    tier: 'direct' | 'indirect'
  ) => {
    const targetId = `issue:${linked.key}`;
    const targetProject = linked.projectKey ?? linked.key.split('-')[0];
    const targetUrl = buildBrowseUrl(input.siteBaseUrl, linked.key);
    const evId = addEvidence({
      id: `ev-link-${parentKey}-${linked.key}-${rel}`,
      sourceSystem: 'jira',
      sourceType: 'Jira Issue Link',
      sourceKey: linked.key,
      title: `${parentKey} ${relLabel} ${linked.key}`,
      summary: `Verified Jira relationship: ${parentKey} ${relLabel} ${linked.key} (${linked.summary ?? 'Linked issue'}, Status: ${linked.status ?? 'Unknown'}).`,
      url: targetUrl,
      verified: true,
      timestamp: linked.updatedAt,
    });

    const nodeScore = scoreNodeRisk(linked.status, linked.priority, tier, rel);
    addNode({
      id: targetId,
      key: linked.key,
      label: `${linked.key} · ${linked.summary ?? linked.key}`,
      entityType: 'issue',
      tier,
      sourceSystem: 'jira',
      verified: true,
      riskLevel: classifyRiskLevel(nodeScore),
      riskScore: nodeScore,
      status: linked.status ?? 'Unknown',
      priority: linked.priority ?? 'Medium',
      ownerName: linked.assigneeName,
      ownerId: linked.assigneeId,
      projectKey: targetProject,
      url: targetUrl,
      impactExplanation:
        tier === 'direct'
          ? `Directly connected to ${root.key} via "${relLabel}" link.`
          : `Indirectly connected (2nd-hop) through ${parentKey} via "${relLabel}".`,
      relationshipToRoot: tier === 'direct' ? relLabel : `Via ${parentKey} (${relLabel})`,
      evidenceIds: [evId],
      updatedAt: linked.updatedAt,
    });

    addEdge({
      id: `edge-${parentNodeId}-${targetId}-${rel}`,
      source: parentNodeId,
      target: targetId,
      relationship: rel,
      label: relLabel,
      tier,
      sourceSystem: 'jira',
      verified: true,
      evidenceId: evId,
    });

    // Cross-project node if outside root project
    if (targetProject && targetProject !== rootProjectKey) {
      const extProjId = `project:${targetProject}`;
      addNode({
        id: extProjId,
        key: targetProject,
        label: `${linked.projectName ?? targetProject} (${targetProject})`,
        entityType: 'project',
        tier,
        sourceSystem: 'jira',
        verified: true,
        riskLevel: 'Medium',
        riskScore: 52,
        projectKey: targetProject,
        url: input.siteBaseUrl ? `${input.siteBaseUrl.replace(/\/$/, '')}/browse/${targetProject}` : undefined,
        impactExplanation: `Downstream Jira project impacted via ${linked.key}.`,
        relationshipToRoot: `Cross-project via ${linked.key}`,
        evidenceIds: [evId],
      });
      addEdge({
        id: `edge-${targetId}-${extProjId}`,
        source: targetId,
        target: extProjId,
        relationship: 'BELONGS_TO',
        label: 'belongs to',
        tier,
        sourceSystem: 'jira',
        verified: true,
        evidenceId: evId,
      });
    }
  };

  // Parent issue
  if (root.fields.parent) {
    directLinkedKeys.add(root.fields.parent.key);
    attachLinkedIssue(
      rootNodeId,
      root.key,
      {
        id: root.fields.parent.id,
        key: root.fields.parent.key,
        summary: root.fields.parent.fields?.summary,
        status: root.fields.parent.fields?.status?.name,
      },
      'CHILD_OF',
      'child of',
      'direct'
    );
  }

  // Subtasks
  for (const sub of root.fields.subtasks ?? []) {
    directLinkedKeys.add(sub.key);
    attachLinkedIssue(
      rootNodeId,
      root.key,
      {
        id: sub.id,
        key: sub.key,
        summary: sub.fields?.summary,
        status: sub.fields?.status?.name,
      },
      'PARENT_OF',
      'parent of',
      'direct'
    );
  }

  // Direct issue links
  for (const link of root.fields.issuelinks ?? []) {
    const target = link.outwardIssue ?? link.inwardIssue;
    if (!target) continue;
    const direction = link.outwardIssue ? 'outward' : 'inward';
    const rawLabel = direction === 'outward' ? link.type.outward : link.type.inward;
    const mapped = mapJiraLinkRelationship(link.type.name, direction, rawLabel);
    directLinkedKeys.add(target.key);
    attachLinkedIssue(
      rootNodeId,
      root.key,
      {
        id: target.id,
        key: target.key,
        summary: target.fields?.summary,
        status: target.fields?.status?.name,
        priority: target.fields?.priority?.name,
        projectKey: target.fields?.project?.key,
        projectName: target.fields?.project?.name,
        assigneeName: target.fields?.assignee?.displayName,
        assigneeId: target.fields?.assignee?.accountId,
        updatedAt: target.fields?.updated,
      },
      mapped.relationship,
      mapped.label,
      'direct'
    );
  }

  // Second-hop issues from secondaryIssues
  for (const secIssue of input.secondaryIssues) {
    const secNodeId = `issue:${secIssue.key}`;
    if (nodesMap.has(secNodeId)) {
      // Enrich existing node with full assignee/updated/priority info
      const existing = nodesMap.get(secNodeId)!;
      existing.ownerName = existing.ownerName || secIssue.fields.assignee?.displayName;
      existing.ownerId = existing.ownerId || secIssue.fields.assignee?.accountId;
      existing.updatedAt = existing.updatedAt || secIssue.fields.updated;
      existing.priority = existing.priority || secIssue.fields.priority?.name;
      existing.status = secIssue.fields.status?.name || existing.status;
    }

    if (settings.maxGraphDepth >= 2) {
      for (const hopLink of secIssue.fields.issuelinks ?? []) {
        const hopTarget = hopLink.outwardIssue ?? hopLink.inwardIssue;
        if (!hopTarget || hopTarget.key === root.key) continue;
        const direction = hopLink.outwardIssue ? 'outward' : 'inward';
        const rawLabel = direction === 'outward' ? hopLink.type.outward : hopLink.type.inward;
        const mapped = mapJiraLinkRelationship(hopLink.type.name, direction, rawLabel);
        const hopTier: 'direct' | 'indirect' = directLinkedKeys.has(hopTarget.key) ? 'direct' : 'indirect';

        attachLinkedIssue(
          secNodeId,
          secIssue.key,
          {
            id: hopTarget.id,
            key: hopTarget.key,
            summary: hopTarget.fields?.summary,
            status: hopTarget.fields?.status?.name,
            priority: hopTarget.fields?.priority?.name,
            projectKey: hopTarget.fields?.project?.key,
            projectName: hopTarget.fields?.project?.name,
            assigneeName: hopTarget.fields?.assignee?.displayName,
            assigneeId: hopTarget.fields?.assignee?.accountId,
            updatedAt: hopTarget.fields?.updated,
          },
          mapped.relationship,
          mapped.label,
          hopTier
        );
      }
    }
  }

  // Inferred shared-component / shared-release relationships (strictly marked inferred & unverified!)
  if (settings.includeInferredSignals) {
    for (const candidate of input.sameComponentOrVersionIssues) {
      if (candidate.key === root.key || nodesMap.has(`issue:${candidate.key}`)) continue;
      const candidateComps = (candidate.fields.components ?? []).map((c) => c.name);
      const candidateVersions = (candidate.fields.fixVersions ?? []).map((v) => v.name);
      const sharedComps = candidateComps.filter((c) => rootComponents.includes(c));
      const sharedVersions = candidateVersions.filter((v) => rootFixVersions.includes(v));
      if (sharedComps.length === 0 && sharedVersions.length === 0) continue;

      const reasonBits: string[] = [];
      if (sharedComps.length > 0) reasonBits.push(`shared component (${sharedComps.join(', ')})`);
      if (sharedVersions.length > 0) reasonBits.push(`shared fixVersion (${sharedVersions.join(', ')})`);

      const evId = addEvidence({
        id: `ev-inferred-${root.key}-${candidate.key}`,
        sourceSystem: 'heuristic',
        sourceType: 'Inferred Jira Overlap',
        sourceKey: candidate.key,
        title: `Inferred overlap: ${candidate.key}`,
        summary: `No explicit Jira link exists; inferred potential coupling via ${reasonBits.join(' and ')}.`,
        url: buildBrowseUrl(input.siteBaseUrl, candidate.key),
        verified: false,
        timestamp: candidate.fields.updated,
      });

      const candNodeId = `issue:${candidate.key}`;
      const candProj = candidate.fields.project?.key ?? candidate.key.split('-')[0];
      addNode({
        id: candNodeId,
        key: candidate.key,
        label: `${candidate.key} · ${candidate.fields.summary}`,
        entityType: 'issue',
        tier: 'inferred',
        sourceSystem: 'heuristic',
        verified: false,
        riskLevel: 'Medium',
        riskScore: 38,
        status: candidate.fields.status?.name ?? 'Unknown',
        priority: candidate.fields.priority?.name ?? 'Medium',
        ownerName: candidate.fields.assignee?.displayName,
        ownerId: candidate.fields.assignee?.accountId,
        projectKey: candProj,
        url: buildBrowseUrl(input.siteBaseUrl, candidate.key),
        impactExplanation: `Inferred coupling (not an explicit Jira link) due to ${reasonBits.join(' and ')}. Verify with owner.`,
        relationshipToRoot: `Inferred via ${reasonBits[0]}`,
        evidenceIds: [evId],
        updatedAt: candidate.fields.updated,
      });
      addEdge({
        id: `edge-${rootNodeId}-${candNodeId}-inferred`,
        source: rootNodeId,
        target: candNodeId,
        relationship: 'CONNECTED_TO',
        label: `inferred (${reasonBits[0]})`,
        tier: 'inferred',
        sourceSystem: 'heuristic',
        verified: false,
        evidenceId: evId,
      });
    }
  }

  // Confluence documentation nodes
  for (const page of input.confluencePages) {
    const pageNodeId = `confluence:${page.id}`;
    const evId = addEvidence({
      id: `ev-conf-${page.id}`,
      sourceSystem: 'confluence',
      sourceType: 'Confluence Page',
      sourceKey: page.spaceKey ? `${page.spaceKey}:${page.id}` : page.id,
      title: page.title,
      summary: page.excerpt || `Confluence page in space ${page.spaceName || page.spaceKey || 'Unknown'} matched issue terms.`,
      url: page.url,
      verified: true,
      timestamp: page.lastModified,
    });
    addNode({
      id: pageNodeId,
      key: page.id,
      label: page.title,
      entityType: 'confluence_page',
      tier: 'direct',
      sourceSystem: 'confluence',
      verified: true,
      riskLevel: 'Medium',
      riskScore: 44,
      ownerName: page.ownerName,
      url: page.url,
      impactExplanation: `Documentation page referencing ${root.key} or related components; verify for drift after change.`,
      relationshipToRoot: 'Documents / references area',
      evidenceIds: [evId],
      updatedAt: page.lastModified,
    });
    addEdge({
      id: `edge-${pageNodeId}-${rootNodeId}`,
      source: pageNodeId,
      target: rootNodeId,
      relationship: 'DOCUMENTS',
      label: 'documents',
      tier: 'direct',
      sourceSystem: 'confluence',
      verified: true,
      evidenceId: evId,
    });
  }

  // Teamwork Graph Teams, Goals, Pull Requests
  const orgTeamsMap = new Map<string, OrganizationTeam>();

  for (const tgTeam of input.teamworkGraph.teams) {
    const teamNodeId = `team:${tgTeam.id}`;
    const evId = addEvidence({
      id: `ev-tg-team-${tgTeam.id}`,
      sourceSystem: 'teamwork_graph',
      sourceType: 'Teamwork Graph Team',
      sourceKey: tgTeam.name,
      title: `Teamwork Graph Team: ${tgTeam.name}`,
      summary: `Authenticated Teamwork Graph relationship linking contributors to ${tgTeam.name}${
        tgTeam.membersCount ? ` (${tgTeam.membersCount} members)` : ''
      }.`,
      verified: true,
    });

    addNode({
      id: teamNodeId,
      key: tgTeam.name,
      label: tgTeam.name,
      entityType: 'team',
      tier: 'direct',
      sourceSystem: 'teamwork_graph',
      verified: true,
      riskLevel: 'Medium',
      riskScore: 52,
      ownerName: tgTeam.memberNames?.[0],
      teamName: tgTeam.name,
      impactExplanation: `Team connected via Teamwork Graph to contributors on ${root.key}.`,
      relationshipToRoot: 'Teamwork Graph team',
      evidenceIds: [evId],
    });
    addEdge({
      id: `edge-${rootNodeId}-${teamNodeId}`,
      source: rootNodeId,
      target: teamNodeId,
      relationship: 'CONNECTED_TO',
      label: 'connected to team',
      tier: 'direct',
      sourceSystem: 'teamwork_graph',
      verified: true,
      evidenceId: evId,
    });

    orgTeamsMap.set(tgTeam.name, {
      id: tgTeam.id,
      name: tgTeam.name,
      sourceSystem: 'teamwork_graph',
      verified: true,
      leadName: tgTeam.memberNames?.[0],
      impactedNodeCount: 1,
      directImpactCount: 1,
      inferredImpactCount: 0,
      highestRisk: 'Medium',
      reason: `Connected via Atlassian Teamwork Graph (${tgTeam.membersCount ?? 'known'} team members).`,
    });
  }

  for (const goal of input.teamworkGraph.goals) {
    const goalNodeId = `goal:${goal.id}`;
    const evId = addEvidence({
      id: `ev-tg-goal-${goal.id}`,
      sourceSystem: 'teamwork_graph',
      sourceType: 'Teamwork Graph Goal',
      sourceKey: goal.id,
      title: `Goal: ${goal.title}`,
      summary: `Teamwork Graph organizational goal (${goal.status || 'Active'}) linked to contributors.`,
      url: goal.url,
      verified: true,
    });
    addNode({
      id: goalNodeId,
      key: goal.title,
      label: goal.title,
      entityType: 'goal',
      tier: 'indirect',
      sourceSystem: 'teamwork_graph',
      verified: true,
      riskLevel: 'Medium',
      riskScore: 46,
      status: goal.status,
      ownerName: goal.ownerName,
      url: goal.url,
      impactExplanation: `Organizational goal associated with contributors on ${root.key} via Teamwork Graph.`,
      relationshipToRoot: 'Aligns to goal',
      evidenceIds: [evId],
    });
    addEdge({
      id: `edge-${rootNodeId}-${goalNodeId}`,
      source: rootNodeId,
      target: goalNodeId,
      relationship: 'CONNECTED_TO',
      label: 'impacts goal',
      tier: 'indirect',
      sourceSystem: 'teamwork_graph',
      verified: true,
      evidenceId: evId,
    });
  }

  for (const pr of input.teamworkGraph.pullRequests) {
    const prNodeId = `pr:${pr.id}`;
    const evId = addEvidence({
      id: `ev-tg-pr-${pr.id}`,
      sourceSystem: 'teamwork_graph',
      sourceType: 'Pull Request',
      sourceKey: pr.id,
      title: `PR: ${pr.title}`,
      summary: `Pull request (${pr.status || 'OPEN'}) retrieved from Teamwork Graph.`,
      url: pr.url,
      verified: true,
    });
    addNode({
      id: prNodeId,
      key: pr.title,
      label: pr.title,
      entityType: 'pull_request',
      tier: 'direct',
      sourceSystem: 'teamwork_graph',
      verified: true,
      riskLevel: 'Medium',
      riskScore: 54,
      status: pr.status,
      ownerName: pr.authorName,
      url: pr.url,
      impactExplanation: `Active pull request associated via Teamwork Graph.`,
      relationshipToRoot: 'Code change PR',
      evidenceIds: [evId],
    });
    addEdge({
      id: `edge-${rootNodeId}-${prNodeId}`,
      source: rootNodeId,
      target: prNodeId,
      relationship: 'CONNECTED_TO',
      label: 'code PR',
      tier: 'direct',
      sourceSystem: 'teamwork_graph',
      verified: true,
      evidenceId: evId,
    });
  }

  // Derive project-based teams from Jira when Teamwork Graph teams are absent or partial
  for (const node of nodesMap.values()) {
    if (node.entityType === 'project' && node.projectKey) {
      const derivedTeamName = node.label.replace(/\s*\([^)]+\)$/, '') + ' Team';
      const existingByProj = Array.from(orgTeamsMap.values()).find((t) =>
        t.name.toLowerCase().includes(node.projectKey!.toLowerCase())
      );
      if (!existingByProj && !orgTeamsMap.has(derivedTeamName)) {
        const projectIssues = Array.from(nodesMap.values()).filter(
          (n) => n.entityType === 'issue' && n.projectKey === node.projectKey
        );
        const directHits = projectIssues.filter((n) => n.tier === 'direct' || n.tier === 'indirect').length;
        const inferredHits = projectIssues.filter((n) => n.tier === 'inferred').length;
        orgTeamsMap.set(derivedTeamName, {
          id: `jira-team-${node.projectKey}`,
          name: derivedTeamName,
          sourceSystem: 'jira',
          verified: directHits > 0,
          leadName: node.ownerName || projectIssues.find((i) => i.ownerName)?.ownerName,
          leadAccountId: node.ownerId || projectIssues.find((i) => i.ownerId)?.ownerId,
          impactedNodeCount: projectIssues.length,
          directImpactCount: directHits,
          inferredImpactCount: inferredHits,
          highestRisk: projectIssues.some((i) => i.riskLevel === 'Critical')
            ? 'Critical'
            : projectIssues.some((i) => i.riskLevel === 'High')
              ? 'High'
              : 'Medium',
          reason: `Jira project ${node.projectKey} contains ${projectIssues.length} connected issue(s).`,
        });
      }
    }
  }

  const nodes = Array.from(nodesMap.values());
  const edges = Array.from(edgesMap.values());
  const teams = Array.from(orgTeamsMap.values());

  const hasConfluenceAccess = input.confluenceStatus.status === 'connected';
  const hasTeamworkGraphAccess =
    input.teamworkGraph.status.status === 'connected' ||
    input.teamworkGraph.status.status === 'partial';

  const risk = assessRisk(
    {
      rootIssue: {
        key: root.key,
        summary: root.fields.summary,
        priority: root.fields.priority?.name ?? 'Medium',
        status: root.fields.status?.name ?? 'Unknown',
        dueDate: root.fields.duedate ?? undefined,
        fixVersions: rootFixVersions,
        labels: rootLabels,
        updatedAt: root.fields.updated ?? nowIso,
      },
      nodes,
      edges,
      teams,
      evidence: evidenceList,
      hasConfluenceAccess,
      hasTeamworkGraphAccess,
      weights: settings.weights,
      staleDependencyDays: settings.staleDependencyDays,
    },
    nowIso
  );

  // Align root node risk score with computed overall risk
  const rootNode = nodesMap.get(rootNodeId);
  if (rootNode) {
    rootNode.riskScore = risk.overallScore;
    rootNode.riskLevel = risk.riskLevel;
  }

  const recommendations = generateRecommendations({
    rootIssue: {
      key: root.key,
      summary: root.fields.summary,
      projectKey: rootProjectKey,
      fixVersions: rootFixVersions,
      labels: rootLabels,
      priority: root.fields.priority?.name ?? 'Medium',
    },
    nodes,
    edges,
    teams,
    risk,
    evidence: evidenceList,
  });

  const nonRootNodes = nodes.filter((n) => n.id !== rootNodeId);
  const directCount = nonRootNodes.filter((n) => n.tier === 'direct').length;
  const indirectCount = nonRootNodes.filter((n) => n.tier === 'indirect').length;
  const inferredCount = nonRootNodes.filter((n) => n.tier === 'inferred').length;
  const verifiedCount = nonRootNodes.filter((n) => n.verified).length;
  const documentationCount = nonRootNodes.filter((n) => n.entityType === 'confluence_page').length;
  const pullRequestCount = nonRootNodes.filter((n) => n.entityType === 'pull_request').length;
  const goalCount = nonRootNodes.filter((n) => n.entityType === 'goal').length;

  const impactedIssuesList = nonRootNodes
    .filter((n) => n.entityType === 'issue')
    .slice(0, 5)
    .map((n) => n.key)
    .join(', ');

  const integrations: IntegrationStatus[] = [
    input.jiraStatus,
    input.confluenceStatus,
    input.teamworkGraph.status,
    {
      id: 'rovo_agent',
      name: 'Rovo Impact Agent',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:agent (ripplemap-impact-agent) configured with 12 actions + release-readiness skill; verify inside Rovo.',
      lastCheckedAt: nowIso,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
    {
      id: 'rovo_mcp',
      name: 'Atlassian MCP Server',
      status: 'manifest_configured',
      detail: 'Manifest module rovo:mcp (ripplemap-mcp-server) configured with 12 tools; verify in Rovo Studio / MCP client.',
      lastCheckedAt: nowIso,
      scopesRequired: ['read:jira-work', 'write:jira-work'],
    },
  ];

  return {
    analysisId: `analysis-${root.key}-${Date.now()}`,
    analyzedAt: nowIso,
    mode: input.mode,
    rootIssue: {
      id: root.id,
      key: root.key,
      summary: root.fields.summary,
      description: rootDescription,
      issueType: root.fields.issuetype?.name ?? 'Task',
      status: root.fields.status?.name ?? 'Unknown',
      priority: root.fields.priority?.name ?? 'Medium',
      projectKey: rootProjectKey,
      projectName: rootProjectName,
      assigneeName: root.fields.assignee?.displayName,
      assigneeAccountId: root.fields.assignee?.accountId,
      reporterName: root.fields.reporter?.displayName,
      reporterAccountId: root.fields.reporter?.accountId,
      components: rootComponents,
      fixVersions: rootFixVersions,
      labels: rootLabels,
      dueDate: root.fields.duedate ?? undefined,
      updatedAt: root.fields.updated ?? nowIso,
      createdAt: root.fields.created ?? nowIso,
      url: rootUrl,
    },
    nodes,
    edges,
    teams,
    risk,
    recommendations,
    evidence: evidenceList,
    integrations,
    fourQuestions: {
      whatAffected:
        nonRootNodes.length > 0
          ? `${nonRootNodes.length} connected entity/entities (${directCount} direct, ${indirectCount} indirect, ${inferredCount} inferred), including ${impactedIssuesList || 'related project/documentation entities'}.`
          : `No downstream linked issues or external documents were found for ${root.key}.`,
      whyAffected: risk.summary,
      whoNeedsToKnow:
        teams.length > 0
          ? `${teams.map((t) => (t.leadName ? `${t.name} (${t.leadName})` : t.name)).join('; ')}.`
          : `Primary owner: ${root.fields.assignee?.displayName ?? 'Unassigned'}.`,
      whatNext:
        recommendations.length > 0
          ? `${recommendations.length} recommended action(s), starting with: ${recommendations[0].title}.`
          : 'No urgent remediation actions required; continue standard review.',
    },
    stats: {
      directCount,
      indirectCount,
      inferredCount,
      verifiedCount,
      affectedTeamsCount: teams.length,
      documentationCount,
      pullRequestCount,
      goalCount,
    },
  };
}

export async function analyzeJiraIssueImpact(
  issueKey: string,
  settings: SettingsConfig = DEFAULT_SETTINGS,
  cloudId?: string,
  authMode: ForgeAuthMode = 'user'
): Promise<ImpactAnalysis> {
  const siteBaseUrl = await getSiteBaseUrl(authMode);
  const rootIssue = await fetchIssueByKey(issueKey, authMode);
  const projectKey = rootIssue.fields.project?.key ?? rootIssue.key.split('-')[0];

  const linkedKeys = Array.from(
    new Set(
      [
        rootIssue.fields.parent?.key,
        ...(rootIssue.fields.subtasks ?? []).map((s) => s.key),
        ...(rootIssue.fields.issuelinks ?? [])
          .map((l) => l.outwardIssue?.key ?? l.inwardIssue?.key)
          .filter((k): k is string => Boolean(k)),
      ].filter((k): k is string => Boolean(k))
    )
  ).slice(0, 10);

  const rootComponents = (rootIssue.fields.components ?? []).map((c) => c.name);
  const rootVersions = (rootIssue.fields.fixVersions ?? []).map((v) => v.name);
  const rootLabels = rootIssue.fields.labels ?? [];

  // Build optional JQL for shared component/fixVersion inference
  const overlapClauses: string[] = [];
  if (rootComponents.length > 0) {
    overlapClauses.push(`component in (${rootComponents.map((c) => `"${c.replace(/"/g, '')}"`).join(',')})`);
  }
  if (rootVersions.length > 0) {
    overlapClauses.push(`fixVersion in (${rootVersions.map((v) => `"${v.replace(/"/g, '')}"`).join(',')})`);
  }
  const overlapJql =
    overlapClauses.length > 0
      ? `project = "${projectKey}" AND key != "${rootIssue.key}" AND (${overlapClauses.join(' OR ')}) ORDER BY updated DESC`
      : undefined;

  const accountIds = [
    rootIssue.fields.assignee?.accountId,
    rootIssue.fields.reporter?.accountId,
  ].filter((a): a is string => Boolean(a));

  const [
    projectDetails,
    secondaryIssues,
    sameComponentOrVersionIssues,
    confluenceResult,
    teamworkGraph,
  ] = await Promise.all([
    fetchProjectDetails(projectKey, authMode),
    Promise.all(
      linkedKeys.map((k) =>
        fetchIssueByKey(k, authMode).catch(() => null)
      )
    ).then((arr) => arr.filter((i): i is JiraIssueRaw => i !== null)),
    overlapJql && settings.includeInferredSignals
      ? searchRelatedIssuesByJql(overlapJql, 10, authMode)
      : Promise.resolve([]),
    searchRelatedConfluenceDocs({
      issueKey: rootIssue.key,
      summary: rootIssue.fields.summary,
      components: rootComponents,
      labels: rootLabels,
      limit: settings.confluenceSearchLimit,
      siteBaseUrl,
      authMode,
    }),
    fetchTeamworkGraphContext({
      accountIds,
      cloudId,
      authMode,
    }),
  ]);

  const jiraStatus: IntegrationStatus = {
    id: 'jira',
    name: 'Jira Cloud REST API',
    status: 'connected',
    detail: `Retrieved ${rootIssue.key} and ${secondaryIssues.length} linked issue(s).`,
    lastCheckedAt: new Date().toISOString(),
    scopesRequired: ['read:jira-work', 'write:jira-work', 'read:jira-user'],
  };

  return buildImpactAnalysisFromData(
    {
      mode: 'live',
      rootIssue,
      secondaryIssues,
      sameComponentOrVersionIssues,
      projectDetails,
      confluencePages: confluenceResult.pages,
      confluenceStatus: confluenceResult.status,
      teamworkGraph,
      jiraStatus,
      siteBaseUrl,
    },
    settings
  );
}
