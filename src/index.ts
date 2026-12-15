import type { RawForgeEventContext } from './services/change-watch/changeDetection';
import { processJiraTriggerEvent } from './services/change-watch/changeWatchService';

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
