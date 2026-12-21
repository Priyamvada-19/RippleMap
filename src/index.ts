import type { RawForgeEventContext } from './services/change-watch/changeDetection';
import { processJiraTriggerEvent } from './services/change-watch/changeWatchService';
import {
  handlePreUninstallCleanup,
  runPrivacyReportingCycle,
} from './services/privacy/privacyService';

export { resolverHandler as handler } from './resolvers/ripplemapResolver';
export {
  actionAnalyzeImpact,
  actionCalculateReleaseReadiness,
  actionCreateRemediationIssue,
  actionFindAffectedOwners,
  actionGetChangeWatchAlerts,
  actionGetImpactedEntities,
  actionGetReleaseIssues,
  actionGetReviewPassportStatus,
  actionGetWatchSubscriptions,
  actionRemediationPlan,
  actionRetrieveDocs,
  actionSummarizeProjectChanges,
} from './actions/rovoActions';

export async function changeWatchTrigger(
  event: unknown,
  context?: RawForgeEventContext
) {
  return processJiraTriggerEvent(event, context);
}

export async function privacyReportTrigger(_event?: unknown, _context?: unknown) {
  return runPrivacyReportingCycle();
}

export async function preUninstallTrigger(
  event?: unknown,
  context?: { cloudId?: string; installContext?: string }
) {
  return handlePreUninstallCleanup(event, context);
}
