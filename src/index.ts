import type { RawForgeEventContext } from './services/change-watch/changeDetection';
import { processJiraTriggerEvent } from './services/change-watch/changeWatchService';

export { resolverHandler as handler } from './resolvers/ripplemapResolver';
export {
  actionAnalyzeImpact,
  actionCreateRemediationIssue,
  actionFindAffectedOwners,
  actionGetChangeWatchAlerts,
  actionGetImpactedEntities,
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
