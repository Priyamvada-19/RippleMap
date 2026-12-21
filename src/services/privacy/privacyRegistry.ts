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
  PrivacyRegistryLocations,
  PrivacyReportCheckpoint,
  WatchSubscription,
} from '../../models/index';
import {
  kvDeleteStrict,
  kvGetStrict,
  kvQueryKeysByPrefix,
  kvSetStrict,
} from '../../storage/kvsClient';
import {
  extractAccountsFromChangeRecord,
  extractAccountsFromImpactAnalysis,
  extractAccountsFromPassport,
  isReportableAccountId,
  isValidIsoTimestamp,
  minIsoTimestamp,
  normalizeRawAccountId,
} from './privacyScrubber';

export const PRIVACY_KEY_PREFIX = 'ripplemap:privacy:acct:';
export const PRIVACY_CHECKPOINT_KEY = 'ripplemap:privacy:checkpoint';
export const PRIVACY_MIGRATION_KEY = 'ripplemap:privacy:migration:v1';
export const DEFAULT_REPORT_CYCLE_DAYS = 7;

export function privacyAccountKey(accountId: string): string {
  return `${PRIVACY_KEY_PREFIX}${encodeURIComponent(accountId)}`;
}

export function emptyLocations(): PrivacyRegistryLocations {
  return {
    globalAnalyses: [],
    tenantAnalyses: [],
    tenantsWithWatches: [],
    tenantsWithChanges: [],
    tenantsWithNotifications: [],
    tenantsWithMonitoring: [],
    tenantsWithPassports: [],
    inActivityLog: false,
  };
}

export interface PrivacyLocationDelta {
  globalAnalysisIssueKey?: string;
  tenantAnalysis?: { tenant: string; issueKey: string };
  tenantWatches?: string;
  tenantChanges?: string;
  tenantNotifications?: string;
  tenantMonitoring?: string;
  tenantPassports?: string;
  inActivityLog?: boolean;
}

function mergeLocations(
  current: PrivacyRegistryLocations,
  delta?: PrivacyLocationDelta
): PrivacyRegistryLocations {
  if (!delta) return current;

  const next: PrivacyRegistryLocations = {
    globalAnalyses: [...current.globalAnalyses],
    tenantAnalyses: [...current.tenantAnalyses],
    tenantsWithWatches: [...current.tenantsWithWatches],
    tenantsWithChanges: [...current.tenantsWithChanges],
    tenantsWithNotifications: [...current.tenantsWithNotifications],
    tenantsWithMonitoring: [...current.tenantsWithMonitoring],
    tenantsWithPassports: [...current.tenantsWithPassports],
    inActivityLog: current.inActivityLog || Boolean(delta.inActivityLog),
  };

  if (delta.globalAnalysisIssueKey && !next.globalAnalyses.includes(delta.globalAnalysisIssueKey)) {
    next.globalAnalyses.push(delta.globalAnalysisIssueKey);
  }
  if (
    delta.tenantAnalysis &&
    !next.tenantAnalyses.some(
      (t) =>
        t.tenant === delta.tenantAnalysis!.tenant && t.issueKey === delta.tenantAnalysis!.issueKey
    )
  ) {
    next.tenantAnalyses.push(delta.tenantAnalysis);
  }
  if (delta.tenantWatches && !next.tenantsWithWatches.includes(delta.tenantWatches)) {
    next.tenantsWithWatches.push(delta.tenantWatches);
  }
  if (delta.tenantChanges && !next.tenantsWithChanges.includes(delta.tenantChanges)) {
    next.tenantsWithChanges.push(delta.tenantChanges);
  }
  if (delta.tenantNotifications && !next.tenantsWithNotifications.includes(delta.tenantNotifications)) {
    next.tenantsWithNotifications.push(delta.tenantNotifications);
  }
  if (delta.tenantMonitoring && !next.tenantsWithMonitoring.includes(delta.tenantMonitoring)) {
    next.tenantsWithMonitoring.push(delta.tenantMonitoring);
  }
  if (delta.tenantPassports && !next.tenantsWithPassports.includes(delta.tenantPassports)) {
    next.tenantsWithPassports.push(delta.tenantPassports);
  }

  return next;
}

export async function getPrivacyRegistryRecord(
  accountId: string
): Promise<PrivacyAccountRecord | undefined> {
  if (!isReportableAccountId(accountId)) return undefined;
  return kvGetStrict<PrivacyAccountRecord>(privacyAccountKey(normalizeRawAccountId(accountId)));
}

export async function savePrivacyRegistryRecord(record: PrivacyAccountRecord): Promise<void> {
  await kvSetStrict(privacyAccountKey(record.accountId), record);
}

export async function deletePrivacyRegistryRecord(accountId: string): Promise<void> {
  if (!isReportableAccountId(accountId)) return;
  await kvDeleteStrict(privacyAccountKey(normalizeRawAccountId(accountId)));
}

export async function listPrivacyRegistryRecords(): Promise<PrivacyAccountRecord[]> {
  const keys = await kvQueryKeysByPrefix(PRIVACY_KEY_PREFIX, { pageSize: 50, maxPages: 400 });
  const records: PrivacyAccountRecord[] = [];
  for (const key of keys) {
    const rec = await kvGetStrict<PrivacyAccountRecord>(key);
    if (rec && isReportableAccountId(rec.accountId)) {
      records.push(rec);
    }
  }
  return records;
}

export async function getPrivacyReportCheckpoint(): Promise<PrivacyReportCheckpoint | undefined> {
  return kvGetStrict<PrivacyReportCheckpoint>(PRIVACY_CHECKPOINT_KEY);
}

export async function savePrivacyReportCheckpoint(
  checkpoint: PrivacyReportCheckpoint
): Promise<void> {
  await kvSetStrict(PRIVACY_CHECKPOINT_KEY, checkpoint);
}

export async function getPrivacyMigrationState(): Promise<PrivacyMigrationState | undefined> {
  return kvGetStrict<PrivacyMigrationState>(PRIVACY_MIGRATION_KEY);
}

export async function savePrivacyMigrationState(state: PrivacyMigrationState): Promise<void> {
  await kvSetStrict(PRIVACY_MIGRATION_KEY, state);
}

export interface RegisterAccountOccurrenceInput {
  accountId: string;
  retrievedAt?: string | null;
  legacyRecordTimestamp?: string;
  isLegacy?: boolean;
  categories: PrivacyDataCategory[];
  locationDelta?: PrivacyLocationDelta;
}

export async function registerPersonalDataOccurrences(
  inputs: RegisterAccountOccurrenceInput[]
): Promise<PrivacyAccountRecord[]> {
  // Deduplicate and merge in-memory first so each account requires at most 1 read + 1 write.
  const grouped = new Map<
    string,
    {
      accountId: string;
      earliestNewRetrievedAt: string | null;
      legacyRecordTimestamp?: string;
      hasLegacy: boolean;
      categories: Set<PrivacyDataCategory>;
      deltas: PrivacyLocationDelta[];
    }
  >();

  for (const item of inputs) {
    if (!isReportableAccountId(item.accountId)) continue;
    const accountId = normalizeRawAccountId(item.accountId);
    const validRetrieved =
      !item.isLegacy && isValidIsoTimestamp(item.retrievedAt) ? item.retrievedAt : null;
    const validLegacyTs = isValidIsoTimestamp(item.legacyRecordTimestamp)
      ? item.legacyRecordTimestamp
      : undefined;

    let entry = grouped.get(accountId);
    if (!entry) {
      entry = {
        accountId,
        earliestNewRetrievedAt: validRetrieved,
        legacyRecordTimestamp: validLegacyTs,
        hasLegacy: Boolean(item.isLegacy),
        categories: new Set(item.categories),
        deltas: item.locationDelta ? [item.locationDelta] : [],
      };
      grouped.set(accountId, entry);
    } else {
      entry.earliestNewRetrievedAt = minIsoTimestamp(entry.earliestNewRetrievedAt, validRetrieved);
      if (validLegacyTs) {
        entry.legacyRecordTimestamp =
          minIsoTimestamp(entry.legacyRecordTimestamp, validLegacyTs) ?? validLegacyTs;
      }
      if (item.isLegacy) entry.hasLegacy = true;
      for (const cat of item.categories) entry.categories.add(cat);
      if (item.locationDelta) entry.deltas.push(item.locationDelta);
    }
  }

  const saved: PrivacyAccountRecord[] = [];
  const nowIso = new Date().toISOString();

  for (const entry of grouped.values()) {
    const existing = await getPrivacyRegistryRecord(entry.accountId);

    let mergedLocations = existing ? existing.locations : emptyLocations();
    for (const delta of entry.deltas) {
      mergedLocations = mergeLocations(mergedLocations, delta);
    }

    const categories = Array.from(
      new Set<PrivacyDataCategory>([
        ...(existing?.dataCategories ?? []),
        ...Array.from(entry.categories),
      ])
    );

    const hasLegacyUnknownTimestamp =
      Boolean(existing?.hasLegacyUnknownTimestamp) ||
      (entry.hasLegacy && !existing?.earliestRetrievedAt);

    // Maintain the earliest known real retrieval timestamp; never invent historical timestamps.
    const earliestRetrievedAt = existing
      ? minIsoTimestamp(existing.earliestRetrievedAt, entry.earliestNewRetrievedAt)
      : entry.earliestNewRetrievedAt;

    const legacyEarliestRecordTimestamp =
      minIsoTimestamp(existing?.legacyEarliestRecordTimestamp, entry.legacyRecordTimestamp) ??
      undefined;

    const nextRecord: PrivacyAccountRecord = {
      accountId: entry.accountId,
      earliestRetrievedAt,
      hasLegacyUnknownTimestamp,
      legacyEarliestRecordTimestamp,
      lastReportedAt: existing?.lastReportedAt,
      lastReportAttemptAt: existing?.lastReportAttemptAt,
      cyclePeriodDays: existing?.cyclePeriodDays ?? DEFAULT_REPORT_CYCLE_DAYS,
      nextReportEligibleAt: existing?.nextReportEligibleAt,
      status: existing?.status ?? 'active',
      pendingAction:
        existing?.pendingAction ??
        (hasLegacyUnknownTimestamp && !earliestRetrievedAt ? 'legacy_verify' : undefined),
      failedLocations: existing?.failedLocations ?? [],
      lastError: existing?.lastError,
      dataCategories: categories,
      locations: mergedLocations,
      updatedAt: nowIso,
    };

    await savePrivacyRegistryRecord(nextRecord);
    saved.push(nextRecord);
  }

  return saved;
}

export async function registerAnalysisPersonalData(
  analysis: ImpactAnalysis,
  scope: { kind: 'global' } | { kind: 'tenant'; tenant: string }
): Promise<void> {
  if (!analysis || analysis.mode === 'demo') return;
  const occurrences = extractAccountsFromImpactAnalysis(analysis, analysis.analyzedAt);
  if (occurrences.length === 0) return;

  const locationDelta: PrivacyLocationDelta =
    scope.kind === 'global'
      ? { globalAnalysisIssueKey: analysis.rootIssue.key.toUpperCase() }
      : {
          tenantAnalysis: {
            tenant: scope.tenant,
            issueKey: analysis.rootIssue.key.toUpperCase(),
          },
        };

  await registerPersonalDataOccurrences(
    occurrences.map((occ) => ({
      accountId: occ.accountId,
      retrievedAt: occ.timestamp ?? analysis.analyzedAt,
      categories: occ.categories,
      locationDelta,
    }))
  );
}

export async function registerActivityEventPersonalData(event: ActivityEvent): Promise<void> {
  if (!event || event.mode === 'demo' || !isReportableAccountId(event.actor)) return;
  await registerPersonalDataOccurrences([
    {
      accountId: event.actor,
      retrievedAt: isValidIsoTimestamp(event.timestamp) ? event.timestamp : undefined,
      categories: ['account_identifier', 'activity_actor'],
      locationDelta: { inActivityLog: true },
    },
  ]);
}

export async function registerWatchesPersonalData(
  tenant: string,
  watches: WatchSubscription[]
): Promise<void> {
  const inputs: RegisterAccountOccurrenceInput[] = [];
  for (const watch of watches) {
    if (watch.mode === 'demo' || !isReportableAccountId(watch.ownerAccountId)) continue;
    inputs.push({
      accountId: watch.ownerAccountId,
      retrievedAt: isValidIsoTimestamp(watch.createdAt) ? watch.createdAt : undefined,
      categories: ['account_identifier', 'watch_subscription'],
      locationDelta: { tenantWatches: tenant },
    });
  }
  if (inputs.length > 0) {
    await registerPersonalDataOccurrences(inputs);
  }
}

export async function registerChangeRecordPersonalData(
  tenant: string,
  record: ChangeWatchRecord
): Promise<void> {
  if (!record || record.mode === 'demo') return;
  const occurrences = extractAccountsFromChangeRecord(record);
  if (occurrences.length === 0) return;

  await registerPersonalDataOccurrences(
    occurrences.map((occ) => ({
      accountId: occ.accountId,
      retrievedAt: occ.timestamp,
      categories: occ.categories,
      locationDelta: { tenantChanges: tenant },
    }))
  );
}

export async function registerNotificationsPersonalData(
  tenant: string,
  notifications: ChangeWatchNotification[]
): Promise<void> {
  const inputs: RegisterAccountOccurrenceInput[] = [];
  for (const n of notifications) {
    if (n.mode === 'demo' || !isReportableAccountId(n.recipientAccountId)) continue;
    inputs.push({
      accountId: n.recipientAccountId,
      retrievedAt: isValidIsoTimestamp(n.createdAt) ? n.createdAt : undefined,
      categories: ['account_identifier', 'notification_recipient'],
      locationDelta: { tenantNotifications: tenant },
    });
  }
  if (inputs.length > 0) {
    await registerPersonalDataOccurrences(inputs);
  }
}

export async function registerMonitoringEventPersonalData(
  tenant: string,
  event: MonitoringActivityEvent
): Promise<void> {
  if (!event || event.mode === 'demo') return;
  const inputs: RegisterAccountOccurrenceInput[] = [];
  for (const watcherId of event.watcherAccountIds ?? []) {
    if (!isReportableAccountId(watcherId)) continue;
    inputs.push({
      accountId: watcherId,
      retrievedAt: isValidIsoTimestamp(event.timestamp) ? event.timestamp : undefined,
      categories: ['account_identifier', 'monitoring_watcher'],
      locationDelta: { tenantMonitoring: tenant },
    });
  }
  if (inputs.length > 0) {
    await registerPersonalDataOccurrences(inputs);
  }
}

export async function registerPassportPersonalData(
  tenant: string,
  passport: ChangeReviewPassport
): Promise<void> {
  if (!passport || passport.mode === 'demo') return;
  const occurrences = extractAccountsFromPassport(passport);
  if (occurrences.length === 0) return;

  await registerPersonalDataOccurrences(
    occurrences.map((occ) => ({
      accountId: occ.accountId,
      retrievedAt: occ.timestamp,
      categories: occ.categories,
      locationDelta: { tenantPassports: tenant },
    }))
  );
}

export async function removeCachedAnalysisRefFromRegistry(
  scope: { kind: 'global'; issueKey: string } | { kind: 'tenant'; tenant: string; issueKey: string }
): Promise<void> {
  const records = await listPrivacyRegistryRecords();
  for (const rec of records) {
    let changed = false;
    if (scope.kind === 'global') {
      const nextGlobal = rec.locations.globalAnalyses.filter((k) => k !== scope.issueKey);
      if (nextGlobal.length !== rec.locations.globalAnalyses.length) {
        rec.locations.globalAnalyses = nextGlobal;
        changed = true;
      }
    } else {
      const nextTenant = rec.locations.tenantAnalyses.filter(
        (ref) => !(ref.tenant === scope.tenant && ref.issueKey === scope.issueKey)
      );
      if (nextTenant.length !== rec.locations.tenantAnalyses.length) {
        rec.locations.tenantAnalyses = nextTenant;
        changed = true;
      }
    }
    if (changed) {
      rec.updatedAt = new Date().toISOString();
      await savePrivacyRegistryRecord(rec);
    }
  }
}
