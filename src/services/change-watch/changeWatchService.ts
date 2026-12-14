import type {
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ImpactAnalysis,
  JiraIssueRaw,
  MonitoringActivityEvent,
  WatchSubscription,
} from '../../models/index';
import {
  appendTenantMonitoringActivity,
  getSettings,
  getTenantCachedAnalysis,
  getTenantChangeRecords,
  getTenantMonitoringActivity,
  getTenantNotifications,
  hasProcessedCwEvent,
  markCwEventProcessed,
  normalizeTenantId,
  saveTenantCachedAnalysis,
  updateUserNotificationStatus,
  upsertTenantChangeRecord,
  upsertTenantNotifications,
} from '../../storage/kvsStore';
import { safeErrorMessage, sanitizeText } from '../../utils/validation';
import { analyzeJiraIssueImpact } from '../impact-engine/impactEngine';
import {
  buildBrowseUrl,
  fetchIssueByIdOrKey,
  getSiteBaseUrl,
} from '../jira/jiraService';
import {
  buildChangeWatchNotifications,
  compareImpactAnalyses,
  deriveImpactStatus,
  extractEvidenceSummaries,
  parseJiraEventPayload,
  type RawForgeEventContext,
} from './changeDetection';
import {
  findMatchingWatchesForEvent,
  listUserWatches,
  touchMatchedWatches,
} from './watchService';
import { syncPassportsWithChangeWatchEvent } from '../passport/passportService';

export interface ProcessTriggerResult {
  status:
    | 'processed'
    | 'self_generated_skipped'
    | 'duplicate_skipped'
    | 'invalid_payload'
    | 'unwatched'
    | 'failed';
  eventType?: string;
  eventId?: string;
  processedChangeIds?: string[];
  error?: string;
}

interface CandidateIssueTarget {
  issueId?: string;
  issueKey?: string;
  issueSummary?: string;
  projectId?: string;
  projectKey?: string;
  issueUrl?: string;
}

async function resolveCandidateTargets(
  parsed: ReturnType<typeof parseJiraEventPayload>,
  siteBaseUrl?: string
): Promise<CandidateIssueTarget[]> {
  const candidates: CandidateIssueTarget[] = [];

  if (parsed.isIssueLinkEvent) {
    const ids = [parsed.issueId, parsed.secondaryIssueId].filter((id): id is string => Boolean(id));
    const resolved = await Promise.all(
      ids.map((id) => fetchIssueByIdOrKey(id, 'app').catch(() => null))
    );
    for (let i = 0; i < ids.length; i += 1) {
      const raw = resolved[i];
      if (raw) {
        candidates.push({
          issueId: raw.id,
          issueKey: raw.key,
          issueSummary: raw.fields.summary,
          projectId: raw.fields.project?.id,
          projectKey: raw.fields.project?.key ?? raw.key.split('-')[0],
          issueUrl: buildBrowseUrl(siteBaseUrl, raw.key),
        });
      } else {
        candidates.push({
          issueId: ids[i],
          projectId: i === 0 ? parsed.projectId : parsed.secondaryProjectId,
        });
      }
    }
    return candidates;
  }

  let issueKey = parsed.issueKey;
  let issueId = parsed.issueId;
  let issueSummary = parsed.issueSummary;
  let projectId = parsed.projectId;
  let projectKey = parsed.projectKey;

  if (!issueKey || !projectKey || !issueSummary) {
    const lookupRef = issueKey || issueId;
    if (lookupRef) {
      try {
        const fetched: JiraIssueRaw = await fetchIssueByIdOrKey(lookupRef, 'app');
        issueId = fetched.id;
        issueKey = fetched.key;
        issueSummary = fetched.fields.summary;
        projectId = fetched.fields.project?.id;
        projectKey = fetched.fields.project?.key ?? fetched.key.split('-')[0];
      } catch {
        // Proceed with whatever fields the payload provided; reassessment will report API errors cleanly if unfetchable.
      }
    }
  }

  candidates.push({
    issueId,
    issueKey,
    issueSummary,
    projectId,
    projectKey,
    issueUrl: issueKey ? buildBrowseUrl(siteBaseUrl, issueKey) : undefined,
  });

  return candidates;
}

export async function processJiraTriggerEvent(
  rawEvent: unknown,
  context?: RawForgeEventContext
): Promise<ProcessTriggerResult> {
  const parsed = parseJiraEventPayload(rawEvent, context);

  // Prevent infinite self-generated event loops
  if (parsed.selfGenerated) {
    return {
      status: 'self_generated_skipped',
      eventType: parsed.eventType,
    };
  }

  if (!parsed.valid) {
    return {
      status: 'invalid_payload',
      eventType: parsed.eventType,
      error: parsed.invalidReason,
    };
  }

  const tenant = normalizeTenantId(parsed.cloudId);

  // Event idempotency / duplicate protection
  if (await hasProcessedCwEvent(tenant, parsed.eventId)) {
    return {
      status: 'duplicate_skipped',
      eventType: parsed.eventType,
      eventId: parsed.eventId,
    };
  }

  const siteBaseUrl = await getSiteBaseUrl('app').catch(() => undefined);
  const candidates = await resolveCandidateTargets(parsed, siteBaseUrl);

  const matchedTargets: Array<{
    target: CandidateIssueTarget;
    watches: WatchSubscription[];
  }> = [];

  for (const target of candidates) {
    const watches = await findMatchingWatchesForEvent(tenant, {
      issueId: target.issueId,
      issueKey: target.issueKey,
      projectId: target.projectId,
      projectKey: target.projectKey,
    });
    if (watches.length > 0) {
      matchedTargets.push({ target, watches });
    }
  }

  if (matchedTargets.length === 0) {
    return {
      status: 'unwatched',
      eventType: parsed.eventType,
      eventId: parsed.eventId,
    };
  }

  const settings = await getSettings();
  const processedChangeIds: string[] = [];
  let anyFailure = false;
  let lastErrorMessage: string | undefined;

  for (const { target, watches } of matchedTargets) {
    const watcherIds = Array.from(new Set(watches.map((w) => w.ownerAccountId)));
    const targetIssueRef = target.issueKey || target.issueId || 'UNKNOWN';
    const changeId = `cw-${targetIssueRef}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const receivedAt = parsed.timestampIso;

    await appendTenantMonitoringActivity(tenant, {
      id: `mon-rx-${changeId}`,
      cloudId: tenant,
      eventId: parsed.eventId,
      changeId,
      stage: 'event_received',
      issueKey: target.issueKey,
      projectKey: target.projectKey,
      title: `Jira event received for ${targetIssueRef}`,
      detail: `${parsed.eventType} (${parsed.changedFields.map((c) => c.field).join(', ') || 'update'})`,
      timestamp: receivedAt,
      watcherAccountIds: watcherIds,
      mode: 'live',
    });

    // Record queued/processing status before reassessment completes
    const queuedRecord: ChangeWatchRecord = {
      changeId,
      eventId: parsed.eventId,
      cloudId: tenant,
      eventType: parsed.eventType,
      issueId: target.issueId,
      issueKey: target.issueKey || targetIssueRef,
      issueSummary: target.issueSummary || `Issue ${targetIssueRef}`,
      projectId: target.projectId,
      projectKey: target.projectKey || 'UNKNOWN',
      issueUrl: target.issueUrl,
      actorAccountId: parsed.actorAccountId,
      matchedWatchIds: watches.map((w) => w.watchId),
      watcherAccountIds: watcherIds,
      detectedAt: receivedAt,
      primaryCategory: parsed.primaryCategory,
      changedFields: parsed.changedFields,
      impactStatus: 'processing',
      evidenceIds: [],
      evidenceSummaries: [],
      mode: 'live',
    };
    await upsertTenantChangeRecord(tenant, queuedRecord);

    await appendTenantMonitoringActivity(tenant, {
      id: `mon-start-${changeId}`,
      cloudId: tenant,
      eventId: parsed.eventId,
      changeId,
      stage: 'processing_started',
      issueKey: target.issueKey,
      projectKey: target.projectKey,
      title: `Started impact reassessment for ${targetIssueRef}`,
      detail: `Evaluating dependencies, teams, and risk deltas across ${watches.length} watch subscription(s).`,
      timestamp: new Date().toISOString(),
      watcherAccountIds: watcherIds,
      mode: 'live',
    });

    try {
      if (!target.issueKey) {
        throw new Error(`Unable to resolve Jira issue key for ${targetIssueRef}.`);
      }

      const previousAnalysis: ImpactAnalysis | undefined = await getTenantCachedAnalysis(
        tenant,
        target.issueKey
      );
      const newAnalysis = await analyzeJiraIssueImpact(
        target.issueKey,
        settings,
        tenant,
        'app'
      );

      const comparison = compareImpactAnalyses(previousAnalysis, newAnalysis);
      const impactStatus = deriveImpactStatus(comparison, parsed);
      const processedAt = new Date().toISOString();

      const completedRecord: ChangeWatchRecord = {
        ...queuedRecord,
        issueId: newAnalysis.rootIssue.id,
        issueKey: newAnalysis.rootIssue.key,
        issueSummary: newAnalysis.rootIssue.summary,
        projectKey: newAnalysis.rootIssue.projectKey,
        issueUrl: newAnalysis.rootIssue.url || queuedRecord.issueUrl,
        processedAt,
        impactStatus,
        comparison,
        evidenceIds: newAnalysis.evidence.map((e) => e.id),
        evidenceSummaries: extractEvidenceSummaries(newAnalysis),
      };

      await upsertTenantChangeRecord(tenant, completedRecord);
      await saveTenantCachedAnalysis(tenant, newAnalysis);
      try {
        await syncPassportsWithChangeWatchEvent(tenant, completedRecord);
      } catch {
        // Passport reassessment sync should never abort Change Watch trigger processing
      }
      await touchMatchedWatches(
        tenant,
        watches.map((w) => w.watchId),
        receivedAt,
        processedAt
      );

      await appendTenantMonitoringActivity(tenant, {
        id: `mon-done-${changeId}`,
        cloudId: tenant,
        eventId: parsed.eventId,
        changeId,
        stage: 'reassessment_completed',
        issueKey: newAnalysis.rootIssue.key,
        projectKey: newAnalysis.rootIssue.projectKey,
        title: `Completed impact reassessment for ${newAnalysis.rootIssue.key}`,
        detail: comparison.isFirstAssessment
          ? `First assessment scored ${comparison.newRiskScore}/100 (${comparison.newRiskLevel}).`
          : `Risk ${comparison.previousRiskScore} → ${comparison.newRiskScore}/100 (${(comparison.riskDelta ?? 0) >= 0 ? '+' : ''}${comparison.riskDelta ?? 0} pts).`,
        timestamp: processedAt,
        watcherAccountIds: watcherIds,
        mode: 'live',
      });

      if ((comparison.riskDelta ?? 0) > 0) {
        await appendTenantMonitoringActivity(tenant, {
          id: `mon-risk-${changeId}`,
          cloudId: tenant,
          eventId: parsed.eventId,
          changeId,
          stage: 'risk_increased',
          issueKey: newAnalysis.rootIssue.key,
          projectKey: newAnalysis.rootIssue.projectKey,
          title: `Risk increased on ${newAnalysis.rootIssue.key}`,
          detail: `Score rose by +${comparison.riskDelta} to ${comparison.newRiskScore}/100 (${comparison.newRiskLevel}).`,
          timestamp: processedAt,
          watcherAccountIds: watcherIds,
          mode: 'live',
        });
      }

      if (comparison.newlyDetectedDependencies.length > 0) {
        await appendTenantMonitoringActivity(tenant, {
          id: `mon-dep-${changeId}`,
          cloudId: tenant,
          eventId: parsed.eventId,
          changeId,
          stage: 'new_dependency_found',
          issueKey: newAnalysis.rootIssue.key,
          projectKey: newAnalysis.rootIssue.projectKey,
          title: `New dependency found on ${newAnalysis.rootIssue.key}`,
          detail: `Detected: ${comparison.newlyDetectedDependencies.join(', ')}.`,
          timestamp: processedAt,
          watcherAccountIds: watcherIds,
          mode: 'live',
        });
      }

      // Create in-app review notifications for meaningful changes, risk/dependency shifts, or first watch baseline
      const shouldNotify =
        parsed.hasMeaningfulChange ||
        comparison.isFirstAssessment ||
        (comparison.riskDelta ?? 0) !== 0 ||
        comparison.newlyDetectedDependencies.length > 0 ||
        comparison.removedDependencies.length > 0;

      if (shouldNotify) {
        const notifications = buildChangeWatchNotifications({
          changeRecord: completedRecord,
          matchedWatches: watches,
        });
        await upsertTenantNotifications(tenant, notifications);

        await appendTenantMonitoringActivity(tenant, {
          id: `mon-notif-${changeId}`,
          cloudId: tenant,
          eventId: parsed.eventId,
          changeId,
          stage: 'notification_created',
          issueKey: newAnalysis.rootIssue.key,
          projectKey: newAnalysis.rootIssue.projectKey,
          title: `Created ${notifications.length} review notification(s) for ${newAnalysis.rootIssue.key}`,
          detail: notifications[0]?.title || 'Review alert created for active watchers.',
          timestamp: processedAt,
          watcherAccountIds: watcherIds,
          mode: 'live',
        });
      }

      processedChangeIds.push(changeId);
    } catch (err) {
      anyFailure = true;
      const errMsg = safeErrorMessage(err, 'Failed to reassess Jira change');
      lastErrorMessage = errMsg;
      const failedAt = new Date().toISOString();

      await upsertTenantChangeRecord(tenant, {
        ...queuedRecord,
        processedAt: failedAt,
        impactStatus: 'failed',
        errorMessage: errMsg,
      });

      await touchMatchedWatches(
        tenant,
        watches.map((w) => w.watchId),
        receivedAt
      );

      await appendTenantMonitoringActivity(tenant, {
        id: `mon-fail-${changeId}`,
        cloudId: tenant,
        eventId: parsed.eventId,
        changeId,
        stage: 'processing_failed',
        issueKey: target.issueKey,
        projectKey: target.projectKey,
        title: `Change processing failed for ${targetIssueRef}`,
        detail: errMsg,
        timestamp: failedAt,
        watcherAccountIds: watcherIds,
        mode: 'live',
      });
    }
  }

  // Only mark event processed for idempotency when all matched target assessments succeeded
  if (!anyFailure) {
    await markCwEventProcessed(tenant, parsed.eventId);
    return {
      status: 'processed',
      eventType: parsed.eventType,
      eventId: parsed.eventId,
      processedChangeIds,
    };
  }

  return {
    status: 'failed',
    eventType: parsed.eventType,
    eventId: parsed.eventId,
    processedChangeIds,
    error: lastErrorMessage,
  };
}

export async function getUserChangeWatchDashboard(
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeWatchDashboardData> {
  const tenant = normalizeTenantId(cloudId);
  const [watches, allChanges, allNotifications, allMonitoring] = await Promise.all([
    listUserWatches(tenant, accountId),
    getTenantChangeRecords(tenant),
    getTenantNotifications(tenant),
    getTenantMonitoringActivity(tenant),
  ]);

  const changes = allChanges.filter(
    (c) => c.cloudId === tenant && c.watcherAccountIds.includes(accountId)
  );
  const notifications = allNotifications.filter(
    (n) => n.cloudId === tenant && n.recipientAccountId === accountId
  );
  const monitoringActivity = allMonitoring.filter(
    (m) => m.cloudId === tenant && m.watcherAccountIds.includes(accountId)
  );

  return {
    watches,
    changes,
    notifications,
    monitoringActivity,
    metrics: {
      watchedIssues: watches.filter((w) => w.watchType === 'issue' && w.enabled).length,
      watchedProjects: watches.filter((w) => w.watchType === 'project' && w.enabled).length,
      pendingReviews: notifications.filter((n) => n.status === 'unread').length,
      recentImpactChanges: changes.filter(
        (c) => c.impactStatus !== 'unchanged' && c.impactStatus !== 'failed'
      ).length,
    },
  };
}

export async function setNotificationReviewStatus(
  cloudId: string | undefined,
  accountId: string,
  notificationId: string,
  status: 'reviewed' | 'dismissed'
): Promise<ChangeWatchNotification[]> {
  return updateUserNotificationStatus(normalizeTenantId(cloudId), accountId, notificationId, status);
}

export async function runLiveWatchReassessmentNow(
  issueKey: string,
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeWatchDashboardData> {
  const tenant = normalizeTenantId(cloudId);
  const settings = await getSettings();
  const cleanKey = sanitizeText(issueKey, 40).toUpperCase();
  const previousAnalysis = await getTenantCachedAnalysis(tenant, cleanKey);
  const newAnalysis = await analyzeJiraIssueImpact(cleanKey, settings, tenant, 'user');
  const comparison = compareImpactAnalyses(previousAnalysis, newAnalysis);
  const nowIso = new Date().toISOString();

  await saveTenantCachedAnalysis(tenant, newAnalysis);

  const watches = await findMatchingWatchesForEvent(tenant, {
    issueId: newAnalysis.rootIssue.id,
    issueKey: newAnalysis.rootIssue.key,
    projectKey: newAnalysis.rootIssue.projectKey,
  });
  const ownerWatches = watches.filter((w) => w.ownerAccountId === accountId);
  const effectiveWatches =
    ownerWatches.length > 0
      ? ownerWatches
      : [
          {
            watchId: `manual-${cleanKey}`,
            cloudId: tenant,
            watchType: 'issue' as const,
            targetKey: newAnalysis.rootIssue.key,
            ownerAccountId: accountId,
            createdAt: nowIso,
            enabled: true,
            mode: 'live' as const,
          },
        ];

  const changeId = `cw-manual-${newAnalysis.rootIssue.key}-${Date.now()}`;
  const changeRecord: ChangeWatchRecord = {
    changeId,
    eventId: `manual-check:${newAnalysis.rootIssue.key}:${nowIso}`,
    cloudId: tenant,
    eventType: 'manual:change-watch:recheck',
    issueId: newAnalysis.rootIssue.id,
    issueKey: newAnalysis.rootIssue.key,
    issueSummary: newAnalysis.rootIssue.summary,
    projectKey: newAnalysis.rootIssue.projectKey,
    issueUrl: newAnalysis.rootIssue.url,
    actorAccountId: accountId,
    matchedWatchIds: effectiveWatches.map((w) => w.watchId),
    watcherAccountIds: [accountId],
    detectedAt: nowIso,
    processedAt: nowIso,
    primaryCategory: 'structural',
    changedFields: [
      {
        field: 'Manual watch check',
        category: 'structural',
        significance: 'medium',
      },
    ],
    impactStatus: deriveImpactStatus(comparison, {
      valid: true,
      eventId: '',
      eventType: 'manual:change-watch:recheck',
      selfGenerated: false,
      timestampIso: nowIso,
      isIssueLinkEvent: false,
      isIssueCreatedEvent: false,
      changedFields: [],
      primaryCategory: 'structural',
      hasMeaningfulChange: true,
    }),
    comparison,
    evidenceIds: newAnalysis.evidence.map((e) => e.id),
    evidenceSummaries: extractEvidenceSummaries(newAnalysis),
    mode: 'live',
  };

  await upsertTenantChangeRecord(tenant, changeRecord);
  try {
    await syncPassportsWithChangeWatchEvent(tenant, changeRecord);
  } catch {
    // Best-effort sync with existing Change Review Passports
  }
  await touchMatchedWatches(
    tenant,
    ownerWatches.map((w) => w.watchId),
    nowIso,
    nowIso
  );
  await appendTenantMonitoringActivity(tenant, {
    id: `mon-man-${changeId}`,
    cloudId: tenant,
    changeId,
    stage: 'reassessment_completed',
    issueKey: newAnalysis.rootIssue.key,
    projectKey: newAnalysis.rootIssue.projectKey,
    title: `Manual Change Watch re-check completed for ${newAnalysis.rootIssue.key}`,
    detail: comparison.isFirstAssessment
      ? `First assessment scored ${comparison.newRiskScore}/100 (${comparison.newRiskLevel}).`
      : `Risk ${comparison.previousRiskScore} → ${comparison.newRiskScore}/100.`,
    timestamp: nowIso,
    watcherAccountIds: [accountId],
    mode: 'live',
  });

  if (
    comparison.isFirstAssessment ||
    (comparison.riskDelta ?? 0) !== 0 ||
    comparison.newlyDetectedDependencies.length > 0
  ) {
    const notifications = buildChangeWatchNotifications({
      changeRecord,
      matchedWatches: effectiveWatches,
    });
    await upsertTenantNotifications(tenant, notifications);
  }

  return getUserChangeWatchDashboard(tenant, accountId);
}
