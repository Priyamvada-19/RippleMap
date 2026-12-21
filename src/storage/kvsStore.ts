import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ImpactAnalysis,
  MonitoringActivityEvent,
  SavedWhatIfScenario,
  SettingsConfig,
  WatchSubscription,
} from '../models/index';
import {
  registerActivityEventPersonalData,
  registerAnalysisPersonalData,
  registerChangeRecordPersonalData,
  registerMonitoringEventPersonalData,
  registerNotificationsPersonalData,
  registerPassportPersonalData,
  registerWatchesPersonalData,
  removeCachedAnalysisRefFromRegistry,
} from '../services/privacy/privacyRegistry';
import { DEFAULT_SETTINGS, normalizeWeights } from '../utils/validation';
import {
  kvBatchDeleteStrict,
  kvGet,
  kvQueryKeysByPrefix,
  kvSet,
  memoryFallback,
} from './kvsClient';

const KEYS = {
  SETTINGS: 'ripplemap:settings',
  HISTORY: 'ripplemap:history',
  ACTIVITY: 'ripplemap:activity',
  ANALYSIS_PREFIX: 'ripplemap:analysis:',
  WHATIF_SCENARIOS: 'ripplemap:whatif:scenarios',
};

const MAX_HISTORY_ITEMS = 40;
const MAX_ACTIVITY_ITEMS = 60;
const MAX_WHATIF_SCENARIOS = 25;

export async function getSettings(): Promise<SettingsConfig> {
  const saved = await kvGet<SettingsConfig>(KEYS.SETTINGS);
  if (!saved) return { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights } };
  return {
    weights: normalizeWeights(saved.weights),
    includeInferredSignals: Boolean(saved.includeInferredSignals ?? DEFAULT_SETTINGS.includeInferredSignals),
    staleDependencyDays: Number(saved.staleDependencyDays ?? DEFAULT_SETTINGS.staleDependencyDays),
    confluenceSearchLimit: Number(saved.confluenceSearchLimit ?? DEFAULT_SETTINGS.confluenceSearchLimit),
    maxGraphDepth: Number(saved.maxGraphDepth ?? DEFAULT_SETTINGS.maxGraphDepth),
  };
}

export async function saveSettings(settings: Partial<SettingsConfig>): Promise<SettingsConfig> {
  const current = await getSettings();
  const next: SettingsConfig = {
    weights: normalizeWeights(settings.weights ?? current.weights),
    includeInferredSignals:
      settings.includeInferredSignals !== undefined
        ? Boolean(settings.includeInferredSignals)
        : current.includeInferredSignals,
    staleDependencyDays: Math.max(1, Math.min(180, Number(settings.staleDependencyDays ?? current.staleDependencyDays))),
    confluenceSearchLimit: Math.max(1, Math.min(15, Number(settings.confluenceSearchLimit ?? current.confluenceSearchLimit))),
    maxGraphDepth: Math.max(1, Math.min(3, Number(settings.maxGraphDepth ?? current.maxGraphDepth))),
  };
  await kvSet(KEYS.SETTINGS, next);
  return next;
}

export async function saveAnalysis(analysis: ImpactAnalysis): Promise<void> {
  // Never store demo data inside live KVS history.
  if (analysis.mode === 'demo') return;

  await kvSet(`${KEYS.ANALYSIS_PREFIX}${analysis.rootIssue.key}`, analysis);
  await registerAnalysisPersonalData(analysis, { kind: 'global' });

  const history = (await kvGet<AnalysisHistoryItem[]>(KEYS.HISTORY)) ?? [];
  const item: AnalysisHistoryItem = {
    analysisId: analysis.analysisId,
    issueKey: analysis.rootIssue.key,
    issueSummary: analysis.rootIssue.summary,
    projectKey: analysis.rootIssue.projectKey,
    analyzedAt: analysis.analyzedAt,
    overallScore: analysis.risk.overallScore,
    riskLevel: analysis.risk.riskLevel,
    confidenceLevel: analysis.risk.confidenceLevel,
    connectedEntities: analysis.nodes.filter((n) => n.id !== `issue:${analysis.rootIssue.key}`).length,
    affectedTeams: analysis.teams.length,
    recommendationCount: analysis.recommendations.length,
    mode: 'live',
  };

  const filtered = history.filter((h) => h.issueKey !== item.issueKey);
  const nextHistory = [item, ...filtered].slice(0, MAX_HISTORY_ITEMS);
  await kvSet(KEYS.HISTORY, nextHistory);

  await appendActivity({
    id: `act-${analysis.analysisId}`,
    type: 'analysis_run',
    title: `Analyzed ${analysis.rootIssue.key}`,
    detail: `Risk ${analysis.risk.overallScore}/100 (${analysis.risk.riskLevel}) · ${item.connectedEntities} connected entities · ${item.affectedTeams} teams`,
    issueKey: analysis.rootIssue.key,
    timestamp: analysis.analyzedAt,
    mode: 'live',
  });
}

export async function getCachedAnalysis(issueKey: string): Promise<ImpactAnalysis | undefined> {
  return kvGet<ImpactAnalysis>(`${KEYS.ANALYSIS_PREFIX}${issueKey.toUpperCase()}`);
}

export async function getAnalysisHistory(): Promise<AnalysisHistoryItem[]> {
  return (await kvGet<AnalysisHistoryItem[]>(KEYS.HISTORY)) ?? [];
}

export async function appendActivity(event: ActivityEvent): Promise<void> {
  if (event.mode === 'demo') return;
  const existing = (await kvGet<ActivityEvent[]>(KEYS.ACTIVITY)) ?? [];
  const next = [event, ...existing].slice(0, MAX_ACTIVITY_ITEMS);
  await kvSet(KEYS.ACTIVITY, next);
  await registerActivityEventPersonalData(event);
}

export async function getActivityLog(): Promise<ActivityEvent[]> {
  return (await kvGet<ActivityEvent[]>(KEYS.ACTIVITY)) ?? [];
}

export async function clearLiveCache(): Promise<void> {
  const globalAnalysisKeys = await kvQueryKeysByPrefix(KEYS.ANALYSIS_PREFIX, {
    pageSize: 50,
    maxPages: 200,
  });
  const cwKeys = await kvQueryKeysByPrefix('ripplemap:cw:', {
    pageSize: 50,
    maxPages: 200,
  });
  const tenantAnalysisKeys = cwKeys.filter((k) => {
    const parts = k.split(':');
    return parts.length >= 5 && parts[3] === 'analysis';
  });

  const allAnalysisKeys = [...globalAnalysisKeys, ...tenantAnalysisKeys];
  if (allAnalysisKeys.length > 0) {
    try {
      await kvBatchDeleteStrict(allAnalysisKeys);
    } catch {
      for (const k of allAnalysisKeys) memoryFallback.delete(k);
    }
  }

  for (const key of globalAnalysisKeys) {
    const issueKey = key.slice(KEYS.ANALYSIS_PREFIX.length);
    await removeCachedAnalysisRefFromRegistry({ kind: 'global', issueKey });
  }
  for (const key of tenantAnalysisKeys) {
    const parts = key.split(':');
    const tenant = parts[2];
    const issueKey = parts.slice(4).join(':');
    await removeCachedAnalysisRefFromRegistry({ kind: 'tenant', tenant, issueKey });
  }

  await kvSet(KEYS.HISTORY, []);
  await kvSet(KEYS.ACTIVITY, []);
}

export async function getSavedScenarios(): Promise<SavedWhatIfScenario[]> {
  return (await kvGet<SavedWhatIfScenario[]>(KEYS.WHATIF_SCENARIOS)) ?? [];
}

export async function saveWhatIfScenario(
  scenario: SavedWhatIfScenario
): Promise<SavedWhatIfScenario[]> {
  if (scenario.mode === 'demo') {
    return [];
  }
  const existing = await getSavedScenarios();
  const filtered = existing.filter((s) => s.scenarioId !== scenario.scenarioId);
  const next = [scenario, ...filtered].slice(0, MAX_WHATIF_SCENARIOS);
  await kvSet(KEYS.WHATIF_SCENARIOS, next);
  return next;
}

export async function deleteWhatIfScenario(
  scenarioId: string
): Promise<SavedWhatIfScenario[]> {
  const existing = await getSavedScenarios();
  const next = existing.filter((s) => s.scenarioId !== scenarioId);
  await kvSet(KEYS.WHATIF_SCENARIOS, next);
  return next;
}

// ============================================================
// Change Watch — Tenant-Aware & User-Scoped Persistence
// ============================================================

const MAX_CW_CHANGES = 100;
const MAX_CW_NOTIFICATIONS = 150;
const MAX_CW_MONITORING = 150;
const MAX_CW_EVENTS = 250;

export function normalizeTenantId(rawCloudId?: string): string {
  const raw = String(rawCloudId || '').trim();
  if (!raw) return 'default-site';
  const siteMatch = raw.match(/site\/([a-zA-Z0-9._-]+)/);
  const extracted = siteMatch?.[1] || raw;
  return extracted.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'default-site';
}

function cwKey(cloudId: string | undefined, suffix: string): string {
  return `ripplemap:cw:${normalizeTenantId(cloudId)}:${suffix}`;
}

export async function getTenantWatches(cloudId?: string): Promise<WatchSubscription[]> {
  return (await kvGet<WatchSubscription[]>(cwKey(cloudId, 'watches'))) ?? [];
}

export async function saveTenantWatches(
  cloudId: string | undefined,
  watches: WatchSubscription[]
): Promise<WatchSubscription[]> {
  const liveOnly = watches.filter((w) => w.mode !== 'demo');
  await kvSet(cwKey(cloudId, 'watches'), liveOnly);
  await registerWatchesPersonalData(normalizeTenantId(cloudId), liveOnly);
  return liveOnly;
}

interface ProcessedEventEntry {
  eventId: string;
  processedAt: string;
}

export async function hasProcessedCwEvent(
  cloudId: string | undefined,
  eventId: string
): Promise<boolean> {
  if (!eventId) return false;
  const list = (await kvGet<ProcessedEventEntry[]>(cwKey(cloudId, 'events'))) ?? [];
  return list.some((e) => e.eventId === eventId);
}

export async function markCwEventProcessed(
  cloudId: string | undefined,
  eventId: string,
  processedAt = new Date().toISOString()
): Promise<void> {
  if (!eventId) return;
  const list = (await kvGet<ProcessedEventEntry[]>(cwKey(cloudId, 'events'))) ?? [];
  if (list.some((e) => e.eventId === eventId)) return;
  const next = [{ eventId, processedAt }, ...list].slice(0, MAX_CW_EVENTS);
  await kvSet(cwKey(cloudId, 'events'), next);
}

export async function getTenantChangeRecords(cloudId?: string): Promise<ChangeWatchRecord[]> {
  return (await kvGet<ChangeWatchRecord[]>(cwKey(cloudId, 'changes'))) ?? [];
}

export async function upsertTenantChangeRecord(
  cloudId: string | undefined,
  record: ChangeWatchRecord
): Promise<ChangeWatchRecord[]> {
  if (record.mode === 'demo') return [];
  const existing = await getTenantChangeRecords(cloudId);
  const filtered = existing.filter((c) => c.changeId !== record.changeId);
  const next = [record, ...filtered].slice(0, MAX_CW_CHANGES);
  await kvSet(cwKey(cloudId, 'changes'), next);
  await registerChangeRecordPersonalData(normalizeTenantId(cloudId), record);
  return next;
}

export async function getTenantNotifications(cloudId?: string): Promise<ChangeWatchNotification[]> {
  return (await kvGet<ChangeWatchNotification[]>(cwKey(cloudId, 'notifications'))) ?? [];
}

export async function upsertTenantNotifications(
  cloudId: string | undefined,
  incoming: ChangeWatchNotification[]
): Promise<ChangeWatchNotification[]> {
  const liveIncoming = incoming.filter((n) => n.mode !== 'demo');
  if (liveIncoming.length === 0) return await getTenantNotifications(cloudId);
  const existing = await getTenantNotifications(cloudId);
  const incomingIds = new Set(liveIncoming.map((n) => n.notificationId));
  const merged = [...liveIncoming, ...existing.filter((n) => !incomingIds.has(n.notificationId))].slice(
    0,
    MAX_CW_NOTIFICATIONS
  );
  await kvSet(cwKey(cloudId, 'notifications'), merged);
  await registerNotificationsPersonalData(normalizeTenantId(cloudId), liveIncoming);
  return merged;
}

export async function updateUserNotificationStatus(
  cloudId: string | undefined,
  accountId: string,
  notificationId: string,
  status: 'reviewed' | 'dismissed'
): Promise<ChangeWatchNotification[]> {
  const existing = await getTenantNotifications(cloudId);
  let updatedAny = false;
  const next = existing.map((n) => {
    if (n.notificationId !== notificationId) return n;
    if (n.recipientAccountId !== accountId) {
      throw new Error('Unauthorized: cannot modify another user notification.');
    }
    updatedAny = true;
    return {
      ...n,
      status,
      reviewedAt: new Date().toISOString(),
    };
  });
  if (!updatedAny) {
    throw new Error('Notification not found.');
  }
  await kvSet(cwKey(cloudId, 'notifications'), next);
  return next.filter((n) => n.recipientAccountId === accountId);
}

export async function getTenantMonitoringActivity(
  cloudId?: string
): Promise<MonitoringActivityEvent[]> {
  return (await kvGet<MonitoringActivityEvent[]>(cwKey(cloudId, 'monitoring'))) ?? [];
}

export async function appendTenantMonitoringActivity(
  cloudId: string | undefined,
  event: MonitoringActivityEvent
): Promise<MonitoringActivityEvent[]> {
  if (event.mode === 'demo') return [];
  const existing = await getTenantMonitoringActivity(cloudId);
  const next = [event, ...existing].slice(0, MAX_CW_MONITORING);
  await kvSet(cwKey(cloudId, 'monitoring'), next);
  await registerMonitoringEventPersonalData(normalizeTenantId(cloudId), event);
  return next;
}

export async function getTenantCachedAnalysis(
  cloudId: string | undefined,
  issueKey: string
): Promise<ImpactAnalysis | undefined> {
  const normalized = issueKey.toUpperCase();
  const tenantScoped = await kvGet<ImpactAnalysis>(cwKey(cloudId, `analysis:${normalized}`));
  if (tenantScoped) return tenantScoped;
  return await getCachedAnalysis(normalized);
}

export async function saveTenantCachedAnalysis(
  cloudId: string | undefined,
  analysis: ImpactAnalysis
): Promise<void> {
  if (analysis.mode === 'demo') return;
  await kvSet(cwKey(cloudId, `analysis:${analysis.rootIssue.key.toUpperCase()}`), analysis);
  await registerAnalysisPersonalData(analysis, {
    kind: 'tenant',
    tenant: normalizeTenantId(cloudId),
  });
}

// ============================================================
// Change Review Passport — Tenant-Scoped Persistence
// ============================================================

const MAX_TENANT_PASSPORTS = 60;

function passportKey(cloudId: string | undefined): string {
  return `ripplemap:passports:${normalizeTenantId(cloudId)}`;
}

export async function getTenantPassports(cloudId?: string): Promise<ChangeReviewPassport[]> {
  return (await kvGet<ChangeReviewPassport[]>(passportKey(cloudId))) ?? [];
}

export async function saveTenantPassports(
  cloudId: string | undefined,
  passports: ChangeReviewPassport[]
): Promise<ChangeReviewPassport[]> {
  const liveOnly = passports.filter((p) => p.mode !== 'demo').slice(0, MAX_TENANT_PASSPORTS);
  await kvSet(passportKey(cloudId), liveOnly);
  const tenant = normalizeTenantId(cloudId);
  for (const passport of liveOnly) {
    await registerPassportPersonalData(tenant, passport);
  }
  return liveOnly;
}

export async function upsertTenantPassport(
  cloudId: string | undefined,
  passport: ChangeReviewPassport
): Promise<ChangeReviewPassport[]> {
  if (passport.mode === 'demo') {
    throw new Error('Demo passports cannot be persisted into live Forge storage.');
  }
  const existing = await getTenantPassports(cloudId);
  const filtered = existing.filter((p) => p.passportId !== passport.passportId);
  const next = [passport, ...filtered].slice(0, MAX_TENANT_PASSPORTS);
  await kvSet(passportKey(cloudId), next);
  await registerPassportPersonalData(normalizeTenantId(cloudId), passport);
  return next;
}


