import {
  applyDraftEdit,
  applyReassessmentToPassport,
  applyWorkflowTransition,
  assignReviewerRecord,
  attachWhatIfScenarioToPassport,
  buildPassportConfluenceXhtml,
  buildPassportFromAnalysis,
  buildPassportJsonExport,
  computePassportDashboardMetrics,
  flagPassportReassessmentForChangeWatch,
  recordDecisionOnPassport,
  reopenPassportRecord,
} from '../../../../src/services/passport/passportCore';
import type {
  ChangeReviewPassport,
  ChangeWatchRecord,
  ConfluencePublishPreview,
  ConfluenceSpaceOption,
  ImpactAnalysis,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  WhatIfSimulationResult,
} from '../types';

export const DEMO_ACTOR = {
  accountId: 'demo-maya-lin',
  displayName: 'Maya Lin (Sample)',
  verifiedIdentity: true,
};

export const DEMO_CLOUD_ID = 'demo-site';

export const DEMO_CONFLUENCE_SPACES: ConfluenceSpaceOption[] = [
  { id: 'demo-space-eng', key: 'ENG', name: 'Engineering Architecture (Sample)', type: 'global' },
  { id: 'demo-space-pay', key: 'PAY', name: 'Payments Core Runbooks (Sample)', type: 'global' },
];

export function buildDemoPassportDashboard(
  passports: ChangeReviewPassport[]
): PassportDashboardData {
  const sorted = [...passports].sort(
    (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
  );
  return {
    passports: sorted,
    metrics: computePassportDashboardMetrics(sorted),
  };
}

export function createDemoPassport(params: {
  analysis: ImpactAnalysis;
  sourceOrigin: PassportSourceOrigin;
  sourceChangeWatchId?: string;
  changeWatchEvents?: ChangeWatchRecord[];
  attachedWhatIf?: WhatIfSimulationResult;
  title?: string;
  changeDescription?: string;
  initialStatus?: 'DRAFT' | 'IN_REVIEW';
}): ChangeReviewPassport {
  return buildPassportFromAnalysis({
    cloudId: DEMO_CLOUD_ID,
    analysis: { ...params.analysis, mode: 'demo' },
    sourceOrigin: params.sourceOrigin,
    sourceChangeWatchId: params.sourceChangeWatchId,
    changeWatchEvents: params.changeWatchEvents,
    attachedWhatIf: params.attachedWhatIf,
    title: params.title,
    changeDescription: params.changeDescription,
    initialStatus: params.initialStatus || 'DRAFT',
    authorAccountId: DEMO_ACTOR.accountId,
    authorDisplayName: DEMO_ACTOR.displayName,
    authorVerifiedIdentity: true,
  });
}

export function updateDemoPassportDraft(
  passport: ChangeReviewPassport,
  updates: { title?: string; changeDescription?: string }
): ChangeReviewPassport {
  return applyDraftEdit(passport, updates, DEMO_ACTOR);
}

export function transitionDemoPassportStatus(
  passport: ChangeReviewPassport,
  nextStatus: PassportWorkflowStatus,
  comment?: string
): ChangeReviewPassport {
  return applyWorkflowTransition(passport, nextStatus, DEMO_ACTOR, comment);
}

export function assignDemoPassportReviewer(
  passport: ChangeReviewPassport,
  input: { accountId: string; displayName?: string; role?: string }
): ChangeReviewPassport {
  return assignReviewerRecord(
    passport,
    {
      accountId: input.accountId,
      displayName: input.displayName || input.accountId,
      role: input.role,
      verifiedIdentity: false,
      identityNote: 'DEMO DATA — Sample reviewer entry (not verified via Jira user API).',
    },
    DEMO_ACTOR
  );
}

export function recordDemoPassportDecision(
  passport: ChangeReviewPassport,
  input: {
    decision: 'approved' | 'changes_requested' | 'commented';
    comment: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  }
): ChangeReviewPassport {
  return recordDecisionOnPassport(
    passport,
    {
      reviewerAccountId: DEMO_ACTOR.accountId,
      reviewerDisplayName: DEMO_ACTOR.displayName,
      verifiedIdentity: true,
      decision: input.decision,
      comment: input.comment,
      evidenceRefs: input.evidenceRefs,
      outstandingConcerns: input.outstandingConcerns,
    },
    DEMO_ACTOR.accountId
  );
}

export function reopenDemoPassport(
  passport: ChangeReviewPassport,
  reason: string
): ChangeReviewPassport {
  return reopenPassportRecord(passport, DEMO_ACTOR, reason);
}

export function reassessDemoPassport(
  passport: ChangeReviewPassport,
  freshAnalysis: ImpactAnalysis
): ChangeReviewPassport {
  return applyReassessmentToPassport(
    passport,
    { ...freshAnalysis, mode: 'demo' },
    DEMO_ACTOR,
    'Reassessed Demo Passport against current sample dependency topology.'
  );
}

export function attachDemoWhatIfToPassport(
  passport: ChangeReviewPassport,
  simulationResult: WhatIfSimulationResult
): ChangeReviewPassport {
  return attachWhatIfScenarioToPassport(passport, simulationResult, DEMO_ACTOR);
}

export function syncDemoPassportsWithChangeWatch(
  passports: ChangeReviewPassport[],
  record: ChangeWatchRecord
): { passports: ChangeReviewPassport[]; affectedIds: string[]; reopenedIds: string[] } {
  const affectedIds: string[] = [];
  const reopenedIds: string[] = [];
  const next = passports.map((p) => {
    if (p.issueKey !== record.issueKey) return p;
    const outcome = flagPassportReassessmentForChangeWatch(p, record);
    if (outcome.material) affectedIds.push(p.passportId);
    if (outcome.reopenedFromApproved) reopenedIds.push(p.passportId);
    return outcome.passport;
  });
  return { passports: next, affectedIds, reopenedIds };
}

export function previewDemoPassportConfluence(
  passport: ChangeReviewPassport
): ConfluencePublishPreview {
  return {
    title: `[DEMO] Change Review Passport — ${passport.issueKey}: ${passport.title}`.slice(0, 200),
    xhtmlBody: buildPassportConfluenceXhtml(passport),
    plainSummary: `DEMO DATA — NOT A LIVE REVIEW · ${passport.issueKey} (${passport.workflowStatus}, v${passport.analysisVersion}) · Risk ${passport.analysis.risk.overallScore}/100.`,
    readiness: {
      scopeConfiguredInManifest: false,
      requiredScopes: ['write:page:confluence', 'read:space:confluence'],
      missingScopes: ['write:page:confluence', 'read:space:confluence'],
      manifestYamlSnippet: `permissions:\n  scopes:\n    # Existing scopes preserved...\n    - write:page:confluence\n    - read:space:confluence`,
      redeploymentNotice:
        'Demo Mode never publishes to live Confluence. In Live Mode, manifest.yml currently omits write:page:confluence; add the scopes, deploy, and upgrade installation to publish directly to Confluence.',
    },
  };
}

export function buildDemoPassportJson(passport: ChangeReviewPassport): string {
  return buildPassportJsonExport(passport);
}
