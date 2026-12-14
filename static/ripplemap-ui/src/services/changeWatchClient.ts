import {
  buildChangeWatchNotifications,
  compareImpactAnalyses,
  deriveImpactStatus,
  extractEvidenceSummaries,
  parseJiraEventPayload,
  type RawForgeJiraEvent,
} from '../../../../src/services/change-watch/changeDetection';
import { assessRisk, classifyRiskLevel } from '../../../../src/services/risk-engine/riskEngine';
import { clamp } from '../../../../src/utils/validation';
import type {
  ChangeWatchDashboardData,
  ChangeWatchRecord,
  ImpactAnalysis,
  SettingsConfig,
  WatchSubscription,
  WatchType,
} from '../types';

export interface DemoChangeEventPreset {
  id: string;
  label: string;
  description: string;
  targetIssueKey: string;
  eventPayload: RawForgeJiraEvent;
}

export interface DemoWatchSimulationOutcome {
  dashboard: ChangeWatchDashboardData;
  updatedAnalysis?: ImpactAnalysis;
  latestChange?: ChangeWatchRecord;
  notice: string;
}

const DEMO_CLOUD_ID = 'demo-site';
const DEMO_ACCOUNT_ID = 'demo-maya-lin';

function computeRiskWithEngineDelta(
  baseline: ImpactAnalysis,
  mutated: ImpactAnalysis,
  settings: SettingsConfig
): ImpactAnalysis['risk'] {
  const refNow = '2026-12-06T18:30:00Z';
  const baseAssessed = assessRisk(
    {
      rootIssue: {
        key: baseline.rootIssue.key,
        summary: baseline.rootIssue.summary,
        priority: baseline.rootIssue.priority,
        status: baseline.rootIssue.status,
        dueDate: baseline.rootIssue.dueDate,
        fixVersions: baseline.rootIssue.fixVersions,
        labels: baseline.rootIssue.labels,
        updatedAt: baseline.rootIssue.updatedAt,
      },
      nodes: baseline.nodes,
      edges: baseline.edges,
      teams: baseline.teams,
      evidence: baseline.evidence,
      hasConfluenceAccess: true,
      hasTeamworkGraphAccess: true,
      weights: settings.weights,
      staleDependencyDays: settings.staleDependencyDays,
    },
    refNow
  );

  const nextAssessed = assessRisk(
    {
      rootIssue: {
        key: mutated.rootIssue.key,
        summary: mutated.rootIssue.summary,
        priority: mutated.rootIssue.priority,
        status: mutated.rootIssue.status,
        dueDate: mutated.rootIssue.dueDate,
        fixVersions: mutated.rootIssue.fixVersions,
        labels: mutated.rootIssue.labels,
        updatedAt: mutated.rootIssue.updatedAt,
      },
      nodes: mutated.nodes,
      edges: mutated.edges,
      teams: mutated.teams,
      evidence: mutated.evidence,
      hasConfluenceAccess: true,
      hasTeamworkGraphAccess: true,
      weights: settings.weights,
      staleDependencyDays: settings.staleDependencyDays,
    },
    refNow
  );

  const rawDelta = nextAssessed.overallScore - baseAssessed.overallScore;
  const overallScore = clamp(baseline.risk.overallScore + rawDelta, 0, 100);
  const riskLevel = classifyRiskLevel(overallScore);

  return {
    ...nextAssessed,
    overallScore,
    riskLevel,
    summary: `[DEMO EVENT] ${mutated.rootIssue.key} reassessed to ${overallScore}/100 (${riskLevel}) after Jira update.`,
  };
}

function mutateDemoAnalysisForEvent(
  baseline: ImpactAnalysis,
  presetId: string,
  eventTs: string
): ImpactAnalysis {
  if (presetId === 'demo-ev-pay104-new-dep') {
    // Promote inferred PAY-119 into a verified direct blocker + add new edge & due date shift
    const hasPay119 = baseline.nodes.some((n) => n.id === 'issue:PAY-119');
    const nextNodes = hasPay119
      ? baseline.nodes.map((n) =>
          n.id === 'issue:PAY-119'
            ? {
                ...n,
                tier: 'direct' as const,
                sourceSystem: 'jira' as const,
                verified: true,
                riskLevel: 'High' as const,
                riskScore: 76,
                relationshipToRoot: 'blocks',
                impactExplanation:
                  'Newly verified Jira blocking link: PAY-104 directly blocks PAY-119 settlement batch gateway.',
              }
            : n
        )
      : [
          ...baseline.nodes,
          {
            id: 'issue:PAY-119',
            key: 'PAY-119',
            label: 'PAY-119 · Update webhook settlement batching for rotated OAuth tokens',
            entityType: 'issue' as const,
            tier: 'direct' as const,
            sourceSystem: 'jira' as const,
            verified: true,
            riskLevel: 'High' as const,
            riskScore: 76,
            status: 'To Do',
            priority: 'High',
            ownerName: 'Maya Lin',
            projectKey: 'PAYMENTS',
            impactExplanation:
              'Newly verified Jira blocking link added via avi:jira:created:issuelink.',
            relationshipToRoot: 'blocks',
            evidenceIds: ['ev-demo-cw-pay119'],
            updatedAt: eventTs,
          },
        ];

    const nextEdges = [
      ...baseline.edges.filter((e) => !(e.source === 'issue:PAY-104' && e.target === 'issue:PAY-119')),
      {
        id: 'e-cw-pay119',
        source: 'issue:PAY-104',
        target: 'issue:PAY-119',
        relationship: 'BLOCKS' as const,
        label: 'blocks (new link)',
        tier: 'direct' as const,
        sourceSystem: 'jira' as const,
        verified: true,
        evidenceId: 'ev-demo-cw-pay119',
      },
    ];

    return {
      ...baseline,
      analysisId: `demo-cw-${baseline.rootIssue.key}-${Date.now()}`,
      analyzedAt: eventTs,
      rootIssue: {
        ...baseline.rootIssue,
        updatedAt: eventTs,
      },
      nodes: nextNodes,
      edges: nextEdges,
      evidence: [
        {
          id: 'ev-demo-cw-pay119',
          sourceSystem: 'jira',
          sourceType: 'Jira Issue Link',
          sourceKey: 'PAY-119',
          title: 'PAY-104 blocks PAY-119 (new link)',
          summary: 'Verified issue link detected by Change Watch demo event simulator.',
          verified: true,
          timestamp: eventTs,
        },
        ...baseline.evidence,
      ],
    };
  }

  if (presetId === 'demo-ev-pay104-priority-deadline') {
    return {
      ...baseline,
      analysisId: `demo-cw-${baseline.rootIssue.key}-${Date.now()}`,
      analyzedAt: eventTs,
      rootIssue: {
        ...baseline.rootIssue,
        priority: 'Blocker',
        dueDate: '2026-12-08',
        fixVersions: Array.from(new Set([...baseline.rootIssue.fixVersions, '2026.12-Hotfix-0'])),
        updatedAt: eventTs,
      },
      nodes: [
        ...baseline.nodes,
        {
          id: 'issue:PAY-131',
          key: 'PAY-131',
          label: 'PAY-131 · Emergency merchant token rollover validation',
          entityType: 'issue',
          tier: 'direct',
          sourceSystem: 'jira',
          verified: true,
          riskLevel: 'Critical',
          riskScore: 85,
          status: 'In Progress',
          priority: 'Highest',
          ownerName: 'Maya Lin',
          projectKey: 'PAYMENTS',
          impactExplanation: 'Added alongside urgent priority escalation for 2026.12-Hotfix-0.',
          relationshipToRoot: 'blocks',
          evidenceIds: ['ev-demo-cw-131'],
          updatedAt: eventTs,
        },
      ],
      edges: [
        ...baseline.edges,
        {
          id: 'e-cw-pay131',
          source: 'issue:PAY-104',
          target: 'issue:PAY-131',
          relationship: 'BLOCKS',
          label: 'blocks',
          tier: 'direct',
          sourceSystem: 'jira',
          verified: true,
          evidenceId: 'ev-demo-cw-131',
        },
      ],
      evidence: [
        {
          id: 'ev-demo-cw-131',
          sourceSystem: 'jira',
          sourceType: 'Jira Issue',
          sourceKey: 'PAY-104',
          title: 'PAY-104 priority escalated & due date moved to 2026-12-08',
          summary: 'Release deadline moved 2 days earlier with hotfix target added.',
          verified: true,
          timestamp: eventTs,
        },
        ...baseline.evidence,
      ],
    };
  }

  // demo-ev-auth42-unlink: remove PLAT-89 / indirect link on AUTH-42 -> lowers dependency pressure
  return {
    ...baseline,
    analysisId: `demo-cw-${baseline.rootIssue.key}-${Date.now()}`,
    analyzedAt: eventTs,
    rootIssue: {
      ...baseline.rootIssue,
      updatedAt: eventTs,
    },
    nodes: baseline.nodes.filter((n) => n.key !== 'PLAT-89'),
    edges: baseline.edges.filter(
      (e) => e.target !== 'issue:PLAT-89' && e.source !== 'issue:PLAT-89'
    ),
  };
}

export function createDemoWatchSubscription(
  existing: WatchSubscription[],
  input: { watchType: WatchType; targetKey: string; targetLabel?: string }
): { watches: WatchSubscription[]; created: WatchSubscription } {
  const cleanKey = input.targetKey.trim().toUpperCase();
  if (!cleanKey) {
    throw new Error('Provide a valid Jira issue key or project key.');
  }
  const dup = existing.find(
    (w) => w.watchType === input.watchType && w.targetKey.toUpperCase() === cleanKey
  );
  if (dup) {
    throw new Error(`Demo Watch already exists for ${input.watchType} "${cleanKey}".`);
  }
  const nowIso = new Date().toISOString();
  const created: WatchSubscription = {
    watchId: `demo-watch-${input.watchType}-${cleanKey}-${Date.now().toString(36)}`,
    cloudId: DEMO_CLOUD_ID,
    watchType: input.watchType,
    targetKey: cleanKey,
    issueKey: input.watchType === 'issue' ? cleanKey : undefined,
    projectKey: input.watchType === 'project' ? cleanKey : cleanKey.split('-')[0],
    targetLabel: input.targetLabel || cleanKey,
    ownerAccountId: DEMO_ACCOUNT_ID,
    createdAt: nowIso,
    enabled: true,
    mode: 'demo',
  };
  return { watches: [created, ...existing], created };
}

export function applyDemoJiraEventSimulation(params: {
  currentDashboard: ChangeWatchDashboardData;
  preset: DemoChangeEventPreset;
  analysesByKey: Record<string, ImpactAnalysis>;
  settings: SettingsConfig;
}): DemoWatchSimulationOutcome {
  const { currentDashboard, preset, analysesByKey, settings } = params;
  const nowIso = new Date().toISOString();
  const payloadWithTime: RawForgeJiraEvent = {
    ...preset.eventPayload,
    timestamp: nowIso,
  };
  const parsed = parseJiraEventPayload(payloadWithTime, {
    cloudId: DEMO_CLOUD_ID,
    principal: { accountId: DEMO_ACCOUNT_ID },
  });

  const targetKey = preset.targetIssueKey;
  const baseline = analysesByKey[targetKey];
  if (!baseline) {
    throw new Error(`Sample baseline analysis for ${targetKey} was not found.`);
  }

  // Ensure matching active watches exist or match the sample issue/project
  const matchedWatches = currentDashboard.watches.filter(
    (w) =>
      w.enabled &&
      ((w.watchType === 'issue' && w.targetKey === targetKey) ||
        (w.watchType === 'project' && w.targetKey === baseline.rootIssue.projectKey))
  );

  const effectiveWatches =
    matchedWatches.length > 0
      ? matchedWatches
      : [
          {
            watchId: `demo-auto-watch-${targetKey}`,
            cloudId: DEMO_CLOUD_ID,
            watchType: 'issue' as const,
            targetKey,
            issueKey: targetKey,
            projectKey: baseline.rootIssue.projectKey,
            targetLabel: baseline.rootIssue.summary,
            ownerAccountId: DEMO_ACCOUNT_ID,
            createdAt: nowIso,
            enabled: true,
            mode: 'demo' as const,
          },
        ];

  const mutated = mutateDemoAnalysisForEvent(baseline, preset.id, nowIso);
  mutated.risk = computeRiskWithEngineDelta(baseline, mutated, settings);

  const comparison = compareImpactAnalyses(baseline, mutated);
  const impactStatus = deriveImpactStatus(comparison, parsed);
  const changeId = `demo-cw-${targetKey}-${Date.now().toString(36)}`;

  const changeRecord: ChangeWatchRecord = {
    changeId,
    eventId: parsed.eventId,
    cloudId: DEMO_CLOUD_ID,
    eventType: parsed.eventType,
    issueId: mutated.rootIssue.id,
    issueKey: mutated.rootIssue.key,
    issueSummary: mutated.rootIssue.summary,
    projectKey: mutated.rootIssue.projectKey,
    actorAccountId: DEMO_ACCOUNT_ID,
    matchedWatchIds: effectiveWatches.map((w) => w.watchId),
    watcherAccountIds: [DEMO_ACCOUNT_ID],
    detectedAt: nowIso,
    processedAt: nowIso,
    primaryCategory: parsed.primaryCategory,
    changedFields: parsed.changedFields,
    impactStatus,
    comparison,
    evidenceIds: mutated.evidence.map((e) => e.id),
    evidenceSummaries: extractEvidenceSummaries(mutated),
    mode: 'demo',
  };

  const notifications = buildChangeWatchNotifications({
    changeRecord,
    matchedWatches: effectiveWatches,
  });

  const nextActivity = [
    {
      id: `demo-mon-notif-${changeId}`,
      cloudId: DEMO_CLOUD_ID,
      eventId: parsed.eventId,
      changeId,
      stage: 'notification_created' as const,
      issueKey: mutated.rootIssue.key,
      projectKey: mutated.rootIssue.projectKey,
      title: `[DEMO] Created ${notifications.length} review notification for ${mutated.rootIssue.key}`,
      detail: notifications[0]?.title || 'Demo review notification created.',
      timestamp: nowIso,
      watcherAccountIds: [DEMO_ACCOUNT_ID],
      mode: 'demo' as const,
    },
    ...(comparison.newlyDetectedDependencies.length > 0
      ? [
          {
            id: `demo-mon-dep-${changeId}`,
            cloudId: DEMO_CLOUD_ID,
            eventId: parsed.eventId,
            changeId,
            stage: 'new_dependency_found' as const,
            issueKey: mutated.rootIssue.key,
            projectKey: mutated.rootIssue.projectKey,
            title: `[DEMO] New dependency found on ${mutated.rootIssue.key}`,
            detail: `Detected: ${comparison.newlyDetectedDependencies.join(', ')}.`,
            timestamp: nowIso,
            watcherAccountIds: [DEMO_ACCOUNT_ID],
            mode: 'demo' as const,
          },
        ]
      : []),
    ...((comparison.riskDelta ?? 0) > 0
      ? [
          {
            id: `demo-mon-risk-${changeId}`,
            cloudId: DEMO_CLOUD_ID,
            eventId: parsed.eventId,
            changeId,
            stage: 'risk_increased' as const,
            issueKey: mutated.rootIssue.key,
            projectKey: mutated.rootIssue.projectKey,
            title: `[DEMO] Risk increased on ${mutated.rootIssue.key}`,
            detail: `Score rose +${comparison.riskDelta} to ${comparison.newRiskScore}/100 (${comparison.newRiskLevel}).`,
            timestamp: nowIso,
            watcherAccountIds: [DEMO_ACCOUNT_ID],
            mode: 'demo' as const,
          },
        ]
      : []),
    {
      id: `demo-mon-done-${changeId}`,
      cloudId: DEMO_CLOUD_ID,
      eventId: parsed.eventId,
      changeId,
      stage: 'reassessment_completed' as const,
      issueKey: mutated.rootIssue.key,
      projectKey: mutated.rootIssue.projectKey,
      title: `[DEMO] Completed impact reassessment for ${mutated.rootIssue.key}`,
      detail: `Risk ${comparison.previousRiskScore} → ${comparison.newRiskScore}/100 (${(comparison.riskDelta ?? 0) >= 0 ? '+' : ''}${comparison.riskDelta ?? 0} pts).`,
      timestamp: nowIso,
      watcherAccountIds: [DEMO_ACCOUNT_ID],
      mode: 'demo' as const,
    },
    {
      id: `demo-mon-start-${changeId}`,
      cloudId: DEMO_CLOUD_ID,
      eventId: parsed.eventId,
      changeId,
      stage: 'processing_started' as const,
      issueKey: mutated.rootIssue.key,
      projectKey: mutated.rootIssue.projectKey,
      title: `[DEMO] Started impact reassessment for ${mutated.rootIssue.key}`,
      detail: `Matched ${effectiveWatches.length} active demo watch subscription(s).`,
      timestamp: nowIso,
      watcherAccountIds: [DEMO_ACCOUNT_ID],
      mode: 'demo' as const,
    },
    {
      id: `demo-mon-rx-${changeId}`,
      cloudId: DEMO_CLOUD_ID,
      eventId: parsed.eventId,
      changeId,
      stage: 'event_received' as const,
      issueKey: mutated.rootIssue.key,
      projectKey: mutated.rootIssue.projectKey,
      title: `[DEMO EVENT] ${parsed.eventType} on ${mutated.rootIssue.key}`,
      detail: parsed.changedFields.map((f) => f.field).join(', '),
      timestamp: nowIso,
      watcherAccountIds: [DEMO_ACCOUNT_ID],
      mode: 'demo' as const,
    },
    ...currentDashboard.monitoringActivity,
  ].slice(0, 60);

  const nextWatches = currentDashboard.watches.map((w) =>
    effectiveWatches.some((ew) => ew.watchId === w.watchId)
      ? { ...w, lastProcessedEventAt: nowIso, lastAnalysisAt: nowIso }
      : w
  );

  const nextChanges = [changeRecord, ...currentDashboard.changes].slice(0, 60);
  const nextNotifications = [...notifications, ...currentDashboard.notifications].slice(0, 60);

  return {
    dashboard: {
      watches: nextWatches,
      changes: nextChanges,
      notifications: nextNotifications,
      monitoringActivity: nextActivity,
      metrics: {
        watchedIssues: nextWatches.filter((w) => w.watchType === 'issue' && w.enabled).length,
        watchedProjects: nextWatches.filter((w) => w.watchType === 'project' && w.enabled).length,
        pendingReviews: nextNotifications.filter((n) => n.status === 'unread').length,
        recentImpactChanges: nextChanges.filter(
          (c) => c.impactStatus !== 'unchanged' && c.impactStatus !== 'failed'
        ).length,
      },
    },
    updatedAnalysis: mutated,
    latestChange: changeRecord,
    notice: `Demo event "${preset.label}" processed for ${mutated.rootIssue.key} (Risk ${comparison.previousRiskScore} → ${comparison.newRiskScore}/100).`,
  };
}
