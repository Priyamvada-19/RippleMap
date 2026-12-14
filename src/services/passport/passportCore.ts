import type {
  ChangeReviewPassport,
  ChangeWatchRecord,
  ImpactAnalysis,
  PassportAttachedWhatIf,
  PassportAuditAction,
  PassportAuditEntry,
  PassportDashboardMetrics,
  PassportReviewDecision,
  PassportReviewer,
  PassportSnapshot,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  WhatIfSimulationResult,
} from '../../models/index';

export const ALLOWED_WORKFLOW_TRANSITIONS: Record<PassportWorkflowStatus, PassportWorkflowStatus[]> = {
  DRAFT: ['IN_REVIEW'],
  IN_REVIEW: ['CHANGES_REQUESTED', 'APPROVED'],
  CHANGES_REQUESTED: ['IN_REVIEW'],
  APPROVED: ['VERIFIED', 'IN_REVIEW'],
  VERIFIED: ['IN_REVIEW'],
};

export const PASSPORT_DECISION_NOTICE =
  'Recorded within RippleMap Change Review Passport. Represents an engineering review decision in RippleMap and does not bypass external Jira workflow approvals or corporate compliance controls.';

export const PASSPORT_WHATIF_NOTICE =
  'HYPOTHETICAL SIMULATION — Attached What-if simulation results represent projected assumptions and are kept strictly separate from verified Live Mode organizational evidence.';

export function sanitizePassportText(input: unknown, maxLen = 600): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function isValidWorkflowTransition(
  current: PassportWorkflowStatus,
  next: PassportWorkflowStatus
): boolean {
  if (current === next) return false;
  return ALLOWED_WORKFLOW_TRANSITIONS[current]?.includes(next) ?? false;
}

export function canUserAccessPassport(
  passport: ChangeReviewPassport,
  tenant: string,
  accountId: string
): boolean {
  if (!accountId || !tenant) return false;
  if (passport.cloudId !== tenant) return false;
  if (passport.authorAccountId === accountId) return true;
  if (passport.changeOwnerAccountId && passport.changeOwnerAccountId === accountId) return true;
  return passport.reviewers.some((r) => r.accountId === accountId);
}

function makeAuditEntry(params: {
  passportId: string;
  action: PassportAuditAction;
  previousState?: PassportWorkflowStatus;
  newState: PassportWorkflowStatus;
  actorAccountId: string;
  actorDisplayName?: string;
  comment: string;
  analysisVersion: number;
  timestamp?: string;
}): PassportAuditEntry {
  const ts = params.timestamp || new Date().toISOString();
  return {
    eventId: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    passportId: params.passportId,
    action: params.action,
    previousState: params.previousState,
    newState: params.newState,
    actorAccountId: params.actorAccountId,
    actorDisplayName: params.actorDisplayName,
    timestamp: ts,
    comment: sanitizePassportText(params.comment, 600),
    analysisVersion: params.analysisVersion,
  };
}

export function buildPassportFromAnalysis(params: {
  passportId?: string;
  cloudId: string;
  analysis: ImpactAnalysis;
  sourceOrigin: PassportSourceOrigin;
  sourceChangeWatchId?: string;
  changeWatchEvents?: ChangeWatchRecord[];
  attachedWhatIf?: WhatIfSimulationResult;
  title?: string;
  changeDescription?: string;
  initialStatus?: 'DRAFT' | 'IN_REVIEW';
  authorAccountId: string;
  authorDisplayName?: string;
  authorVerifiedIdentity: boolean;
  changeOwnerAccountId?: string;
  changeOwnerName?: string;
  nowIso?: string;
}): ChangeReviewPassport {
  const nowIso = params.nowIso || new Date().toISOString();
  const passportId =
    params.passportId ||
    `crp-${params.analysis.rootIssue.key.toLowerCase()}-${Date.now().toString(36)}`;
  const initialStatus: PassportWorkflowStatus =
    params.initialStatus === 'IN_REVIEW' ? 'IN_REVIEW' : 'DRAFT';

  const defaultTitle = `${params.analysis.rootIssue.key} — ${params.analysis.rootIssue.summary}`;
  const title = sanitizePassportText(params.title || defaultTitle, 180) || defaultTitle;
  const fallbackDescription =
    params.analysis.rootIssue.description ||
    `Change review for ${params.analysis.rootIssue.key} (${params.analysis.rootIssue.issueType}) in ${params.analysis.rootIssue.projectName}.`;
  const changeDescription =
    sanitizePassportText(params.changeDescription || fallbackDescription, 2000) ||
    fallbackDescription;

  const snapshot: PassportSnapshot = {
    version: 1,
    capturedAt: nowIso,
    capturedByAccountId: params.authorAccountId,
    reason: `Initial passport created from ${params.sourceOrigin.replace(/_/g, ' ')}`,
    analysis: params.analysis,
    workflowStatusAtCapture: initialStatus,
  };

  const attachedWhatIf: PassportAttachedWhatIf | undefined = params.attachedWhatIf
    ? {
        scenarioId: params.attachedWhatIf.simulationId,
        scenarioName: params.attachedWhatIf.scenario.name,
        attachedAt: nowIso,
        attachedByAccountId: params.authorAccountId,
        isHypothetical: true,
        notice: PASSPORT_WHATIF_NOTICE,
        simulationResult: params.attachedWhatIf,
      }
    : undefined;

  const auditHistory: PassportAuditEntry[] = [
    makeAuditEntry({
      passportId,
      action: 'created',
      newState: initialStatus,
      actorAccountId: params.authorAccountId,
      actorDisplayName: params.authorDisplayName,
      comment: `Created Change Review Passport from ${params.sourceOrigin.replace(/_/g, ' ')}.`,
      analysisVersion: 1,
      timestamp: nowIso,
    }),
  ];

  if (attachedWhatIf) {
    auditHistory.unshift(
      makeAuditEntry({
        passportId,
        action: 'what_if_attached',
        previousState: initialStatus,
        newState: initialStatus,
        actorAccountId: params.authorAccountId,
        actorDisplayName: params.authorDisplayName,
        comment: `Attached hypothetical What-if simulation "${attachedWhatIf.scenarioName}".`,
        analysisVersion: 1,
        timestamp: nowIso,
      })
    );
  }

  return {
    passportId,
    cloudId: params.cloudId,
    title,
    sourceOrigin: params.sourceOrigin,
    sourceChangeWatchId: params.sourceChangeWatchId,
    issueId: params.analysis.rootIssue.id,
    issueKey: params.analysis.rootIssue.key,
    issueUrl: params.analysis.rootIssue.url,
    projectKey: params.analysis.rootIssue.projectKey,
    projectName: params.analysis.rootIssue.projectName,
    changeOwnerAccountId: params.changeOwnerAccountId || params.analysis.rootIssue.assigneeAccountId,
    changeOwnerName: params.changeOwnerName || params.analysis.rootIssue.assigneeName,
    changeDescription,
    authorAccountId: params.authorAccountId,
    authorDisplayName: params.authorDisplayName,
    authorVerifiedIdentity: params.authorVerifiedIdentity,
    createdAt: nowIso,
    updatedAt: nowIso,
    workflowStatus: initialStatus,
    requiresReassessment: false,
    analysisVersion: 1,
    analysis: params.analysis,
    snapshots: [snapshot],
    changeWatchEvents: params.changeWatchEvents ? [...params.changeWatchEvents] : [],
    attachedWhatIf,
    reviewers: [],
    decisions: [],
    auditHistory,
    confluencePublication: {
      status: 'not_published',
    },
    mode: params.analysis.mode,
  };
}

export function applyDraftEdit(
  passport: ChangeReviewPassport,
  updates: { title?: string; changeDescription?: string },
  actor: { accountId: string; displayName?: string },
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  if (passport.workflowStatus !== 'DRAFT' && passport.workflowStatus !== 'CHANGES_REQUESTED') {
    throw new Error(
      `Passport summary fields can only be edited in DRAFT or CHANGES_REQUESTED status (current: ${passport.workflowStatus}).`
    );
  }

  const nextTitle =
    updates.title !== undefined ? sanitizePassportText(updates.title, 180) : passport.title;
  const nextDesc =
    updates.changeDescription !== undefined
      ? sanitizePassportText(updates.changeDescription, 2000)
      : passport.changeDescription;

  if (!nextTitle) {
    throw new Error('Passport title cannot be empty.');
  }
  if (!nextDesc) {
    throw new Error('Change description cannot be empty.');
  }

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'draft_updated',
    previousState: passport.workflowStatus,
    newState: passport.workflowStatus,
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment: 'Updated passport title or change scope description.',
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    title: nextTitle,
    changeDescription: nextDesc,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function applyWorkflowTransition(
  passport: ChangeReviewPassport,
  nextStatus: PassportWorkflowStatus,
  actor: { accountId: string; displayName?: string },
  comment?: string,
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  if (!isValidWorkflowTransition(passport.workflowStatus, nextStatus)) {
    throw new Error(
      `Invalid workflow transition from ${passport.workflowStatus} to ${nextStatus}.`
    );
  }

  if (nextStatus === 'APPROVED' && passport.requiresReassessment) {
    throw new Error(
      'Cannot approve this passport while Change Watch reassessment is pending. Re-run impact reassessment first.'
    );
  }

  if (nextStatus === 'VERIFIED' && passport.requiresReassessment) {
    throw new Error(
      'Cannot verify this passport while Change Watch reassessment is pending.'
    );
  }

  const isReopen =
    (passport.workflowStatus === 'APPROVED' ||
      passport.workflowStatus === 'VERIFIED' ||
      passport.workflowStatus === 'CHANGES_REQUESTED') &&
    nextStatus === 'IN_REVIEW';

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: isReopen ? 'reopened' : 'status_changed',
    previousState: passport.workflowStatus,
    newState: nextStatus,
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment:
      sanitizePassportText(comment, 500) ||
      `Transitioned workflow status from ${passport.workflowStatus} to ${nextStatus}.`,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    workflowStatus: nextStatus,
    lastApprovedVersion:
      nextStatus === 'APPROVED' ? passport.analysisVersion : passport.lastApprovedVersion,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function assignReviewerRecord(
  passport: ChangeReviewPassport,
  reviewer: Omit<PassportReviewer, 'assignedAt' | 'assignedByAccountId'>,
  actor: { accountId: string; displayName?: string },
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  const cleanAccountId = sanitizePassportText(reviewer.accountId, 120);
  if (!cleanAccountId) {
    throw new Error('Reviewer Atlassian accountId is required.');
  }

  const entry: PassportReviewer = {
    accountId: cleanAccountId,
    displayName: sanitizePassportText(reviewer.displayName || cleanAccountId, 120) || cleanAccountId,
    role: sanitizePassportText(reviewer.role, 80) || undefined,
    verifiedIdentity: Boolean(reviewer.verifiedIdentity),
    identityNote: sanitizePassportText(reviewer.identityNote, 240) || undefined,
    assignedAt: nowIso,
    assignedByAccountId: actor.accountId,
  };

  const existing = passport.reviewers.filter((r) => r.accountId !== cleanAccountId);
  const nextReviewers = [entry, ...existing];

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'reviewer_assigned',
    previousState: passport.workflowStatus,
    newState: passport.workflowStatus,
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment: `Assigned reviewer ${entry.displayName}${entry.role ? ` (${entry.role})` : ''}${entry.verifiedIdentity ? '' : ' [identity unverified]'}.`,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    reviewers: nextReviewers,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function recordDecisionOnPassport(
  passport: ChangeReviewPassport,
  input: {
    reviewerAccountId: string;
    reviewerDisplayName: string;
    verifiedIdentity: boolean;
    decision: 'approved' | 'changes_requested' | 'commented';
    comment: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  },
  authenticatedAccountId: string,
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  if (!authenticatedAccountId || input.reviewerAccountId !== authenticatedAccountId) {
    throw new Error(
      'Reviewer identity mismatch: decisions can only be recorded for the authenticated user.'
    );
  }

  const comment = sanitizePassportText(input.comment, 1200);
  if (!comment) {
    throw new Error('A rationale comment is required when recording a review decision.');
  }

  if (input.decision !== 'commented' && passport.workflowStatus !== 'IN_REVIEW') {
    throw new Error(
      `Formal approval or change-request decisions require IN_REVIEW status (current: ${passport.workflowStatus}).`
    );
  }

  if (input.decision === 'approved' && passport.requiresReassessment) {
    throw new Error(
      'Cannot approve this passport because Change Watch detected material updates requiring reassessment.'
    );
  }

  const evidenceRefs = Array.isArray(input.evidenceRefs)
    ? input.evidenceRefs.map((e) => sanitizePassportText(e, 160)).filter(Boolean).slice(0, 12)
    : [];
  const outstandingConcerns = Array.isArray(input.outstandingConcerns)
    ? input.outstandingConcerns
        .map((c) => sanitizePassportText(c, 240))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const decisionRecord: PassportReviewDecision = {
    decisionId: `dec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    reviewerAccountId: authenticatedAccountId,
    reviewerDisplayName:
      sanitizePassportText(input.reviewerDisplayName || authenticatedAccountId, 120) ||
      authenticatedAccountId,
    verifiedIdentity: Boolean(input.verifiedIdentity),
    decision: input.decision,
    comment,
    evidenceRefs,
    outstandingConcerns,
    analysisVersion: passport.analysisVersion,
    decidedAt: nowIso,
    decisionNotice: PASSPORT_DECISION_NOTICE,
  };

  let nextStatus: PassportWorkflowStatus = passport.workflowStatus;
  if (input.decision === 'approved') {
    nextStatus = 'APPROVED';
  } else if (input.decision === 'changes_requested') {
    nextStatus = 'CHANGES_REQUESTED';
  }

  // Ensure reviewer is listed in passport.reviewers
  const alreadyAssigned = passport.reviewers.some((r) => r.accountId === authenticatedAccountId);
  const reviewers = alreadyAssigned
    ? passport.reviewers
    : [
        {
          accountId: authenticatedAccountId,
          displayName: decisionRecord.reviewerDisplayName,
          verifiedIdentity: decisionRecord.verifiedIdentity,
          assignedAt: nowIso,
          assignedByAccountId: authenticatedAccountId,
        },
        ...passport.reviewers,
      ];

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'decision_recorded',
    previousState: passport.workflowStatus,
    newState: nextStatus,
    actorAccountId: authenticatedAccountId,
    actorDisplayName: decisionRecord.reviewerDisplayName,
    comment: `Recorded ${input.decision.replace('_', ' ')} decision on analysis v${passport.analysisVersion}: ${comment}`,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    workflowStatus: nextStatus,
    lastApprovedVersion:
      nextStatus === 'APPROVED' ? passport.analysisVersion : passport.lastApprovedVersion,
    reviewers,
    decisions: [decisionRecord, ...passport.decisions],
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function reopenPassportRecord(
  passport: ChangeReviewPassport,
  actor: { accountId: string; displayName?: string },
  reason: string,
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  const cleanReason = sanitizePassportText(reason, 600);
  if (!cleanReason) {
    throw new Error('A reason is required when reopening a Change Review Passport.');
  }
  return applyWorkflowTransition(passport, 'IN_REVIEW', actor, `Reopened review: ${cleanReason}`, nowIso);
}

export function applyReassessmentToPassport(
  passport: ChangeReviewPassport,
  freshAnalysis: ImpactAnalysis,
  actor: { accountId: string; displayName?: string },
  reason = 'Manual reassessment refreshed evidence and risk scoring',
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  const nextVersion = passport.analysisVersion + 1;
  const newSnapshot: PassportSnapshot = {
    version: nextVersion,
    capturedAt: nowIso,
    capturedByAccountId: actor.accountId,
    reason: sanitizePassportText(reason, 300),
    analysis: freshAnalysis,
    workflowStatusAtCapture: passport.workflowStatus,
  };

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'reassessed',
    previousState: passport.workflowStatus,
    newState: passport.workflowStatus,
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment: `Reassessed passport to v${nextVersion} (Risk ${freshAnalysis.risk.overallScore}/100, ${freshAnalysis.risk.riskLevel}).`,
    analysisVersion: nextVersion,
    timestamp: nowIso,
  });

  // Preserve previous snapshots & reviewer decisions untouched for auditability
  return {
    ...passport,
    analysisVersion: nextVersion,
    analysis: freshAnalysis,
    snapshots: [newSnapshot, ...passport.snapshots],
    requiresReassessment: false,
    reassessmentReason: undefined,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function isMaterialChangeWatchRecord(record: ChangeWatchRecord): boolean {
  if ((record.comparison?.riskDelta ?? 0) !== 0) return true;
  if ((record.comparison?.newlyDetectedDependencies.length ?? 0) > 0) return true;
  if ((record.comparison?.removedDependencies.length ?? 0) > 0) return true;
  if ((record.comparison?.newlyAffectedTeams.length ?? 0) > 0) return true;
  if (
    record.impactStatus === 'risk_increased' ||
    record.impactStatus === 'risk_decreased' ||
    record.impactStatus === 'new_dependency'
  ) {
    return true;
  }
  return record.changedFields.some((f) => f.significance === 'high');
}

export function flagPassportReassessmentForChangeWatch(
  passport: ChangeReviewPassport,
  record: ChangeWatchRecord,
  nowIso = new Date().toISOString()
): { passport: ChangeReviewPassport; material: boolean; reopenedFromApproved: boolean } {
  const dedupedEvents = [
    record,
    ...passport.changeWatchEvents.filter((e) => e.changeId !== record.changeId && e.eventId !== record.eventId),
  ].slice(0, 40);

  const material = isMaterialChangeWatchRecord(record);
  if (!material) {
    return {
      passport: {
        ...passport,
        changeWatchEvents: dedupedEvents,
        updatedAt: nowIso,
      },
      material: false,
      reopenedFromApproved: false,
    };
  }

  const prevStatus = passport.workflowStatus;
  const wasApprovedOrVerified = prevStatus === 'APPROVED' || prevStatus === 'VERIFIED';
  const nextStatus: PassportWorkflowStatus = wasApprovedOrVerified ? 'IN_REVIEW' : prevStatus;

  const reasonParts: string[] = [];
  if (record.comparison?.riskDelta) {
    reasonParts.push(
      `Risk score shifted ${record.comparison.riskDelta > 0 ? '+' : ''}${record.comparison.riskDelta} pts to ${record.comparison.newRiskScore}/100`
    );
  }
  if ((record.comparison?.newlyDetectedDependencies.length ?? 0) > 0) {
    reasonParts.push(
      `New dependencies detected: ${record.comparison!.newlyDetectedDependencies.join(', ')}`
    );
  }
  if ((record.comparison?.newlyAffectedTeams.length ?? 0) > 0) {
    reasonParts.push(
      `New teams affected: ${record.comparison!.newlyAffectedTeams.join(', ')}`
    );
  }
  if (reasonParts.length === 0) {
    reasonParts.push(
      `Change Watch detected high-significance ${record.primaryCategory} update on ${record.issueKey}`
    );
  }

  const reassessmentReason = reasonParts.join('; ');

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'reassessment_flagged',
    previousState: prevStatus,
    newState: nextStatus,
    actorAccountId: record.actorAccountId || 'change-watch-system',
    actorDisplayName: 'Change Watch Automation',
    comment: wasApprovedOrVerified
      ? `Reopened from ${prevStatus} to IN_REVIEW after Change Watch update: ${reassessmentReason}. Prior approval (v${passport.analysisVersion}) retained in history.`
      : `Flagged for reassessment after Change Watch update: ${reassessmentReason}.`,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    passport: {
      ...passport,
      workflowStatus: nextStatus,
      lastApprovedVersion: wasApprovedOrVerified
        ? passport.analysisVersion
        : passport.lastApprovedVersion,
      requiresReassessment: true,
      reassessmentReason,
      changeWatchEvents: dedupedEvents,
      updatedAt: nowIso,
      auditHistory: [audit, ...passport.auditHistory],
    },
    material: true,
    reopenedFromApproved: wasApprovedOrVerified,
  };
}

export function attachWhatIfScenarioToPassport(
  passport: ChangeReviewPassport,
  simulationResult: WhatIfSimulationResult,
  actor: { accountId: string; displayName?: string },
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  const attached: PassportAttachedWhatIf = {
    scenarioId: simulationResult.simulationId,
    scenarioName: simulationResult.scenario.name,
    attachedAt: nowIso,
    attachedByAccountId: actor.accountId,
    isHypothetical: true,
    notice: PASSPORT_WHATIF_NOTICE,
    simulationResult,
  };

  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: 'what_if_attached',
    previousState: passport.workflowStatus,
    newState: passport.workflowStatus,
    actorAccountId: actor.accountId,
    actorDisplayName: actor.displayName,
    comment: `Attached hypothetical What-if simulation "${simulationResult.scenario.name}" (projected risk ${simulationResult.comparison.simulatedScore}/100).`,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    attachedWhatIf: attached,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function appendPassportAuditEvent(
  passport: ChangeReviewPassport,
  params: {
    action: PassportAuditAction;
    actorAccountId: string;
    actorDisplayName?: string;
    comment: string;
  },
  nowIso = new Date().toISOString()
): ChangeReviewPassport {
  const audit = makeAuditEntry({
    passportId: passport.passportId,
    action: params.action,
    previousState: passport.workflowStatus,
    newState: passport.workflowStatus,
    actorAccountId: params.actorAccountId,
    actorDisplayName: params.actorDisplayName,
    comment: params.comment,
    analysisVersion: passport.analysisVersion,
    timestamp: nowIso,
  });

  return {
    ...passport,
    updatedAt: nowIso,
    auditHistory: [audit, ...passport.auditHistory],
  };
}

export function computePassportDashboardMetrics(
  passports: ChangeReviewPassport[]
): PassportDashboardMetrics {
  return {
    totalPassports: passports.length,
    draftReviews: passports.filter((p) => p.workflowStatus === 'DRAFT').length,
    inReviewCount: passports.filter((p) => p.workflowStatus === 'IN_REVIEW').length,
    approvedReviews: passports.filter((p) => p.workflowStatus === 'APPROVED').length,
    verifiedReviews: passports.filter((p) => p.workflowStatus === 'VERIFIED').length,
    changesRequestedCount: passports.filter((p) => p.workflowStatus === 'CHANGES_REQUESTED').length,
    requiringReassessment: passports.filter((p) => p.requiresReassessment).length,
  };
}

function escapeXml(value: unknown): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPassportConfluenceXhtml(passport: ChangeReviewPassport): string {
  const { analysis } = passport;
  const demoBanner =
    passport.mode === 'demo'
      ? `<ac:structured-macro ac:name="warning"><ac:rich-text-body><p><strong>DEMO DATA — NOT A LIVE REVIEW.</strong> Generated from RippleMap Demo Mode sample data.</p></ac:rich-text-body></ac:structured-macro>`
      : '';

  const reassessmentBanner = passport.requiresReassessment
    ? `<ac:structured-macro ac:name="warning"><ac:rich-text-body><p><strong>Reassessment Required:</strong> ${escapeXml(passport.reassessmentReason || 'Change Watch detected material updates.')}</p></ac:rich-text-body></ac:structured-macro>`
    : '';

  const depRows = analysis.nodes
    .filter((n) => n.id !== `issue:${passport.issueKey}`)
    .slice(0, 25)
    .map(
      (n) =>
        `<tr><td>${escapeXml(n.key || n.label)}</td><td>${escapeXml(n.entityType)}</td><td>${escapeXml(n.tier)}</td><td>${escapeXml(n.verified ? 'Verified' : 'Inferred')}</td><td>${escapeXml(n.ownerName || 'Unassigned')}</td><td>${escapeXml(n.riskScore ?? 'N/A')}</td></tr>`
    )
    .join('');

  const teamRows = analysis.teams
    .map(
      (t) =>
        `<tr><td>${escapeXml(t.name)}</td><td>${escapeXml(t.leadName || 'Lead not specified')}</td><td>${escapeXml(t.verified ? 'Verified' : 'Inferred')}</td><td>${escapeXml(t.reason)}</td></tr>`
    )
    .join('');

  const riskRows = analysis.risk.factors
    .map(
      (f) =>
        `<tr><td>${escapeXml(f.name)}</td><td>${escapeXml(f.rawScore)}/100</td><td>${escapeXml(Math.round(f.weight))}%</td><td>${escapeXml(f.weightedContribution)}</td><td>${escapeXml(f.explanation)}</td></tr>`
    )
    .join('');

  const evidenceRows = analysis.evidence
    .map(
      (e) =>
        `<tr><td>${escapeXml(e.sourceSystem)}</td><td>${escapeXml(e.title)}</td><td>${escapeXml(e.verified ? 'Verified' : 'Inferred')}</td><td>${escapeXml(e.summary)}</td></tr>`
    )
    .join('');

  const cwRows = passport.changeWatchEvents
    .map(
      (cw) =>
        `<tr><td>${escapeXml(cw.detectedAt)}</td><td>${escapeXml(cw.impactStatus)}</td><td>${escapeXml(cw.changedFields.map((f) => f.field).join(', ') || cw.eventType)}</td><td>${escapeXml(cw.comparison?.riskDelta !== undefined ? `${cw.comparison.riskDelta >= 0 ? '+' : ''}${cw.comparison.riskDelta}` : 'N/A')}</td></tr>`
    )
    .join('');

  const decisionRows = passport.decisions
    .map(
      (d) =>
        `<tr><td>${escapeXml(d.reviewerDisplayName)}${d.verifiedIdentity ? '' : ' (Unverified identity)'}</td><td>${escapeXml(d.decision)}</td><td>v${escapeXml(d.analysisVersion)}</td><td>${escapeXml(d.decidedAt)}</td><td>${escapeXml(d.comment)}</td></tr>`
    )
    .join('');

  const recRows = analysis.recommendations
    .map(
      (r) =>
        `<tr><td>${escapeXml(r.priority.toUpperCase())}</td><td>${escapeXml(r.title)}</td><td>${escapeXml(r.suggestedTask?.projectKey || r.relatedKey || 'N/A')}</td><td>${escapeXml(r.reason)}</td></tr>`
    )
    .join('');

  const whatIfSection = passport.attachedWhatIf
    ? `<h2>Optional Hypothetical What-if Scenario</h2>
       <ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>HYPOTHETICAL SIMULATION ONLY:</strong> ${escapeXml(passport.attachedWhatIf.notice)}</p></ac:rich-text-body></ac:structured-macro>
       <p><strong>Scenario:</strong> ${escapeXml(passport.attachedWhatIf.scenarioName)} | <strong>Baseline Score:</strong> ${escapeXml(passport.attachedWhatIf.simulationResult.comparison.baselineScore)}/100 | <strong>Projected Score:</strong> ${escapeXml(passport.attachedWhatIf.simulationResult.comparison.simulatedScore)}/100</p>`
    : '';

  return [
    demoBanner,
    reassessmentBanner,
    `<h1>Change Review Passport: ${escapeXml(passport.title)}</h1>`,
    `<p><strong>Passport ID:</strong> ${escapeXml(passport.passportId)} | <strong>Status:</strong> ${escapeXml(passport.workflowStatus)} | <strong>Analysis Version:</strong> v${escapeXml(passport.analysisVersion)} | <strong>Last Updated:</strong> ${escapeXml(passport.updatedAt)}</p>`,
    `<h2>A. Change Summary</h2>`,
    `<table><tbody>`,
    `<tr><th>Jira Issue</th><td>${escapeXml(passport.issueKey)}</td><th>Project</th><td>${escapeXml(passport.projectName)} (${escapeXml(passport.projectKey)})</td></tr>`,
    `<tr><th>Change Owner</th><td>${escapeXml(passport.changeOwnerName || 'Unassigned')}</td><th>Author</th><td>${escapeXml(passport.authorDisplayName || passport.authorAccountId)}</td></tr>`,
    `<tr><th>Overall Risk</th><td>${escapeXml(analysis.risk.overallScore)}/100 (${escapeXml(analysis.risk.riskLevel)})</td><th>Evidence Confidence</th><td>${escapeXml(analysis.risk.confidenceScore)}% (${escapeXml(analysis.risk.confidenceLevel)})</td></tr>`,
    `</tbody></table>`,
    `<p>${escapeXml(passport.changeDescription)}</p>`,
    `<h2>B. Impact &amp; Dependency Scope</h2>`,
    depRows
      ? `<table><thead><tr><th>Entity</th><th>Type</th><th>Relationship</th><th>Verification</th><th>Owner</th><th>Risk</th></tr></thead><tbody>${depRows}</tbody></table>`
      : `<p>No connected downstream entities detected in current evidence.</p>`,
    `<h3>Affected Teams</h3>`,
    teamRows
      ? `<table><thead><tr><th>Team</th><th>Role</th><th>Verification</th><th>Rationale</th></tr></thead><tbody>${teamRows}</tbody></table>`
      : `<p>No affected teams identified.</p>`,
    `<h2>C. Risk Breakdown</h2>`,
    `<table><thead><tr><th>Factor</th><th>Raw Score</th><th>Weight</th><th>Weighted</th><th>Explanation</th></tr></thead><tbody>${riskRows}</tbody></table>`,
    `<h2>D. Evidence Trail</h2>`,
    evidenceRows
      ? `<table><thead><tr><th>Source</th><th>Title</th><th>Status</th><th>Detail</th></tr></thead><tbody>${evidenceRows}</tbody></table>`
      : `<p>No supporting evidence items recorded.</p>`,
    `<h2>E. Change Watch History</h2>`,
    cwRows
      ? `<table><thead><tr><th>Detected</th><th>Status</th><th>Changes</th><th>Risk Delta</th></tr></thead><tbody>${cwRows}</tbody></table>`
      : `<p>No Change Watch events recorded for this passport.</p>`,
    whatIfSection,
    `<h2>F. Reviewer Decisions &amp; Sign-off</h2>`,
    decisionRows
      ? `<table><thead><tr><th>Reviewer</th><th>Decision</th><th>Version</th><th>Decided At</th><th>Rationale</th></tr></thead><tbody>${decisionRows}</tbody></table>`
      : `<p>No formal reviewer decisions recorded yet.</p>`,
    `<h2>G. Remediation &amp; Follow-up Actions</h2>`,
    recRows
      ? `<table><thead><tr><th>Priority</th><th>Action</th><th>Target Project</th><th>Rationale</th></tr></thead><tbody>${recRows}</tbody></table>`
      : `<p>No remediation recommendations recorded.</p>`,
  ].join('\n');
}

export function buildPassportJsonExport(passport: ChangeReviewPassport): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schema: 'ripplemap.change-review-passport.v1',
      mode: passport.mode,
      passport,
    },
    null,
    2
  );
}
