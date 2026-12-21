import type {
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ConfluencePublishPreview,
  ConfluenceSpaceOption,
  CreateTaskInput,
  CreateTaskResult,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../../models/index';
import {
  appendActivity,
  getSettings,
  getTenantCachedAnalysis,
  getTenantChangeRecords,
  getTenantPassports,
  normalizeTenantId,
  saveTenantCachedAnalysis,
  saveTenantPassports,
  upsertTenantNotifications,
  upsertTenantPassport,
} from '../../storage/kvsStore';
import {
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  safeErrorMessage,
  sanitizeText,
} from '../../utils/validation';
import {
  getConfluencePublishReadiness,
  listConfluenceSpaces,
  publishConfluencePageV2,
} from '../confluence/confluenceService';
import { analyzeJiraIssueImpact } from '../impact-engine/impactEngine';
import {
  createJiraTask,
  fetchAuthenticatedUser,
  fetchJiraUserByAccountId,
  getSiteBaseUrl,
} from '../jira/jiraService';
import { runLiveWhatIfSimulation } from '../simulator/whatIfService';
import {
  appendPassportAuditEvent,
  applyDraftEdit,
  applyReassessmentToPassport,
  applyWorkflowTransition,
  assignReviewerRecord,
  attachWhatIfScenarioToPassport,
  buildPassportConfluenceXhtml,
  buildPassportFromAnalysis,
  canUserAccessPassport,
  computePassportDashboardMetrics,
  flagPassportReassessmentForChangeWatch,
  recordDecisionOnPassport,
  reopenPassportRecord,
} from './passportCore';

async function resolveActor(accountId: string): Promise<{
  accountId: string;
  displayName: string;
  verifiedIdentity: boolean;
}> {
  const me = await fetchAuthenticatedUser();
  if (me && me.accountId === accountId) {
    return me;
  }
  const lookup = await fetchJiraUserByAccountId(accountId);
  return {
    accountId,
    displayName: lookup.displayName || accountId,
    verifiedIdentity: lookup.verifiedIdentity,
  };
}

async function loadAuthorizedPassport(
  cloudId: string | undefined,
  accountId: string,
  passportId: string
): Promise<{ tenant: string; passport: ChangeReviewPassport }> {
  const tenant = normalizeTenantId(cloudId);
  const cleanId = sanitizeText(passportId, 120);
  if (!cleanId) {
    throw new Error('Passport ID is required.');
  }
  const passports = await getTenantPassports(tenant);
  const found = passports.find((p) => p.passportId === cleanId);
  if (!found || !canUserAccessPassport(found, tenant, accountId)) {
    throw new Error('Change Review Passport not found or access denied.');
  }
  return { tenant, passport: found };
}

export async function listUserPassports(
  cloudId: string | undefined,
  accountId: string
): Promise<PassportDashboardData> {
  const tenant = normalizeTenantId(cloudId);
  const all = await getTenantPassports(tenant);
  const accessible = all
    .filter((p) => p.mode !== 'demo' && canUserAccessPassport(p, tenant, accountId))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return {
    passports: accessible,
    metrics: computePassportDashboardMetrics(accessible),
  };
}

export async function getUserPassport(
  cloudId: string | undefined,
  accountId: string,
  passportId: string
): Promise<ChangeReviewPassport> {
  const { passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  return passport;
}

export interface CreatePassportInput {
  sourceOrigin: PassportSourceOrigin;
  issueKey: string;
  title?: string;
  changeDescription?: string;
  initialStatus?: 'DRAFT' | 'IN_REVIEW';
  forceRefresh?: boolean;
  sourceChangeWatchId?: string;
  whatIfScenario?: Partial<WhatIfScenarioInput>;
  whatIfSimulationResult?: WhatIfSimulationResult;
}

export async function createLivePassport(
  input: CreatePassportInput,
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const tenant = normalizeTenantId(cloudId);
  if (!isValidIssueKey(input.issueKey)) {
    throw new Error('Provide a valid Jira issue key (e.g., PAY-104).');
  }
  const issueKey = normalizeIssueKey(input.issueKey);
  const settings = await getSettings();

  let analysis = !input.forceRefresh
    ? await getTenantCachedAnalysis(tenant, issueKey)
    : undefined;
  if (!analysis) {
    analysis = await analyzeJiraIssueImpact(issueKey, settings, tenant, 'user');
    await saveTenantCachedAnalysis(tenant, analysis);
  }

  if (analysis.mode === 'demo') {
    throw new Error('Demo analysis cannot be saved as a Live Change Review Passport.');
  }

  let attachedWhatIf: WhatIfSimulationResult | undefined;
  if (input.whatIfSimulationResult) {
    if (input.whatIfSimulationResult.mode === 'demo') {
      throw new Error('Demo What-if simulations cannot be attached to a Live Change Review Passport.');
    }
    attachedWhatIf = input.whatIfSimulationResult;
  } else if (input.whatIfScenario) {
    attachedWhatIf = await runLiveWhatIfSimulation(
      { ...input.whatIfScenario, issueKey },
      settings,
      tenant
    );
  }

  let changeWatchEvents: ChangeWatchRecord[] = [];
  if (input.sourceOrigin === 'change_watch' || input.sourceChangeWatchId) {
    const records = await getTenantChangeRecords(tenant);
    changeWatchEvents = records.filter(
      (r) =>
        r.mode === 'live' &&
        (r.changeId === input.sourceChangeWatchId || r.issueKey === issueKey)
    ).slice(0, 20);
  }

  const actor = await resolveActor(accountId);
  const passport = buildPassportFromAnalysis({
    cloudId: tenant,
    analysis,
    sourceOrigin: input.sourceOrigin,
    sourceChangeWatchId: sanitizeText(input.sourceChangeWatchId, 120) || undefined,
    changeWatchEvents,
    attachedWhatIf,
    title: input.title,
    changeDescription: input.changeDescription,
    initialStatus: input.initialStatus === 'IN_REVIEW' ? 'IN_REVIEW' : 'DRAFT',
    authorAccountId: actor.accountId,
    authorDisplayName: actor.displayName,
    authorVerifiedIdentity: actor.verifiedIdentity,
  });

  await upsertTenantPassport(tenant, passport);

  await appendActivity({
    id: `act-passport-${passport.passportId}`,
    type: 'analysis_run',
    title: `Created Change Review Passport for ${passport.issueKey}`,
    detail: `${passport.title} · Status: ${passport.workflowStatus} · Risk ${passport.analysis.risk.overallScore}/100`,
    issueKey: passport.issueKey,
    timestamp: passport.createdAt,
    actor: accountId,
    mode: 'live',
  });

  return passport;
}

export async function updateLivePassportDraft(
  passportId: string,
  updates: { title?: string; changeDescription?: string },
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const actor = await resolveActor(accountId);
  const updated = applyDraftEdit(passport, updates, actor);
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function transitionLivePassportStatus(
  passportId: string,
  nextStatus: PassportWorkflowStatus,
  comment: string | undefined,
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const actor = await resolveActor(accountId);
  const updated = applyWorkflowTransition(passport, nextStatus, actor, comment);
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function assignLivePassportReviewer(
  passportId: string,
  input: { accountId: string; role?: string },
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const targetAccountId = sanitizeText(input.accountId, 120);
  if (!targetAccountId) {
    throw new Error('Reviewer Atlassian accountId is required.');
  }

  const [actor, reviewerInfo] = await Promise.all([
    resolveActor(accountId),
    fetchJiraUserByAccountId(targetAccountId),
  ]);

  const updated = assignReviewerRecord(
    passport,
    {
      accountId: reviewerInfo.accountId,
      displayName: reviewerInfo.displayName,
      role: input.role,
      verifiedIdentity: reviewerInfo.verifiedIdentity,
      identityNote: reviewerInfo.identityNote,
    },
    actor
  );

  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function recordLivePassportDecision(
  passportId: string,
  input: {
    reviewerAccountId?: string;
    decision: 'approved' | 'changes_requested' | 'commented';
    comment: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  },
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const actor = await resolveActor(accountId);

  const requestedReviewer = sanitizeText(input.reviewerAccountId || accountId, 120);
  if (requestedReviewer !== accountId) {
    throw new Error(
      'Unauthorized: reviewers can only submit decisions for their own authenticated Atlassian account.'
    );
  }

  const updated = recordDecisionOnPassport(
    passport,
    {
      reviewerAccountId: accountId,
      reviewerDisplayName: actor.displayName,
      verifiedIdentity: actor.verifiedIdentity,
      decision: input.decision,
      comment: input.comment,
      evidenceRefs: input.evidenceRefs,
      outstandingConcerns: input.outstandingConcerns,
    },
    accountId
  );

  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function reopenLivePassport(
  passportId: string,
  reason: string,
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const actor = await resolveActor(accountId);
  const updated = reopenPassportRecord(passport, actor, reason);
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function reassessLivePassport(
  passportId: string,
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const [settings, actor] = await Promise.all([getSettings(), resolveActor(accountId)]);
  const freshAnalysis = await analyzeJiraIssueImpact(passport.issueKey, settings, tenant, 'user');
  await saveTenantCachedAnalysis(tenant, freshAnalysis);

  const updated = applyReassessmentToPassport(
    passport,
    freshAnalysis,
    actor,
    'Re-ran RippleMap impact engine and refreshed dependencies, teams, evidence, and risk score.'
  );
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function attachLiveWhatIfToPassport(
  passportId: string,
  input: {
    scenario?: Partial<WhatIfScenarioInput>;
    simulationResult?: WhatIfSimulationResult;
  },
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const actor = await resolveActor(accountId);

  let simulationResult: WhatIfSimulationResult;
  if (input.simulationResult) {
    if (input.simulationResult.mode === 'demo') {
      throw new Error('Demo What-if simulations cannot be attached to a Live Change Review Passport.');
    }
    simulationResult = input.simulationResult;
  } else if (input.scenario) {
    const settings = await getSettings();
    simulationResult = await runLiveWhatIfSimulation(
      { ...input.scenario, issueKey: input.scenario.issueKey || passport.issueKey },
      settings,
      tenant
    );
  } else {
    throw new Error('Provide either a What-if scenario input or a simulation result to attach.');
  }

  const updated = attachWhatIfScenarioToPassport(passport, simulationResult, actor);
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function createLivePassportJiraTask(
  passportId: string,
  taskInput: Partial<CreateTaskInput>,
  cloudId: string | undefined,
  accountId: string
): Promise<{ result: CreateTaskResult; passport: ChangeReviewPassport }> {
  if (taskInput?.confirmed !== true) {
    throw new Error('Explicit user confirmation is required before creating a Jira remediation task.');
  }
  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  if (!isValidProjectKey(taskInput.projectKey)) {
    throw new Error('Target Jira project key is invalid or missing.');
  }

  const summary = sanitizeText(taskInput.summary, 250);
  if (!summary) {
    throw new Error('Task summary is required.');
  }

  const actor = await resolveActor(accountId);
  const result = await createJiraTask({
    projectKey: taskInput.projectKey.trim().toUpperCase(),
    summary,
    description: sanitizeText(taskInput.description, 4000),
    issueType: sanitizeText(taskInput.issueType || 'Task', 60) || 'Task',
    parentIssueKey: passport.issueKey,
    labels: Array.isArray(taskInput.labels)
      ? taskInput.labels.map((l) => sanitizeText(l, 40)).filter(Boolean)
      : ['ripplemap-remediation', 'change-review-passport'],
    recommendationId: sanitizeText(taskInput.recommendationId, 120),
    analysisId: passport.analysis.analysisId,
    confirmed: true,
  });

  if (!result.success) {
    throw new Error(result.message);
  }

  const nextRecommendations = passport.analysis.recommendations.map((rec) => {
    if (taskInput.recommendationId && rec.id === taskInput.recommendationId) {
      return {
        ...rec,
        executedIssueKey: result.issueKey,
        executedIssueUrl: result.issueUrl,
      };
    }
    return rec;
  });

  const withRecUpdate: ChangeReviewPassport = {
    ...passport,
    analysis: {
      ...passport.analysis,
      recommendations: nextRecommendations,
    },
  };

  const updated = appendPassportAuditEvent(withRecUpdate, {
    action: 'task_created',
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment: `Created Jira remediation issue ${result.issueKey}: ${summary}`,
  });

  await upsertTenantPassport(tenant, updated);

  await appendActivity({
    id: `act-pass-task-${result.issueKey}-${Date.now()}`,
    type: 'task_created',
    title: `Created Jira task ${result.issueKey} from Passport`,
    detail: `${summary} (linked to ${passport.issueKey})`,
    issueKey: passport.issueKey,
    createdIssueKey: result.issueKey,
    createdIssueUrl: result.issueUrl,
    timestamp: new Date().toISOString(),
    actor: accountId,
    mode: 'live',
  });

  return { result, passport: updated };
}

export async function listLiveConfluenceSpaces(): Promise<{
  spaces: ConfluenceSpaceOption[];
  readiness: ReturnType<typeof getConfluencePublishReadiness>;
  error?: string;
}> {
  const readiness = getConfluencePublishReadiness();
  const res = await listConfluenceSpaces(25);
  return {
    spaces: res.spaces,
    readiness,
    error: res.error,
  };
}

export async function previewLivePassportConfluence(
  passportId: string,
  cloudId: string | undefined,
  accountId: string
): Promise<ConfluencePublishPreview> {
  const { passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const title = `Change Review Passport — ${passport.issueKey}: ${passport.title}`.slice(0, 200);
  const xhtmlBody = buildPassportConfluenceXhtml(passport);
  const readiness = getConfluencePublishReadiness();
  const plainSummary = `Change Review Passport for ${passport.issueKey} (${passport.workflowStatus}, v${passport.analysisVersion}) · Risk ${passport.analysis.risk.overallScore}/100 (${passport.analysis.risk.riskLevel}) · ${passport.analysis.teams.length} affected team(s).`;

  return {
    title,
    xhtmlBody,
    plainSummary,
    readiness,
  };
}

export async function publishLivePassportToConfluence(
  passportId: string,
  input: {
    spaceId: string;
    spaceKey?: string;
    spaceName?: string;
    title?: string;
    confirmed: boolean;
  },
  cloudId: string | undefined,
  accountId: string
): Promise<ChangeReviewPassport> {
  if (input?.confirmed !== true) {
    throw new Error('Explicit user confirmation is required before publishing to Confluence.');
  }

  const { tenant, passport } = await loadAuthorizedPassport(cloudId, accountId, passportId);
  const cleanSpaceId = sanitizeText(input.spaceId, 40);
  if (!cleanSpaceId) {
    throw new Error('Target Confluence spaceId is required.');
  }

  const [actor, siteBaseUrl] = await Promise.all([
    resolveActor(accountId),
    getSiteBaseUrl('user'),
  ]);

  const pageTitle =
    sanitizeText(
      input.title || `Change Review Passport — ${passport.issueKey}: ${passport.title}`,
      200
    ) || `Change Review Passport — ${passport.issueKey}`;
  const xhtmlBody = buildPassportConfluenceXhtml(passport);
  const pubResult = await publishConfluencePageV2({
    spaceId: cleanSpaceId,
    title: pageTitle,
    xhtmlBody,
    siteBaseUrl,
  });

  const nowIso = new Date().toISOString();
  if (pubResult.success) {
    const withPub: ChangeReviewPassport = {
      ...passport,
      confluencePublication: {
        status: 'published',
        spaceId: pubResult.spaceId || cleanSpaceId,
        spaceKey: sanitizeText(input.spaceKey, 40) || undefined,
        spaceName: sanitizeText(input.spaceName, 120) || undefined,
        pageId: pubResult.pageId,
        pageTitle: pubResult.pageTitle || pageTitle,
        pageUrl: pubResult.pageUrl,
        publishedAt: nowIso,
        publishedByAccountId: actor.accountId,
      },
    };
    const updated = appendPassportAuditEvent(
      withPub,
      {
        action: 'confluence_published',
        actorAccountId: actor.accountId,
        actorDisplayName: actor.displayName,
        comment: `Published Change Review Passport v${passport.analysisVersion} to Confluence space ${input.spaceKey || cleanSpaceId}${pubResult.pageUrl ? ` (${pubResult.pageUrl})` : ''}.`,
      },
      nowIso
    );
    await upsertTenantPassport(tenant, updated);
    return updated;
  }

  const withFailure: ChangeReviewPassport = {
    ...passport,
    confluencePublication: {
      status: pubResult.status === 'scope_missing' ? 'scope_missing' : 'failed',
      spaceId: cleanSpaceId,
      spaceKey: sanitizeText(input.spaceKey, 40) || undefined,
      spaceName: sanitizeText(input.spaceName, 120) || undefined,
      pageTitle,
      errorMessage: pubResult.errorMessage,
      requiredManifestScopes: pubResult.requiredManifestScopes,
      remediationNote: pubResult.remediationNote,
    },
  };
  const updated = appendPassportAuditEvent(
    withFailure,
    {
      action: 'confluence_publish_failed',
      actorAccountId: actor.accountId,
      actorDisplayName: actor.displayName,
      comment: `Confluence publish did not complete (${pubResult.status}): ${pubResult.errorMessage || 'Unknown error'}`,
    },
    nowIso
  );
  await upsertTenantPassport(tenant, updated);
  return updated;
}

export async function syncPassportsWithChangeWatchEvent(
  cloudId: string | undefined,
  record: ChangeWatchRecord
): Promise<{ updatedPassportIds: string[]; reopenedPassportIds: string[] }> {
  if (record.mode === 'demo') {
    return { updatedPassportIds: [], reopenedPassportIds: [] };
  }

  const tenant = normalizeTenantId(cloudId);
  const existing = await getTenantPassports(tenant);
  const matching = existing.filter(
    (p) => p.mode === 'live' && p.cloudId === tenant && p.issueKey === record.issueKey
  );

  if (matching.length === 0) {
    return { updatedPassportIds: [], reopenedPassportIds: [] };
  }

  const updatedPassportIds: string[] = [];
  const reopenedPassportIds: string[] = [];
  const notificationsToCreate: ChangeWatchNotification[] = [];
  const nowIso = new Date().toISOString();

  const updatedMap = new Map<string, ChangeReviewPassport>();

  for (const passport of matching) {
    const res = flagPassportReassessmentForChangeWatch(passport, record, nowIso);
    updatedMap.set(passport.passportId, res.passport);

    if (res.material) {
      updatedPassportIds.push(passport.passportId);
      if (res.reopenedFromApproved) {
        reopenedPassportIds.push(passport.passportId);
      }

      const recipients = Array.from(
        new Set(
          [
            passport.authorAccountId,
            passport.changeOwnerAccountId,
            ...passport.reviewers.map((r) => r.accountId),
          ].filter((id): id is string => Boolean(id))
        )
      );

      for (const recipient of recipients) {
        let recipientHash = 2166136261;
        for (let i = 0; i < recipient.length; i += 1) {
          recipientHash ^= recipient.charCodeAt(i);
          recipientHash = Math.imul(recipientHash, 16777619);
        }
        const shortHash = (recipientHash >>> 0).toString(36);
        notificationsToCreate.push({
          notificationId: `cwn-pass-${passport.passportId}-${record.changeId}-${shortHash}`,
          changeId: record.changeId,
          cloudId: tenant,
          recipientAccountId: recipient,
          issueKey: record.issueKey,
          projectKey: record.projectKey,
          title: res.reopenedFromApproved
            ? `Passport reopened for reassessment: ${passport.issueKey}`
            : `Passport reassessment flagged: ${passport.issueKey}`,
          whyItMatters:
            res.passport.reassessmentReason ||
            'Change Watch detected a material dependency or risk shift affecting this Change Review Passport.',
          detectedChangeSummary:
            record.changedFields.map((f) => f.field).join(', ') || record.eventType,
          supportingEvidence: record.evidenceSummaries,
          riskDelta: record.comparison?.riskDelta,
          newRiskScore: record.comparison?.newRiskScore,
          newRiskLevel: record.comparison?.newRiskLevel,
          isFirstAssessment: record.comparison?.isFirstAssessment,
          issueUrl: record.issueUrl,
          status: 'unread',
          createdAt: nowIso,
          mode: 'live',
        });
      }
    }
  }

  const nextPassports = existing.map((p) => updatedMap.get(p.passportId) || p);
  await saveTenantPassports(tenant, nextPassports);

  if (notificationsToCreate.length > 0) {
    try {
      await upsertTenantNotifications(tenant, notificationsToCreate);
    } catch {
      // Best-effort notification creation
    }
  }

  return { updatedPassportIds, reopenedPassportIds };
}

export function formatPassportError(err: unknown): string {
  return safeErrorMessage(err, 'Change Review Passport operation failed.');
}
