import type { WatchSubscription, WatchType } from '../../models/index';
import {
  getTenantWatches,
  normalizeTenantId,
  saveTenantWatches,
} from '../../storage/kvsStore';
import {
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  sanitizeText,
} from '../../utils/validation';
import {
  buildBrowseUrl,
  fetchIssueByKey,
  fetchProjectDetails,
  getSiteBaseUrl,
} from '../jira/jiraService';

export interface CreateWatchInput {
  watchType: WatchType;
  targetKey: string;
  targetLabel?: string;
}

export interface WatchFilterOptions {
  watchType?: WatchType;
  enabled?: boolean;
  search?: string;
}

export async function listUserWatches(
  cloudId: string | undefined,
  accountId: string,
  filters?: WatchFilterOptions
): Promise<WatchSubscription[]> {
  const tenant = normalizeTenantId(cloudId);
  const all = await getTenantWatches(tenant);
  return all.filter((w) => {
    if (w.ownerAccountId !== accountId) return false;
    if (w.cloudId !== tenant) return false;
    if (filters?.watchType && w.watchType !== filters.watchType) return false;
    if (typeof filters?.enabled === 'boolean' && w.enabled !== filters.enabled) return false;
    if (filters?.search) {
      const q = filters.search.trim().toLowerCase();
      if (q && !`${w.targetKey} ${w.targetLabel || ''}`.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });
}

export async function createWatchSubscription(
  input: CreateWatchInput,
  cloudId: string | undefined,
  accountId: string
): Promise<WatchSubscription> {
  if (!accountId) {
    throw new Error('Authenticated Atlassian user accountId is required to create a watch.');
  }

  const tenant = normalizeTenantId(cloudId);
  const watchType: WatchType = input.watchType === 'project' ? 'project' : 'issue';
  const rawKey = sanitizeText(input.targetKey, 40);

  if (watchType === 'issue' && !isValidIssueKey(rawKey)) {
    throw new Error(`Invalid Jira issue key "${rawKey}". Expected format like PAY-104.`);
  }
  if (watchType === 'project' && !isValidProjectKey(rawKey)) {
    throw new Error(`Invalid Jira project key "${rawKey}". Expected uppercase project key like PAYMENTS.`);
  }

  const targetKey =
    watchType === 'issue' ? normalizeIssueKey(rawKey) : rawKey.trim().toUpperCase();

  const existingAll = await getTenantWatches(tenant);
  const duplicate = existingAll.find(
    (w) =>
      w.ownerAccountId === accountId &&
      w.cloudId === tenant &&
      w.watchType === watchType &&
      w.targetKey === targetKey
  );
  if (duplicate) {
    throw new Error(
      `Duplicate watch prevented: ${watchType === 'issue' ? 'issue' : 'project'} ${targetKey} is already watched by your account.`
    );
  }

  let issueId: string | undefined;
  let projectId: string | undefined;
  let projectKey: string | undefined = watchType === 'project' ? targetKey : targetKey.split('-')[0];
  let targetLabel = sanitizeText(input.targetLabel, 180) || targetKey;
  let targetUrl: string | undefined;

  const siteBaseUrl = await getSiteBaseUrl('user').catch(() => undefined);

  if (watchType === 'issue') {
    const issue = await fetchIssueByKey(targetKey, 'user');
    issueId = issue.id;
    projectId = issue.fields.project?.id;
    projectKey = issue.fields.project?.key ?? projectKey;
    targetLabel = sanitizeText(issue.fields.summary, 180) || targetKey;
    targetUrl = buildBrowseUrl(siteBaseUrl, targetKey);
  } else {
    const proj = await fetchProjectDetails(targetKey, 'user');
    if (proj) {
      targetLabel = sanitizeText(proj.name, 180) || targetKey;
    }
    targetUrl = siteBaseUrl
      ? `${siteBaseUrl.replace(/\/$/, '')}/browse/${targetKey}`
      : undefined;
  }

  const watch: WatchSubscription = {
    watchId: `watch-${watchType}-${targetKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    cloudId: tenant,
    watchType,
    issueId,
    projectId,
    targetKey,
    issueKey: watchType === 'issue' ? targetKey : undefined,
    projectKey,
    targetLabel,
    ownerAccountId: accountId,
    createdAt: new Date().toISOString(),
    enabled: true,
    targetUrl,
    mode: 'live',
  };

  await saveTenantWatches(tenant, [watch, ...existingAll]);
  return watch;
}

export async function setWatchEnabledState(
  watchId: string,
  enabled: boolean,
  cloudId: string | undefined,
  accountId: string
): Promise<WatchSubscription> {
  const tenant = normalizeTenantId(cloudId);
  const all = await getTenantWatches(tenant);
  const target = all.find((w) => w.watchId === watchId);
  if (!target) {
    throw new Error('Watch subscription not found.');
  }
  if (target.ownerAccountId !== accountId || target.cloudId !== tenant) {
    throw new Error('Unauthorized: cannot modify another user watch configuration.');
  }

  const updated: WatchSubscription = { ...target, enabled };
  await saveTenantWatches(
    tenant,
    all.map((w) => (w.watchId === watchId ? updated : w))
  );
  return updated;
}

export async function removeWatchSubscription(
  watchId: string,
  cloudId: string | undefined,
  accountId: string
): Promise<WatchSubscription[]> {
  const tenant = normalizeTenantId(cloudId);
  const all = await getTenantWatches(tenant);
  const target = all.find((w) => w.watchId === watchId);
  if (!target) {
    throw new Error('Watch subscription not found.');
  }
  if (target.ownerAccountId !== accountId || target.cloudId !== tenant) {
    throw new Error('Unauthorized: cannot remove another user watch configuration.');
  }
  const remaining = all.filter((w) => w.watchId !== watchId);
  await saveTenantWatches(tenant, remaining);
  return remaining.filter((w) => w.ownerAccountId === accountId);
}

export async function findMatchingWatchesForEvent(
  cloudId: string | undefined,
  params: {
    issueId?: string;
    issueKey?: string;
    projectId?: string;
    projectKey?: string;
  }
): Promise<WatchSubscription[]> {
  const tenant = normalizeTenantId(cloudId);
  const all = await getTenantWatches(tenant);
  const issueKeyUpper = params.issueKey?.toUpperCase();
  const projectKeyUpper = params.projectKey?.toUpperCase();

  return all.filter((w) => {
    if (!w.enabled || w.cloudId !== tenant) return false;
    if (w.watchType === 'issue') {
      if (issueKeyUpper && w.targetKey.toUpperCase() === issueKeyUpper) return true;
      if (params.issueId && w.issueId && w.issueId === params.issueId) return true;
      return false;
    }
    if (w.watchType === 'project') {
      if (projectKeyUpper && w.targetKey.toUpperCase() === projectKeyUpper) return true;
      if (params.projectId && w.projectId && w.projectId === params.projectId) return true;
      return false;
    }
    return false;
  });
}

export async function touchMatchedWatches(
  cloudId: string | undefined,
  watchIds: string[],
  eventTimestamp: string,
  analysisSucceededTimestamp?: string
): Promise<void> {
  if (watchIds.length === 0) return;
  const tenant = normalizeTenantId(cloudId);
  const idSet = new Set(watchIds);
  const all = await getTenantWatches(tenant);
  const updated = all.map((w) =>
    idSet.has(w.watchId)
      ? {
          ...w,
          lastProcessedEventAt: eventTimestamp,
          lastAnalysisAt: analysisSucceededTimestamp ?? w.lastAnalysisAt,
        }
      : w
  );
  await saveTenantWatches(tenant, updated);
}
