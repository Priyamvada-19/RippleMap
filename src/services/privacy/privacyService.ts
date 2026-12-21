import { privacy } from '@forge/api';
import type {
  ActivityEvent,
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ImpactAnalysis,
  MonitoringActivityEvent,
  PrivacyAccountRecord,
  PrivacyDataCategory,
  PrivacyMigrationState,
  PrivacyReportCheckpoint,
  PrivacyReportRunSummary,
  UninstallCleanupSummary,
  WatchSubscription,
} from '../../models/index';
import {
  kvBatchDeleteStrict,
  kvDeleteStrict,
  kvGetStrict,
  kvQueryKeysByPrefix,
  kvSetStrict,
} from '../../storage/kvsClient';
import { fetchJiraUserByAccountId } from '../jira/jiraService';
import {
  DEFAULT_REPORT_CYCLE_DAYS,
  PRIVACY_CHECKPOINT_KEY,
  PRIVACY_KEY_PREFIX,
  PRIVACY_MIGRATION_KEY,
  deletePrivacyRegistryRecord,
  emptyLocations,
  getPrivacyMigrationState,
  getPrivacyRegistryRecord,
  listPrivacyRegistryRecords,
  privacyAccountKey,
  registerPersonalDataOccurrences,
  savePrivacyMigrationState,
  savePrivacyReportCheckpoint,
  savePrivacyRegistryRecord,
  type PrivacyLocationDelta,
  type RegisterAccountOccurrenceInput,
} from './privacyRegistry';
import {
  collectKnownNamesFromImpactAnalysis,
  collectKnownNamesFromPassport,
  extractAccountsFromChangeRecord,
  extractAccountsFromImpactAnalysis,
  extractAccountsFromPassport,
  impactAnalysisContainsAccount,
  isReportableAccountId,
  isValidIsoTimestamp,
  minIsoTimestamp,
  normalizeRawAccountId,
  passportContainsAccount,
  refreshChangeRecordsDisplayName,
  refreshImpactAnalysisDisplayName,
  refreshPassportDisplayName,
  scrubActivityForClosedAccount,
  scrubChangeRecordsForClosedAccount,
  scrubImpactAnalysisForClosedAccount,
  scrubMonitoringForClosedAccount,
  scrubNotificationsForClosedAccount,
  scrubPassportForClosedAccount,
  scrubWatchesForClosedAccount,
  stripLegacyDisplayNamesFromAnalysis,
  stripLegacyDisplayNamesFromPassport,
} from './privacyScrubber';

export const PRIVACY_REPORT_BATCH_SIZE = 90;
export const PRE_UNINSTALL_TIME_BUDGET_MS = 42_000;

const GLOBAL_ANALYSIS_PREFIX = 'ripplemap:analysis:';
const CW_PREFIX = 'ripplemap:cw:';
const PASSPORT_PREFIX = 'ripplemap:passports:';
const ACTIVITY_KEY = 'ripplemap:activity';
const HISTORY_KEY = 'ripplemap:history';
const WHATIF_KEY = 'ripplemap:whatif:scenarios';
const SETTINGS_KEY = 'ripplemap:settings';

function addDaysIso(baseDate: Date, days: number): string {
  const ms = baseDate.getTime() + Math.max(1, days) * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

function safeErrorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return 'Unexpected error';
}

function parseCwTenantFromKey(key: string): { tenant: string; kind: string; issueKey?: string } | null {
  if (!key.startsWith(CW_PREFIX)) return null;
  const rest = key.slice(CW_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length < 2) return null;
  const tenant = parts[0];
  const kind = parts[1];
  if (kind === 'analysis' && parts.length >= 3) {
    return { tenant, kind, issueKey: parts.slice(2).join(':') };
  }
  return { tenant, kind };
}

function parsePassportTenantFromKey(key: string): string | null {
  if (!key.startsWith(PASSPORT_PREFIX)) return null;
  return key.slice(PASSPORT_PREFIX.length) || 'default-site';
}

function pruneLocationFromRecord(record: PrivacyAccountRecord, key: string): void {
  if (key === ACTIVITY_KEY) {
    record.locations.inActivityLog = false;
    return;
  }
  if (key.startsWith(GLOBAL_ANALYSIS_PREFIX)) {
    const issueKey = key.slice(GLOBAL_ANALYSIS_PREFIX.length);
    record.locations.globalAnalyses = record.locations.globalAnalyses.filter((k) => k !== issueKey);
    return;
  }
  const cw = parseCwTenantFromKey(key);
  if (cw) {
    if (cw.kind === 'analysis' && cw.issueKey) {
      record.locations.tenantAnalyses = record.locations.tenantAnalyses.filter(
        (ref) => !(ref.tenant === cw.tenant && ref.issueKey === cw.issueKey)
      );
    } else if (cw.kind === 'watches') {
      record.locations.tenantsWithWatches = record.locations.tenantsWithWatches.filter(
        (t) => t !== cw.tenant
      );
    } else if (cw.kind === 'changes') {
      record.locations.tenantsWithChanges = record.locations.tenantsWithChanges.filter(
        (t) => t !== cw.tenant
      );
    } else if (cw.kind === 'notifications') {
      record.locations.tenantsWithNotifications = record.locations.tenantsWithNotifications.filter(
        (t) => t !== cw.tenant
      );
    } else if (cw.kind === 'monitoring') {
      record.locations.tenantsWithMonitoring = record.locations.tenantsWithMonitoring.filter(
        (t) => t !== cw.tenant
      );
    }
    return;
  }
  const passportTenant = parsePassportTenantFromKey(key);
  if (passportTenant) {
    record.locations.tenantsWithPassports = record.locations.tenantsWithPassports.filter(
      (t) => t !== passportTenant
    );
  }
}

async function discoverAllPersonalDataKeys(): Promise<{
  globalAnalysisKeys: string[];
  cwKeys: string[];
  passportKeys: string[];
  hasActivityKey: boolean;
}> {
  const [globalAnalysisKeys, cwKeys, passportKeys] = await Promise.all([
    kvQueryKeysByPrefix(GLOBAL_ANALYSIS_PREFIX, { pageSize: 50, maxPages: 400 }),
    kvQueryKeysByPrefix(CW_PREFIX, { pageSize: 50, maxPages: 400 }),
    kvQueryKeysByPrefix(PASSPORT_PREFIX, { pageSize: 50, maxPages: 400 }),
  ]);
  const activity = await kvGetStrict<ActivityEvent[]>(ACTIVITY_KEY);
  return {
    globalAnalysisKeys,
    cwKeys,
    passportKeys,
    hasActivityKey: Array.isArray(activity),
  };
}

export interface LegacyMigrationOptions {
  now?: Date;
  force?: boolean;
  verifyLegacyAccounts?: boolean;
  maxVerifyCount?: number;
}

export interface LegacyMigrationResult {
  ran: boolean;
  state: PrivacyMigrationState;
}

/**
 * Safely migrates persisted RippleMap data predating the privacy registry.
 * Never fabricates historical retrieval timestamps; strips unverified display names
 * from stale records and preserves actual record timestamps when available.
 */
export async function migrateLegacyPersonalData(
  options?: LegacyMigrationOptions
): Promise<LegacyMigrationResult> {
  const existingState = await getPrivacyMigrationState();
  if (!options?.force && existingState?.version === 1 && existingState.status === 'completed') {
    return { ran: false, state: existingState };
  }

  const now = options?.now ?? new Date();
  const startedAt = now.toISOString();
  const existingRecords = await listPrivacyRegistryRecords();
  const knownByAccount = new Map<string, PrivacyAccountRecord>();
  for (const rec of existingRecords) {
    knownByAccount.set(rec.accountId, rec);
  }

  const { globalAnalysisKeys, cwKeys, passportKeys, hasActivityKey } =
    await discoverAllPersonalDataKeys();

  let scannedKeysCount = 0;
  let legacyDisplayNamesScrubbedCount = 0;
  let partialFailure = false;
  const legacyOccurrences: RegisterAccountOccurrenceInput[] = [];

  const trackLegacyOccurrence = (
    accountId: string,
    recordTimestamp: string | undefined,
    categories: PrivacyDataCategory[],
    locationDelta: PrivacyLocationDelta
  ) => {
    const existing = knownByAccount.get(accountId);
    // If an account already has a real retrieval timestamp recorded, only enrich its locations/categories.
    if (existing?.earliestRetrievedAt) {
      legacyOccurrences.push({
        accountId,
        retrievedAt: existing.earliestRetrievedAt,
        categories,
        locationDelta,
      });
      return;
    }

    legacyOccurrences.push({
      accountId,
      isLegacy: true,
      legacyRecordTimestamp: isValidIsoTimestamp(recordTimestamp) ? recordTimestamp : undefined,
      categories,
      locationDelta,
    });
  };

  // 1. Global cached analyses
  for (const key of globalAnalysisKeys) {
    scannedKeysCount += 1;
    const analysis = await kvGetStrict<ImpactAnalysis>(key);
    if (!analysis || analysis.mode === 'demo') continue;
    const issueKey = key.slice(GLOBAL_ANALYSIS_PREFIX.length);
    const occurrences = extractAccountsFromImpactAnalysis(analysis, analysis.analyzedAt);
    let needsStrip = false;
    for (const occ of occurrences) {
      if (!knownByAccount.get(occ.accountId)?.earliestRetrievedAt) {
        needsStrip = true;
      }
      trackLegacyOccurrence(occ.accountId, occ.timestamp, occ.categories, {
        globalAnalysisIssueKey: issueKey,
      });
    }
    if (needsStrip) {
      const stripped = stripLegacyDisplayNamesFromAnalysis(analysis);
      if (stripped.strippedCount > 0) {
        try {
          await kvSetStrict(key, stripped.analysis);
          legacyDisplayNamesScrubbedCount += stripped.strippedCount;
        } catch {
          partialFailure = true;
        }
      }
    }
  }

  // 2. Change Watch tenant keys (analyses, watches, changes, notifications, monitoring)
  for (const key of cwKeys) {
    scannedKeysCount += 1;
    const parsed = parseCwTenantFromKey(key);
    if (!parsed) continue;

    if (parsed.kind === 'analysis' && parsed.issueKey) {
      const analysis = await kvGetStrict<ImpactAnalysis>(key);
      if (!analysis || analysis.mode === 'demo') continue;
      const occurrences = extractAccountsFromImpactAnalysis(analysis, analysis.analyzedAt);
      let needsStrip = false;
      for (const occ of occurrences) {
        if (!knownByAccount.get(occ.accountId)?.earliestRetrievedAt) {
          needsStrip = true;
        }
        trackLegacyOccurrence(occ.accountId, occ.timestamp, occ.categories, {
          tenantAnalysis: { tenant: parsed.tenant, issueKey: parsed.issueKey },
        });
      }
      if (needsStrip) {
        const stripped = stripLegacyDisplayNamesFromAnalysis(analysis);
        if (stripped.strippedCount > 0) {
          try {
            await kvSetStrict(key, stripped.analysis);
            legacyDisplayNamesScrubbedCount += stripped.strippedCount;
          } catch {
            partialFailure = true;
          }
        }
      }
    } else if (parsed.kind === 'watches') {
      const watches = (await kvGetStrict<WatchSubscription[]>(key)) ?? [];
      for (const w of watches) {
        if (w.mode === 'demo' || !isReportableAccountId(w.ownerAccountId)) continue;
        trackLegacyOccurrence(
          normalizeRawAccountId(w.ownerAccountId),
          w.createdAt,
          ['account_identifier', 'watch_subscription'],
          { tenantWatches: parsed.tenant }
        );
      }
    } else if (parsed.kind === 'changes') {
      const records = (await kvGetStrict<ChangeWatchRecord[]>(key)) ?? [];
      for (const rec of records) {
        if (rec.mode === 'demo') continue;
        const occurrences = extractAccountsFromChangeRecord(rec);
        for (const occ of occurrences) {
          trackLegacyOccurrence(occ.accountId, occ.timestamp, occ.categories, {
            tenantChanges: parsed.tenant,
          });
        }
      }
    } else if (parsed.kind === 'notifications') {
      const notifications = (await kvGetStrict<ChangeWatchNotification[]>(key)) ?? [];
      for (const n of notifications) {
        if (n.mode === 'demo' || !isReportableAccountId(n.recipientAccountId)) continue;
        trackLegacyOccurrence(
          normalizeRawAccountId(n.recipientAccountId),
          n.createdAt,
          ['account_identifier', 'notification_recipient'],
          { tenantNotifications: parsed.tenant }
        );
      }
    } else if (parsed.kind === 'monitoring') {
      const events = (await kvGetStrict<MonitoringActivityEvent[]>(key)) ?? [];
      for (const ev of events) {
        if (ev.mode === 'demo') continue;
        for (const watcherId of ev.watcherAccountIds ?? []) {
          if (!isReportableAccountId(watcherId)) continue;
          trackLegacyOccurrence(
            normalizeRawAccountId(watcherId),
            ev.timestamp,
            ['account_identifier', 'monitoring_watcher'],
            { tenantMonitoring: parsed.tenant }
          );
        }
      }
    }
  }

  // 3. Change Review Passports
  for (const key of passportKeys) {
    scannedKeysCount += 1;
    const tenant = parsePassportTenantFromKey(key);
    if (!tenant) continue;
    const passports = (await kvGetStrict<ChangeReviewPassport[]>(key)) ?? [];
    let modified = false;
    const updatedPassports = passports.map((p) => {
      if (p.mode === 'demo') return p;
      const occurrences = extractAccountsFromPassport(p);
      let hasUntrackedAccount = false;
      for (const occ of occurrences) {
        if (!knownByAccount.get(occ.accountId)?.earliestRetrievedAt) {
          hasUntrackedAccount = true;
        }
        trackLegacyOccurrence(occ.accountId, occ.timestamp, occ.categories, {
          tenantPassports: tenant,
        });
      }
      if (hasUntrackedAccount) {
        const stripped = stripLegacyDisplayNamesFromPassport(p);
        if (stripped.strippedCount > 0) {
          legacyDisplayNamesScrubbedCount += stripped.strippedCount;
          modified = true;
          return stripped.passport;
        }
      }
      return p;
    });

    if (modified) {
      try {
        await kvSetStrict(key, updatedPassports);
      } catch {
        partialFailure = true;
      }
    }
  }

  // 4. Activity Log
  if (hasActivityKey) {
    scannedKeysCount += 1;
    const activity = (await kvGetStrict<ActivityEvent[]>(ACTIVITY_KEY)) ?? [];
    for (const ev of activity) {
      if (ev.mode === 'demo' || !isReportableAccountId(ev.actor)) continue;
      trackLegacyOccurrence(
        normalizeRawAccountId(ev.actor),
        ev.timestamp,
        ['account_identifier', 'activity_actor'],
        { inActivityLog: true }
      );
    }
  }

  const migratedRecords = await registerPersonalDataOccurrences(legacyOccurrences);

  // Optional live Jira verification for legacy records that lack a retrieval timestamp.
  if (options?.verifyLegacyAccounts) {
    const maxVerify = Math.max(0, options.maxVerifyCount ?? 50);
    let verifiedCount = 0;
    for (const rec of migratedRecords) {
      if (verifiedCount >= maxVerify) break;
      if (!rec.hasLegacyUnknownTimestamp || rec.earliestRetrievedAt) continue;
      verifiedCount += 1;
      await refreshLegacyAccountFromJira(rec.accountId, now);
    }
  }

  const state: PrivacyMigrationState = {
    version: 1,
    startedAt,
    completedAt: partialFailure ? undefined : new Date().toISOString(),
    scannedKeysCount,
    migratedAccountsCount: migratedRecords.filter((r) => r.hasLegacyUnknownTimestamp).length,
    legacyDisplayNamesScrubbedCount,
    status: partialFailure ? 'partial' : 'completed',
  };
  await savePrivacyMigrationState(state);
  return { ran: true, state };
}

async function refreshLegacyAccountFromJira(accountId: string, now = new Date()): Promise<void> {
  const rec = await getPrivacyRegistryRecord(accountId);
  if (!rec || rec.status === 'closed') return;

  const lookup = await fetchJiraUserByAccountId(accountId, 'app');
  const nowIso = now.toISOString();

  if (lookup.verifiedIdentity) {
    const { failedLocations } = await applyDisplayNameUpdateAcrossStores(accountId, lookup.displayName, rec);
    if (failedLocations.length === 0) {
      rec.earliestRetrievedAt = minIsoTimestamp(rec.earliestRetrievedAt, nowIso) ?? nowIso;
      rec.hasLegacyUnknownTimestamp = false;
      rec.pendingAction = undefined;
      rec.failedLocations = [];
      rec.lastError = undefined;
      rec.status = 'active';
      rec.updatedAt = nowIso;
      await savePrivacyRegistryRecord(rec);
    } else {
      rec.failedLocations = failedLocations;
      rec.lastError = `Failed refreshing legacy displayName at ${failedLocations.length} store(s).`;
      rec.updatedAt = nowIso;
      await savePrivacyRegistryRecord(rec);
    }
    return;
  }

  if (lookup.statusCode === 404 || lookup.statusCode === 410) {
    // User cannot be resolved in Jira anymore: clear stale displayNames and mark closed if appropriate.
    const { failedLocations } = await applyDisplayNameUpdateAcrossStores(accountId, undefined, rec);
    rec.failedLocations = failedLocations;
    rec.lastError = lookup.identityNote;
    rec.updatedAt = nowIso;
    await savePrivacyRegistryRecord(rec);
  }
}

async function applyDisplayNameUpdateAcrossStores(
  accountId: string,
  newDisplayName: string | undefined,
  registryRecord?: PrivacyAccountRecord
): Promise<{ modifiedLocations: string[]; failedLocations: string[]; errors: string[] }> {
  const { globalAnalysisKeys, cwKeys, passportKeys } = await discoverAllPersonalDataKeys();
  const modifiedLocations: string[] = [];
  const failedLocations: string[] = [];
  const errors: string[] = [];

  const analysisKeys = Array.from(
    new Set([
      ...globalAnalysisKeys,
      ...(registryRecord?.locations.globalAnalyses.map((k) => `${GLOBAL_ANALYSIS_PREFIX}${k}`) ?? []),
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'analysis'),
      ...(registryRecord?.locations.tenantAnalyses.map(
        (ref) => `${CW_PREFIX}${ref.tenant}:analysis:${ref.issueKey}`
      ) ?? []),
    ])
  );

  for (const key of analysisKeys) {
    try {
      const analysis = await kvGetStrict<ImpactAnalysis>(key);
      if (!analysis || analysis.mode === 'demo') continue;
      const refreshed = refreshImpactAnalysisDisplayName(analysis, accountId, newDisplayName);
      if (refreshed.modified) {
        await kvSetStrict(key, refreshed.analysis);
        modifiedLocations.push(key);
      }
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  const allPassportKeys = Array.from(
    new Set([
      ...passportKeys,
      ...(registryRecord?.locations.tenantsWithPassports.map((t) => `${PASSPORT_PREFIX}${t}`) ?? []),
    ])
  );

  for (const key of allPassportKeys) {
    try {
      const passports = await kvGetStrict<ChangeReviewPassport[]>(key);
      if (!passports || passports.length === 0) continue;
      let changed = false;
      const next = passports.map((p) => {
        if (p.mode === 'demo') return p;
        const res = refreshPassportDisplayName(p, accountId, newDisplayName);
        if (res.modified) changed = true;
        return res.passport;
      });
      if (changed) {
        await kvSetStrict(key, next);
        modifiedLocations.push(key);
      }
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  const changeKeys = Array.from(
    new Set([
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'changes'),
      ...(registryRecord?.locations.tenantsWithChanges.map((t) => `${CW_PREFIX}${t}:changes`) ?? []),
    ])
  );

  for (const key of changeKeys) {
    try {
      const records = await kvGetStrict<ChangeWatchRecord[]>(key);
      if (!records || records.length === 0) continue;
      const oldNames = new Set<string>();
      for (const pKey of allPassportKeys) {
        const passports = (await kvGetStrict<ChangeReviewPassport[]>(pKey)) ?? [];
        for (const p of passports) collectKnownNamesFromPassport(p, accountId, oldNames);
      }
      if (oldNames.size === 0) continue;
      const refreshed = refreshChangeRecordsDisplayName(records, accountId, newDisplayName, oldNames);
      if (refreshed.modified) {
        await kvSetStrict(key, refreshed.records);
        modifiedLocations.push(key);
      }
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  return { modifiedLocations, failedLocations, errors };
}

/**
 * Handles Atlassian `status: 'updated'` by refreshing the user's displayName from Jira
 * (using `api.asApp()`), or clearing stale displayName values if the profile is 404.
 * Retains `pendingAction: 'updated'` on transient errors so the next cycle retries.
 */
export async function processUpdatedAccount(
  rawAccountId: string,
  options?: { now?: Date }
): Promise<{ resolved: boolean; error?: string }> {
  if (!isReportableAccountId(rawAccountId)) {
    return { resolved: true };
  }
  const accountId = normalizeRawAccountId(rawAccountId);
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();

  let record = await getPrivacyRegistryRecord(accountId);
  if (!record) {
    record = {
      accountId,
      earliestRetrievedAt: null,
      hasLegacyUnknownTimestamp: false,
      cyclePeriodDays: DEFAULT_REPORT_CYCLE_DAYS,
      status: 'updated',
      pendingAction: 'updated',
      failedLocations: [],
      dataCategories: ['account_identifier'],
      locations: emptyLocations(),
      updatedAt: nowIso,
    };
  } else {
    record.status = 'updated';
    record.pendingAction = 'updated';
    record.updatedAt = nowIso;
  }
  await savePrivacyRegistryRecord(record);

  const lookup = await fetchJiraUserByAccountId(accountId, 'app');

  if (!lookup.verifiedIdentity) {
    if (lookup.statusCode === 404 || lookup.statusCode === 410) {
      const { failedLocations, errors } = await applyDisplayNameUpdateAcrossStores(
        accountId,
        undefined,
        record
      );
      if (failedLocations.length === 0) {
        record.status = 'active';
        record.pendingAction = undefined;
        record.failedLocations = [];
        record.lastError = undefined;
        record.updatedAt = nowIso;
        await savePrivacyRegistryRecord(record);
        return { resolved: true };
      }
      record.failedLocations = failedLocations;
      record.lastError = errors.join('; ');
      record.updatedAt = nowIso;
      await savePrivacyRegistryRecord(record);
      return { resolved: false, error: record.lastError };
    }

    // Transient failure (429/5xx/network): keep pendingAction: 'updated' for retry.
    record.lastError = lookup.identityNote || 'Jira user lookup failed during account update refresh.';
    record.updatedAt = nowIso;
    await savePrivacyRegistryRecord(record);
    return { resolved: false, error: record.lastError };
  }

  const { failedLocations, errors } = await applyDisplayNameUpdateAcrossStores(
    accountId,
    lookup.displayName,
    record
  );

  if (failedLocations.length === 0) {
    record.status = 'active';
    record.pendingAction = undefined;
    record.failedLocations = [];
    record.lastError = undefined;
    record.earliestRetrievedAt = minIsoTimestamp(record.earliestRetrievedAt, nowIso) ?? nowIso;
    record.hasLegacyUnknownTimestamp = false;
    record.updatedAt = nowIso;
    await savePrivacyRegistryRecord(record);
    return { resolved: true };
  }

  record.status = 'updated';
  record.pendingAction = 'updated';
  record.failedLocations = failedLocations;
  record.lastError = errors.join('; ');
  record.updatedAt = nowIso;
  await savePrivacyRegistryRecord(record);
  return { resolved: false, error: record.lastError };
}

/**
 * Handles Atlassian `status: 'closed'` by erasing/anonymizing all persisted personal identifiers
 * and display names for the closed account across all KVS keys while preserving non-personal
 * engineering data. Never deletes the registry tracking record until all persisted locations succeed.
 */
export async function processClosedAccount(
  rawAccountId: string,
  options?: { now?: Date }
): Promise<{ completed: boolean; failedLocations: string[]; errors: string[] }> {
  if (!isReportableAccountId(rawAccountId)) {
    return { completed: true, failedLocations: [], errors: [] };
  }
  const accountId = normalizeRawAccountId(rawAccountId);
  const nowIso = (options?.now ?? new Date()).toISOString();

  let record = await getPrivacyRegistryRecord(accountId);
  if (!record) {
    record = {
      accountId,
      earliestRetrievedAt: null,
      hasLegacyUnknownTimestamp: false,
      cyclePeriodDays: DEFAULT_REPORT_CYCLE_DAYS,
      status: 'closed',
      pendingAction: 'closed',
      failedLocations: [],
      dataCategories: ['account_identifier'],
      locations: emptyLocations(),
      updatedAt: nowIso,
    };
  } else {
    record.status = 'closed';
    record.pendingAction = 'closed';
    record.updatedAt = nowIso;
  }
  await savePrivacyRegistryRecord(record);

  const { globalAnalysisKeys, cwKeys, passportKeys } = await discoverAllPersonalDataKeys();

  const analysisKeys = Array.from(
    new Set([
      ...globalAnalysisKeys,
      ...record.locations.globalAnalyses.map((k) => `${GLOBAL_ANALYSIS_PREFIX}${k}`),
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'analysis'),
      ...record.locations.tenantAnalyses.map(
        (ref) => `${CW_PREFIX}${ref.tenant}:analysis:${ref.issueKey}`
      ),
    ])
  );
  const allPassportKeys = Array.from(
    new Set([
      ...passportKeys,
      ...record.locations.tenantsWithPassports.map((t) => `${PASSPORT_PREFIX}${t}`),
    ])
  );
  const watchKeys = Array.from(
    new Set([
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'watches'),
      ...record.locations.tenantsWithWatches.map((t) => `${CW_PREFIX}${t}:watches`),
    ])
  );
  const changeKeys = Array.from(
    new Set([
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'changes'),
      ...record.locations.tenantsWithChanges.map((t) => `${CW_PREFIX}${t}:changes`),
    ])
  );
  const notificationKeys = Array.from(
    new Set([
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'notifications'),
      ...record.locations.tenantsWithNotifications.map((t) => `${CW_PREFIX}${t}:notifications`),
    ])
  );
  const monitoringKeys = Array.from(
    new Set([
      ...cwKeys.filter((k) => parseCwTenantFromKey(k)?.kind === 'monitoring'),
      ...record.locations.tenantsWithMonitoring.map((t) => `${CW_PREFIX}${t}:monitoring`),
    ])
  );

  // First pass: collect all known display names associated with this accountId across stores
  // so embedded text mentions (evidence summaries, notifications, audit comments) are also scrubbed.
  const knownNames = new Set<string>();
  const cachedAnalyses = new Map<string, ImpactAnalysis>();
  for (const key of analysisKeys) {
    try {
      const analysis = await kvGetStrict<ImpactAnalysis>(key);
      if (analysis && analysis.mode !== 'demo') {
        cachedAnalyses.set(key, analysis);
        collectKnownNamesFromImpactAnalysis(analysis, accountId, knownNames);
      }
    } catch {
      // Write loop below will record exact location failure.
    }
  }

  const cachedPassports = new Map<string, ChangeReviewPassport[]>();
  for (const key of allPassportKeys) {
    try {
      const passports = await kvGetStrict<ChangeReviewPassport[]>(key);
      if (passports) {
        cachedPassports.set(key, passports);
        for (const p of passports) {
          if (p.mode !== 'demo') {
            collectKnownNamesFromPassport(p, accountId, knownNames);
          }
        }
      }
    } catch {
      // Write loop below will record exact location failure.
    }
  }

  const failedLocations: string[] = [];
  const errors: string[] = [];

  // 1. Scrub ImpactAnalyses (global + tenant)
  for (const key of analysisKeys) {
    try {
      const analysis = cachedAnalyses.get(key) ?? (await kvGetStrict<ImpactAnalysis>(key));
      if (!analysis || analysis.mode === 'demo') {
        pruneLocationFromRecord(record, key);
        continue;
      }
      const res = scrubImpactAnalysisForClosedAccount(analysis, accountId, knownNames);
      if (res.modified) {
        await kvSetStrict(key, res.analysis);
      }
      if (impactAnalysisContainsAccount(res.analysis, accountId)) {
        failedLocations.push(key);
        errors.push(`${key}: verification still found closed accountId after scrub`);
      } else {
        pruneLocationFromRecord(record, key);
      }
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 2. Scrub Change Review Passports
  for (const key of allPassportKeys) {
    try {
      const passports = cachedPassports.get(key) ?? (await kvGetStrict<ChangeReviewPassport[]>(key));
      if (!passports || passports.length === 0) {
        pruneLocationFromRecord(record, key);
        continue;
      }
      let modified = false;
      const next = passports.map((p) => {
        if (p.mode === 'demo') return p;
        const res = scrubPassportForClosedAccount(p, accountId, knownNames);
        if (res.modified) modified = true;
        return res.passport;
      });
      if (modified) {
        await kvSetStrict(key, next);
      }
      if (next.some((p) => p.mode !== 'demo' && passportContainsAccount(p, accountId))) {
        failedLocations.push(key);
        errors.push(`${key}: verification still found closed accountId in passports after scrub`);
      } else {
        pruneLocationFromRecord(record, key);
      }
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 3. Scrub Watch Subscriptions
  for (const key of watchKeys) {
    try {
      const watches = await kvGetStrict<WatchSubscription[]>(key);
      if (!watches || watches.length === 0) {
        pruneLocationFromRecord(record, key);
        continue;
      }
      const res = scrubWatchesForClosedAccount(watches, accountId);
      if (res.modified) {
        await kvSetStrict(key, res.watches);
      }
      pruneLocationFromRecord(record, key);
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 4. Scrub Change Watch Records
  for (const key of changeKeys) {
    try {
      const records = await kvGetStrict<ChangeWatchRecord[]>(key);
      if (!records || records.length === 0) {
        pruneLocationFromRecord(record, key);
        continue;
      }
      const res = scrubChangeRecordsForClosedAccount(records, accountId, knownNames);
      if (res.modified) {
        await kvSetStrict(key, res.records);
      }
      pruneLocationFromRecord(record, key);
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 5. Scrub Change Watch Notifications
  for (const key of notificationKeys) {
    try {
      const notifications = await kvGetStrict<ChangeWatchNotification[]>(key);
      if (!notifications || notifications.length === 0) {
        pruneLocationFromRecord(record, key);
        continue;
      }
      const res = scrubNotificationsForClosedAccount(notifications, accountId, knownNames);
      if (res.modified) {
        await kvSetStrict(key, res.notifications);
      }
      pruneLocationFromRecord(record, key);
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 6. Scrub Monitoring Events
  for (const key of monitoringKeys) {
    try {
      const events = await kvGetStrict<MonitoringActivityEvent[]>(key);
      if (!events || events.length === 0) {
        pruneLocationFromRecord(record, key);
        continue;
      }
      const res = scrubMonitoringForClosedAccount(events, accountId);
      if (res.modified) {
        await kvSetStrict(key, res.events);
      }
      pruneLocationFromRecord(record, key);
    } catch (err) {
      failedLocations.push(key);
      errors.push(`${key}: ${safeErrorText(err)}`);
    }
  }

  // 7. Scrub Global Activity Log
  try {
    const activity = await kvGetStrict<ActivityEvent[]>(ACTIVITY_KEY);
    if (activity && activity.length > 0) {
      const res = scrubActivityForClosedAccount(activity, accountId);
      if (res.modified) {
        await kvSetStrict(ACTIVITY_KEY, res.events);
      }
    }
    pruneLocationFromRecord(record, ACTIVITY_KEY);
  } catch (err) {
    failedLocations.push(ACTIVITY_KEY);
    errors.push(`${ACTIVITY_KEY}: ${safeErrorText(err)}`);
  }

  // Delete registry entry ONLY after every store write & verification passes cleanly.
  if (failedLocations.length === 0) {
    try {
      await deletePrivacyRegistryRecord(accountId);
      return { completed: true, failedLocations: [], errors: [] };
    } catch (err) {
      failedLocations.push(privacyAccountKey(accountId));
      errors.push(`${privacyAccountKey(accountId)}: ${safeErrorText(err)}`);
    }
  }

  record.status = 'closed';
  record.pendingAction = 'closed';
  record.failedLocations = failedLocations;
  record.lastError = errors.join('; ');
  record.updatedAt = nowIso;
  try {
    await savePrivacyRegistryRecord(record);
  } catch {
    // Best-effort checkpoint persistence on partial failure
  }

  return { completed: false, failedLocations, errors };
}

async function reportBatchWithRetry(
  batch: Array<{ accountId: string; updatedAt: string }>,
  maxRetries: number,
  retryDelayMs: number
): Promise<Array<{ accountId: string; status: 'updated' | 'closed' }>> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    try {
      const updates = await privacy.reportPersonalData(batch);
      return Array.isArray(updates) ? updates : [];
    } catch (err) {
      lastError = err;
      attempt += 1;
      if (attempt > maxRetries) break;
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(safeErrorText(lastError));
}

export interface PrivacyReportingOptions {
  now?: Date;
  cyclePeriodDays?: number;
  forceReport?: boolean;
  maxRetries?: number;
  retryDelayMs?: number;
  verifyLegacyAccounts?: boolean;
}

/**
 * Scheduled Personal Data Compliance cycle:
 * 1. Migrates any legacy records predating the privacy registry (without inventing timestamps).
 * 2. Retries any pending `closed` or `updated` remediation actions from prior partial failures.
 * 3. Queries due reportable accounts, deduplicates, chunks sequentially in batches of <= 90,
 *    calls Atlassian's `privacy.reportPersonalData()`, and checkpoints per batch so failed
 *    batches are never marked reported.
 * 4. Executes `updated` refresh and `closed` erasure/anonymization for returned updates.
 */
export async function runPrivacyReportingCycle(
  options?: PrivacyReportingOptions
): Promise<PrivacyReportRunSummary> {
  const now = options?.now ?? new Date();
  const startedAt = now.toISOString();
  const nowMs = now.getTime();
  const cyclePeriodDays = Math.max(1, options?.cyclePeriodDays ?? DEFAULT_REPORT_CYCLE_DAYS);
  const maxRetries = Math.max(0, options?.maxRetries ?? 2);
  const retryDelayMs = Math.max(0, options?.retryDelayMs ?? 150);
  const runId = `prun-${nowMs}-${Math.random().toString(36).slice(2, 8)}`;

  const errors: string[] = [];
  const updatedAccountsHandled: string[] = [];
  const closedAccountsHandled: string[] = [];
  const pendingRetryAccounts: string[] = [];

  // 1. Legacy migration (idempotent)
  const migration = await migrateLegacyPersonalData({
    now,
    verifyLegacyAccounts: options?.verifyLegacyAccounts ?? true,
  });

  // 2. Retry pending 'closed' / 'updated' actions before reporting
  const initialRecords = await listPrivacyRegistryRecords();
  for (const rec of initialRecords) {
    if (rec.pendingAction === 'closed' || rec.status === 'closed') {
      const res = await processClosedAccount(rec.accountId, { now });
      if (res.completed) {
        closedAccountsHandled.push(rec.accountId);
      } else {
        pendingRetryAccounts.push(rec.accountId);
        errors.push(...res.errors);
      }
    } else if (rec.pendingAction === 'updated' || rec.status === 'updated') {
      const res = await processUpdatedAccount(rec.accountId, { now });
      if (res.resolved) {
        updatedAccountsHandled.push(rec.accountId);
      } else {
        pendingRetryAccounts.push(rec.accountId);
        if (res.error) errors.push(`${rec.accountId}: ${res.error}`);
      }
    }
  }

  // 3. Collect due reportable accounts (deduplicated)
  const currentRecords = await listPrivacyRegistryRecords();
  const dueMap = new Map<
    string,
    { record: PrivacyAccountRecord; updatedAt: string }
  >();

  for (const rec of currentRecords) {
    if (!isReportableAccountId(rec.accountId)) continue;
    if (rec.status === 'closed' || rec.pendingAction === 'closed') continue;

    // Determine truthful timestamp: prefer earliestRetrievedAt; fallback only to real legacy record timestamp.
    const effectiveUpdatedAt = isValidIsoTimestamp(rec.earliestRetrievedAt)
      ? rec.earliestRetrievedAt
      : isValidIsoTimestamp(rec.legacyEarliestRecordTimestamp)
        ? rec.legacyEarliestRecordTimestamp
        : null;

    if (!effectiveUpdatedAt) {
      // Never invent a timestamp for legacy records lacking any real date.
      pendingRetryAccounts.push(rec.accountId);
      errors.push(
        `${rec.accountId}: deferred reporting because no actual retrieval or record timestamp exists.`
      );
      continue;
    }

    const isDue =
      Boolean(options?.forceReport) ||
      !rec.lastReportedAt ||
      !rec.nextReportEligibleAt ||
      Date.parse(rec.nextReportEligibleAt) <= nowMs;

    if (!isDue) continue;

    const existing = dueMap.get(rec.accountId);
    if (!existing) {
      dueMap.set(rec.accountId, { record: rec, updatedAt: effectiveUpdatedAt });
    } else {
      const earliest = minIsoTimestamp(existing.updatedAt, effectiveUpdatedAt) ?? effectiveUpdatedAt;
      dueMap.set(rec.accountId, { record: existing.record, updatedAt: earliest });
    }
  }

  const dueEntries = Array.from(dueMap.values()).sort((a, b) =>
    a.record.accountId.localeCompare(b.record.accountId)
  );

  let pendingQueue = dueEntries.map((d) => d.record.accountId);
  let reportedAccountsCount = 0;
  let batchesAttempted = 0;
  let batchesSucceeded = 0;
  let failedBatchCount = 0;

  const checkpoint: PrivacyReportCheckpoint = {
    runId,
    startedAt,
    status: 'in_progress',
    cyclePeriodDays,
    totalEligibleAccounts: dueEntries.length,
    reportedAccountsCount: 0,
    failedBatchCount: 0,
    pendingAccountsQueue: [...pendingQueue],
  };
  await savePrivacyReportCheckpoint(checkpoint);

  const returnedUpdates = new Map<string, 'updated' | 'closed'>();

  // 4. Sequential batches of <= 90 (so partial batch failure never marks later batches reported)
  for (let i = 0; i < dueEntries.length; i += PRIVACY_REPORT_BATCH_SIZE) {
    const chunk = dueEntries.slice(i, i + PRIVACY_REPORT_BATCH_SIZE);
    const payload = chunk.map((entry) => ({
      accountId: entry.record.accountId,
      updatedAt: entry.updatedAt,
    }));
    batchesAttempted += 1;

    try {
      const updates = await reportBatchWithRetry(payload, maxRetries, retryDelayMs);
      batchesSucceeded += 1;

      const reportIso = now.toISOString();
      const nextEligibleIso = addDaysIso(now, cyclePeriodDays);

      for (const entry of chunk) {
        const rec = entry.record;
        rec.lastReportedAt = reportIso;
        rec.lastReportAttemptAt = reportIso;
        rec.cyclePeriodDays = cyclePeriodDays;
        rec.nextReportEligibleAt = nextEligibleIso;
        rec.lastError = undefined;
        rec.updatedAt = reportIso;
        await savePrivacyRegistryRecord(rec);
      }

      for (const upd of updates) {
        if (!isReportableAccountId(upd?.accountId)) continue;
        const cleanId = normalizeRawAccountId(upd.accountId);
        if (upd.status === 'closed') {
          returnedUpdates.set(cleanId, 'closed');
        } else if (upd.status === 'updated' && returnedUpdates.get(cleanId) !== 'closed') {
          returnedUpdates.set(cleanId, 'updated');
        }
      }

      reportedAccountsCount += chunk.length;
      const chunkIds = new Set(chunk.map((c) => c.record.accountId));
      pendingQueue = pendingQueue.filter((id) => !chunkIds.has(id));

      checkpoint.reportedAccountsCount = reportedAccountsCount;
      checkpoint.pendingAccountsQueue = [...pendingQueue];
      await savePrivacyReportCheckpoint(checkpoint);
    } catch (err) {
      failedBatchCount += 1;
      const errMsg = safeErrorText(err);
      errors.push(`Batch ${batchesAttempted} failed: ${errMsg}`);

      const attemptIso = now.toISOString();
      for (const entry of chunk) {
        const rec = entry.record;
        rec.lastReportAttemptAt = attemptIso;
        rec.lastError = errMsg;
        rec.updatedAt = attemptIso;
        await savePrivacyRegistryRecord(rec);
        if (!pendingRetryAccounts.includes(rec.accountId)) {
          pendingRetryAccounts.push(rec.accountId);
        }
      }

      checkpoint.failedBatchCount = failedBatchCount;
      checkpoint.lastError = errMsg;
      checkpoint.status = 'partial_failure';
      await savePrivacyReportCheckpoint(checkpoint);
      // Stop processing remaining batches after unrecovered API failure to preserve queue & quota.
      break;
    }
  }

  // Mark remaining unattempted queue accounts as pending retry
  for (const id of pendingQueue) {
    if (!pendingRetryAccounts.includes(id)) {
      pendingRetryAccounts.push(id);
    }
  }

  // 5. Execute account updates/closures returned by privacy.reportPersonalData()
  for (const [accountId, status] of returnedUpdates.entries()) {
    if (status === 'closed') {
      const res = await processClosedAccount(accountId, { now });
      if (res.completed) {
        if (!closedAccountsHandled.includes(accountId)) {
          closedAccountsHandled.push(accountId);
        }
      } else {
        if (!pendingRetryAccounts.includes(accountId)) {
          pendingRetryAccounts.push(accountId);
        }
        errors.push(...res.errors);
      }
    } else if (status === 'updated') {
      const res = await processUpdatedAccount(accountId, { now });
      if (res.resolved) {
        if (!updatedAccountsHandled.includes(accountId)) {
          updatedAccountsHandled.push(accountId);
        }
      } else {
        if (!pendingRetryAccounts.includes(accountId)) {
          pendingRetryAccounts.push(accountId);
        }
        if (res.error) errors.push(`${accountId}: ${res.error}`);
      }
    }
  }

  const completedAt = new Date().toISOString();
  checkpoint.completedAt = completedAt;
  checkpoint.status =
    failedBatchCount === 0 && pendingRetryAccounts.length === 0 ? 'completed' : 'partial_failure';
  await savePrivacyReportCheckpoint(checkpoint);

  return {
    runId,
    startedAt,
    completedAt,
    migratedLegacyAccounts: migration.state.migratedAccountsCount,
    eligibleAccountsCount: dueEntries.length,
    reportedAccountsCount,
    batchesAttempted,
    batchesSucceeded,
    updatedAccountsHandled,
    closedAccountsHandled,
    pendingRetryAccounts,
    errors,
  };
}

/**
 * Official Forge `preUninstall` cleanup handler.
 * Idempotent, safe for partial execution within Forge's 55-second non-user-context limit,
 * deleting all RippleMap personal data and tenant storage keys in PII-first order.
 */
export async function handlePreUninstallCleanup(
  _event?: unknown,
  context?: { cloudId?: string; installContext?: string },
  options?: { timeBudgetMs?: number }
): Promise<UninstallCleanupSummary> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();
  const budgetMs = Math.max(0, options?.timeBudgetMs ?? PRE_UNINSTALL_TIME_BUDGET_MS);
  const cloudId = context?.cloudId || context?.installContext;

  let deletedKeysCount = 0;
  const failedKeys: string[] = [];
  let timedOutEarly = false;

  const piiFirstPrefixes = [
    PRIVACY_KEY_PREFIX,
    PASSPORT_PREFIX,
    CW_PREFIX,
    GLOBAL_ANALYSIS_PREFIX,
  ];
  const singleKeys = [
    PRIVACY_CHECKPOINT_KEY,
    PRIVACY_MIGRATION_KEY,
    ACTIVITY_KEY,
    HISTORY_KEY,
    WHATIF_KEY,
    SETTINGS_KEY,
  ];

  for (const prefix of piiFirstPrefixes) {
    if (Date.now() - startedMs >= budgetMs) {
      timedOutEarly = true;
      break;
    }
    const keys = await kvQueryKeysByPrefix(prefix, { pageSize: 50, maxPages: 500 });
    for (let i = 0; i < keys.length; i += 25) {
      if (Date.now() - startedMs >= budgetMs) {
        timedOutEarly = true;
        break;
      }
      const chunk = keys.slice(i, i + 25);
      const res = await kvBatchDeleteStrict(chunk);
      deletedKeysCount += res.deleted.length;
      failedKeys.push(...res.failed);
    }
    if (timedOutEarly) break;
  }

  if (!timedOutEarly && Date.now() - startedMs < budgetMs) {
    const existingSingleKeys: string[] = [];
    for (const key of singleKeys) {
      const val = await kvGetStrict(key);
      if (val !== undefined) existingSingleKeys.push(key);
    }
    if (existingSingleKeys.length > 0) {
      const res = await kvBatchDeleteStrict(existingSingleKeys);
      deletedKeysCount += res.deleted.length;
      failedKeys.push(...res.failed);
    }
  } else if (!timedOutEarly) {
    timedOutEarly = true;
  }

  return {
    cloudId,
    startedAt,
    completedAt: new Date().toISOString(),
    deletedKeysCount,
    failedKeys,
    timedOutEarly,
    completed: !timedOutEarly && failedKeys.length === 0,
  };
}

export {
  DEFAULT_REPORT_CYCLE_DAYS,
  PRIVACY_CHECKPOINT_KEY,
  PRIVACY_KEY_PREFIX,
  PRIVACY_MIGRATION_KEY,
  kvDeleteStrict,
};
