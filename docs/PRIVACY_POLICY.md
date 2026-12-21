# RippleMap Personal Data & Forge Privacy Compliance Policy

This document describes how **RippleMap** handles Atlassian user personal data in compliance with [Atlassian's Forge User Privacy Guidelines](https://developer.atlassian.com/platform/forge/user-privacy-guidelines/), [Forge Privacy API](https://developer.atlassian.com/platform/forge/runtime-reference/privacy-api/), [`scheduledTrigger`](https://developer.atlassian.com/platform/forge/manifest-reference/modules/scheduled-trigger/), and [`preUninstall`](https://developer.atlassian.com/platform/forge/manifest-reference/modules/pre-uninstall-trigger/).

---

## 1. Personal Data Stored by RippleMap

RippleMap persists live installation state exclusively inside **Atlassian Forge Key-Value Store (`@forge/kvs`)** under the `storage:app` scope. No external third-party database, off-platform analytics server, or unapproved storage service is used.

| Data Category | Identifiers / Fields Stored | KVS Storage Keys | Purpose |
|---|---|---|---|
| **Impact Analyses (Cached)** | `assigneeAccountId`, `assigneeName`, `reporterAccountId`, `reporterName`, `node.ownerId`, `node.ownerName`, `user:<accountId>` node IDs/edges, `team.leadAccountId`, `team.leadName` | `ripplemap:analysis:<ISSUE_KEY>`, `ripplemap:cw:<tenant>:analysis:<ISSUE_KEY>` | Cache multi-hop blast radius graphs, ownership context, and deterministic risk deltas |
| **Change Watch Subscriptions** | `ownerAccountId` | `ripplemap:cw:<tenant>:watches` | Route Change Watch issue/project alerts to subscribing Jira users |
| **Change Watch Records & Monitoring** | `actorAccountId`, `watcherAccountIds`, Assignee/Reporter changed-field history | `ripplemap:cw:<tenant>:changes`, `ripplemap:cw:<tenant>:monitoring` | Record detected Jira issue/link changes and notify subscribed watchers |
| **Change Watch Notifications** | `recipientAccountId`, change summary strings | `ripplemap:cw:<tenant>:notifications` | Deliver per-user risk alerts and track `reviewed` / `dismissed` state |
| **Change Review Passports** | `authorAccountId`, `authorDisplayName`, `changeOwnerAccountId`, `changeOwnerName`, `reviewers[]`, `decisions[]`, `auditHistory[]`, `snapshots[]`, `confluencePublication.publishedByAccountId`, `attachedWhatIf.attachedByAccountId` | `ripplemap:passports:<tenant>` | Maintain evidence-backed engineering review records, decisions, and audit history |
| **Activity Log** | `actor` (Atlassian `accountId` when present) | `ripplemap:activity` | Workspace activity trail |
| **Privacy Compliance Registry** | `accountId`, `earliestRetrievedAt`, `legacyEarliestRecordTimestamp`, `lastReportedAt`, `nextReportEligibleAt`, `status`, `pendingAction`, `failedLocations`, `dataCategories`, `locations` | `ripplemap:privacy:acct:<accountId>`, `ripplemap:privacy:checkpoint`, `ripplemap:privacy:migration:v1` | Track personal-data inventory, reporting cycle eligibility, and retry/erasure state |

### Synthetic & Demo Isolation
- **Demo Mode (`mode: 'demo'`)**: Operates strictly in memory/browser state using synthetic `PAY-104` organization fixtures (`demo-*` IDs). Demo records are blocked from writing to `@forge/kvs` and excluded from `privacy.reportPersonalData()`.
- **System / Synthetic Identifiers**: Placeholder identifiers (`unknown`, `change-watch-system`, `former-user`, `anonymous`, `unassigned`) are excluded from the privacy registry and are never reported to Atlassian's Privacy API.
- **Notification IDs**: Change Watch and Passport notification IDs (`notificationId`) use a non-reversible deterministic hash of the `accountId` rather than embedding raw account ID slices.

---

## 2. Personal Data Reporting (`privacy.reportPersonalData`)

- **Manifest Permission Scope**: `report:personal-data` in `manifest.yml`.
- **Scheduled Trigger**: `privacy-report-schedule` (`scheduledTrigger`, `interval: day`) invokes `privacyReportTrigger` -> `runPrivacyReportingCycle()` (`src/services/privacy/privacyService.ts`).
- **Batching & Checkpointing**:
  - Eligible accounts are deduplicated and keyed by their **earliest known actual retrieval timestamp** (`earliestRetrievedAt`, or genuine record timestamp `legacyEarliestRecordTimestamp` for migrated records).
  - Accounts are sent sequentially in batches of **`<= 90`** (matching `@forge/api`'s `LIMIT = 90`), with transient retry/backoff and per-batch checkpointing (`ripplemap:privacy:checkpoint`).
  - Failed batches are **never** marked reported and remain queued in `pendingAccountsQueue` for the next run.
  - Successfully reported accounts record `lastReportedAt` and honor the configured reporting cycle (`cyclePeriodDays`, defaulting to `7` days; note that `@forge/api`'s `privacy.reportPersonalData()` strips raw HTTP `Cycle-Period` headers from the parsed response).

---

## 3. Account Updates (`status: 'updated'`) & Erasure (`status: 'closed'`)

- **Profile Updates (`status: 'updated'`)**:
  - `processUpdatedAccount()` queries `/rest/api/3/user?accountId=...` via **`api.asApp()`** (compatible with userless scheduled triggers).
  - Refreshes `displayName` across cached global/tenant `ImpactAnalysis` records, `ChangeReviewPassport` records (including nested snapshots, attached What-If analyses, reviewers, decisions, audit history, and comments), and `ChangeWatchRecord` Assignee/Reporter fields.
  - On HTTP `404`/`410` (profile unavailable), stale `displayName` strings are cleared. On transient `429`/`5xx`/network errors, `pendingAction: 'updated'` is retained for automatic retry.
- **Closed Account Erasure / Anonymization (`status: 'closed'`)**:
  - `processClosedAccount()` scans both registered locations and all RippleMap KVS personal-data prefixes (`ripplemap:analysis:`, `ripplemap:cw:`, `ripplemap:passports:`, `ripplemap:activity`).
  - Removes/anonymizes direct `accountId` fields, `user:<accountId>` graph nodes/edges (`user:former-user` / `Former User`), user watch subscriptions, user-targeted notifications, and embedded display names/ID tokens across evidence summaries, recommendations, notifications, Change Watch fields, and Passport audit/decision comments.
  - Preserves unrelated non-personal engineering data (Jira issue keys, dependency topology, risk scores, Change Watch change history, active users' watches/notifications/decisions, Passport governance state, and release data).
  - Verifies post-scrub absence and **retains the registry record with `pendingAction: 'closed'` and exact `failedLocations`** if any KVS write fails, deleting the registry entry only after all locations succeed.

---

## 4. App Uninstall Cleanup (`preUninstall`)

- **Manifest Module**: `preUninstall` (`ripplemap-pre-uninstall` -> `index.preUninstallTrigger` -> `handlePreUninstallCleanup()`).
- **Behavior**:
  - Executes without user context within a defensive `42,000 ms` time-budget guard (inside Forge's 55-second limit).
  - Cursor-paginates and batch-deletes (25 keys per `batchDelete` call with per-key fallback) all RippleMap KVS keys in PII-first order (`ripplemap:privacy:`, `ripplemap:passports:`, `ripplemap:cw:`, `ripplemap:analysis:`, followed by `activity`, `history`, `whatif:scenarios`, `settings`).
  - Idempotent and safe for partial interruption.
- **Atlassian Platform Retention Note**: Per Atlassian's Forge platform lifecycle, `preUninstall` cleans app storage immediately upon uninstallation, and Atlassian Forge platform storage is also automatically purged after the platform's retention window (28 days).

---

## 5. Legacy Data Migration

- `migrateLegacyPersonalData()` scans existing KVS records once (recorded under `ripplemap:privacy:migration:v1`):
  - **Never invents collection timestamps**: Legacy accounts without recorded retrieval timestamps keep `earliestRetrievedAt: null` and `hasLegacyUnknownTimestamp: true`.
  - Strips unverified legacy `displayName` fields from recomputable analysis caches (`ripplemap:analysis:*`, `ripplemap:cw:*:analysis:*`) and legacy passports awaiting verification.
  - Records genuine timestamps already present on persisted records (`createdAt`, `detectedAt`, `timestamp`) when valid, or refreshes via `api.asApp()` when live verification runs—recording `earliestRetrievedAt` only upon an actual verified lookup.

---

## 6. External Confluence Content Boundary

- If a user explicitly chooses to **Publish Passport to Confluence** (`write:page:confluence`), Confluence creates a page inside the customer's own Confluence site under Confluence's native permissions and storage lifecycle. Published Confluence pages live outside `@forge/kvs` and are therefore not deleted by Forge KVS closed-account scrubbing or `preUninstall`.
