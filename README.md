# RippleMap

> **Understand the impact. Connect the context. Move work forward.**

**RippleMap** is an organizational change-impact, engineering governance, and release-readiness intelligence application built natively on **Atlassian Forge** for **Atlassian Codegeist 2026**.

When teams modify a high-impact Jira issue, plan an architectural change, or prepare a release Fix Version for production, RippleMap connects Jira dependencies, cross-project links, Confluence specifications, and Teamwork Graph relationships (teams, goals, pull requests), applies deterministic risk scoring, monitors watched issues via Forge triggers, structures evidence-backed **Change Review Passports**, evaluates deterministic **Release Readiness**, and powers a **Rovo Release Readiness Agent** and **Rovo MCP server**.

---

## Core Questions RippleMap Answers

1. **What could this change affect?** — Multi-hop Jira dependencies, cross-project links, components, Fix Versions, Confluence pages, pull requests, and Teamwork Graph goals.
2. **Why could it affect those things?** — Explicit relationship semantics (`BLOCKS`, `DEPENDS_ON`, `DOCUMENTS`, `BELONGS_TO`) clearly separated from heuristic/inferred signals.
3. **Who needs to know about it?** — Issue assignees, component leads, project leads, and Teamwork Graph teams.
4. **What should happen next?** — Prioritized remediation recommendations, structured Change Review Passports, release readiness checks, and confirmation-gated Jira task creation.

---

## Product Capabilities & Navigation

RippleMap provides a **Jira Global Page** (`jira:globalPage` — `ripplemap-global-page`, `layout: blank`) with 9 primary workspace views plus Settings, alongside a **Jira Issue Panel** (`jira:issuePanel` — `ripplemap-issue-panel`):

1. **Overview** — Workspace summary KPIs, high-risk dependencies, team impact breakdown, active risk trends, attention-needed Change Review Passports, and a guided 8-step `PAY-104` interactive walkthrough in Demo Mode.
2. **Impact Explorer** — Interactive dark-canvas dependency graph supporting pan, zoom, drag, and filters for **Direct**, **Indirect**, **Verified**, and **Inferred** edges, paired with a **Node Details Drawer** and the **Four Core Questions** panel.
3. **Release Readiness** — Project and Jira Fix Version selector (`PAYMENTS` / `Payment Platform v2.4` vs `Payment Platform v2.3` in Demo Mode), deterministic 7-dimension evaluation, rule breakdowns, critical blockers, evidence coverage accounting, explicit non-guarantee disclaimer, and **`Open in Rovo`** launch trigger.
4. **Change Review Passports** — Structured, shareable engineering change review records (`DRAFT`, `IN_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `VERIFIED`, `ARCHIVED`) created from impact analyses, What-if simulations, or Change Watch events, with reviewer threads, audit snapshots, staleness/reassessment tracking, JSON/print export, and optional Confluence publishing.
5. **What-if Simulator** — Hypothetical change simulation workspace (`Understand the potential impact before making the change`) starting from an existing issue, project, component, or dependency—reusing RippleMap's dependency, impact, risk, and recommendation engines read-only, with baseline vs hypothetical delta comparison and saved scenarios.
6. **Change Watch** — Event-driven proactive monitoring (`Catch the ripple before it spreads`) backed by `change-watch-trigger` (`avi:jira:updated:issue`, `avi:jira:created:issue`, `avi:jira:created:issuelink`, `avi:jira:deleted:issuelink`), tracking watched issues/projects, risk score deltas, newly detected dependencies, unread review notifications, and Demo Event presets.
7. **Risk & Dependencies** — Deterministic 6-factor risk scoring breakdown (`0–100`), separate **Evidence Confidence** (`Low`, `Medium`, `High`), entity risk register, and Confluence documentation drift signals.
8. **Activity** — Chronological audit trail of impact analyses, risk alerts, Passport workflow events, Change Watch checks, and remediation task creations (`[DEMO SIMULATION]` vs live Jira writes).
9. **Integrations** — Transparent workspace connection health for Jira Cloud, Confluence, Teamwork Graph, Rovo Agent, and Atlassian MCP, listing required OAuth scopes and distinguishing verified endpoints from manifest-configured capabilities.
10. **Settings** — Configurable 6-factor risk scoring weights, stale-dependency threshold (days), graph traversal depth, inferred-signal toggle, Confluence search limits, and Demo/Live workspace switching.
11. **Jira Issue Panel (`jira:issuePanel`)** — Context-aware panel embedded directly inside Jira issues showing immediate blast radius, risk score, affected teams/docs, and confirmation-gated remediation task creation.

---

## Release Readiness Agent & Rovo Skill (`release-readiness`)

RippleMap includes **`ripplemap-impact-agent`** (`rovo:agent`) paired with a Forge **`rovo:skill`** (`release-readiness` in `skills/release-readiness/SKILL.md`) and 12 Forge `action` modules.

### Deterministic 7-Dimension Readiness Model
When evaluating a project and Fix Version (`releaseReadinessCore.ts` & `releaseReadinessService.ts`), RippleMap computes both a deterministic assessment and a structured 10-section **RELEASE READINESS REPORT** across seven dimensions:

1. **Issue Completion** (`issueCompletion`) — Total vs resolved issues, unresolved high/critical items, missing resolutions, and incomplete subtasks.
2. **Dependency Readiness** (`dependencyReadiness`) — Active blocking links, unresolved cross-project dependencies, external team coupling, and unreviewed blocking chains.
3. **Risk Assessment** (`riskAssessment`) — Peak and average deterministic risk scores, critical chains, documentation/review gaps, and unresolved recommendations.
4. **Change Watch** (`changeWatch`) — Analyzed change events, risk escalations, newly detected dependencies, and separate accounting for queued/failed monitoring events.
5. **Change Review Passports** (`changeReviewPassports`) — Missing passports on High/Critical issues, `DRAFT`/`IN_REVIEW`/`CHANGES_REQUESTED` passports, and `requiresReassessment` flags.
6. **Documentation Readiness** (`documentationReadiness`) — Matched Confluence specs, runbooks, test plans, release docs, and change records.
7. **Team Ownership & Readiness** (`teamReadiness`) — Affected Teamwork Graph teams, unassigned issues, inferred ownership markers, and cross-team notification actions.

### Readiness Classifications & Guardrails
- **Four Classifications**:
  - `READY` — All configured rules pass with sufficient retrieved evidence (always paired with the explicit disclaimer: *Even `READY` does not guarantee a successful production deployment*).
  - `AT_RISK` — No hard stop blockers triggered, but non-blocking warnings exist (e.g., pending reviews, stale links, documentation gaps, inferred ownership).
  - `NOT_READY` — One or more blocking rules triggered (e.g., unresolved critical-priority issue, active unresolved blocking link, risk score >= 80, Change Watch risk escalation, `CHANGES_REQUESTED` passport, or `requiresReassessment` passport).
  - `INSUFFICIENT_DATA` — Required Jira release evidence is inaccessible, Fix Version is unmatched/empty, or evidence coverage falls below the configured minimum threshold (`0.45`).
- **Strict Separation & Honesty Guardrails**:
  - Queued or `processing` Change Watch events are **never** counted as analyzed changes.
  - Inaccessible or unauthorized Confluence access (`awaiting_authorization` / `unavailable`) is **never** treated as missing documentation (`connected` with 0 matches).
  - `create-remediation-issue` is strictly read-only by default and enforces `confirmed: true` in backend code after explicit user confirmation.
  - Inside Jira Custom UI, clicking **`Open in Rovo`** uses `@forge/bridge` (`rovo.isEnabled()` / `rovo.open(...)`) with an explicit fallback message if Rovo is unavailable on the host site.

---

## Architecture

### Registered Forge App (`manifest.yml`)
- **App ID**: `ari:cloud:ecosystem::app/95508662-bcc6-4247-80bc-addc8e23308f`
- **Runtime**: `nodejs24.x`
- **Compatibility (`app.compatibility`)**:
  - `jira.required: true`
  - `confluence.required: false` (Jira-only installations work without requiring a Confluence license; when Confluence is installed and authorized, RippleMap enriches reviews with CQL documentation matches.)
- **Rovo Discovery Metadata (`app.rovo`)**: tag `ripple`, keywords `change-impact`, `dependencies`, `risk-analysis`.
- **Storage (`@forge/kvs`)**: Persists user settings, analysis history, cached impact analyses, activity events, saved What-if scenarios, Change Watch subscriptions/records/notifications, Change Review Passports, and the centralized privacy registry (`ripplemap:privacy:*`) under `storage:app`.
- **Triggers**:
  - `change-watch-trigger` (`trigger`): Subscribes to `avi:jira:updated:issue`, `avi:jira:created:issue`, `avi:jira:created:issuelink`, and `avi:jira:deleted:issuelink` with `filter.ignoreSelf: true`.
  - `privacy-report-schedule` (`scheduledTrigger`, `interval: day`): Invokes `index.privacyReportTrigger` to run Atlassian Personal Data compliance reporting (`privacy.reportPersonalData()`), account update refreshes, and closed-account erasure.
  - `ripplemap-pre-uninstall` (`preUninstall`): Invokes `index.preUninstallTrigger` for idempotent, PII-first KVS cleanup on app uninstall.
- **Frontend Styling**: Pure custom CSS (`tokens.css`, `global.css`) built with Vite + React + TypeScript (no Tailwind CSS).

### Forge Modules Summary
- `jira:globalPage`: `ripplemap-global-page`
- `jira:issuePanel`: `ripplemap-issue-panel`
- `rovo:agent`: `ripplemap-impact-agent` (7 conversation starters, `release-readiness` skill, all 12 actions)
- `rovo:skill`: `release-readiness` (`skills/release-readiness`, 10 read-only dependency tools)
- `rovo:mcp`: `ripplemap-mcp-server` (exposes all 12 action tools)
- `trigger`: `change-watch-trigger` -> `index.changeWatchTrigger`
- `scheduledTrigger`: `privacy-report-schedule` (`day`) -> `index.privacyReportTrigger`
- `preUninstall`: `ripplemap-pre-uninstall` -> `index.preUninstallTrigger`
- `function`: 16 handler functions (`ripplemap-resolver`, `change-watch-handler`, `privacy-report-handler`, `pre-uninstall-handler`, and 12 action handlers)

### Exposed Action & Rovo MCP Tools (`ripplemap-mcp-server`)

| Tool Key (`manifest.yml`) | Verb | Handler (`src/index.ts`) | Purpose |
|---|---|---|---|
| `analyze-change-impact` | `GET` | `actionAnalyzeImpact` | Full multi-hop impact graph, risk breakdown, evidence confidence, and recommendations for an issue key |
| `get-impacted-entities` | `GET` | `actionGetImpactedEntities` | Lists direct, indirect, and inferred entities (issues, projects, teams, docs, PRs, goals) |
| `find-affected-owners` | `GET` | `actionFindAffectedOwners` | Identifies assignees, component/project leads, and Teamwork Graph teams needing notification |
| `retrieve-related-documentation` | `GET` | `actionRetrieveDocs` | Searches Confluence via CQL and issue context for specs, runbooks, and API docs |
| `generate-remediation-plan` | `GET` | `actionRemediationPlan` | Produces prioritized, evidence-backed remediation steps and draft Jira tasks |
| `create-remediation-issue` | `CREATE` | `actionCreateRemediationIssue` | Creates a Jira task & optional `Relates` link **only when `confirmed: true`** |
| `get-change-watch-alerts` | `GET` | `actionGetChangeWatchAlerts` | Retrieves Change Watch notifications, risk deltas, and dependency shifts |
| `get-watch-subscriptions` | `GET` | `actionGetWatchSubscriptions` | Lists actively monitored Jira issues and projects in Change Watch |
| `summarize-project-changes` | `GET` | `actionSummarizeProjectChanges` | Summarizes recent Change Watch updates and alerts for a Jira project |
| `get-release-issues` | `GET` | `actionGetReleaseIssues` | Fetches Jira issues scoped to a project key and Fix Version with subtasks and blocking links |
| `get-review-passport-status` | `GET` | `actionGetReviewPassportStatus` | Checks Change Review Passport workflow states, decisions, and reassessment flags |
| `calculate-release-readiness` | `GET` | `actionCalculateReleaseReadiness` | Executes the deterministic 7-dimension Release Readiness evaluation & 10-section report |

### Project Structure

```text
ripplemap/
├── manifest.yml
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── resources/
│   └── rovo-agent-prompt.md
├── skills/
│   └── release-readiness/
│       └── SKILL.md
├── docs/
│   ├── DEMO_SCRIPT.md
│   ├── PRIVACY_POLICY.md
│   └── SUBMISSION_CHECKLIST.md
├── src/
│   ├── index.ts
│   ├── models/index.ts
│   ├── storage/
│   │   ├── kvsClient.ts
│   │   └── kvsStore.ts
│   ├── utils/validation.ts
│   ├── resolvers/ripplemapResolver.ts
│   ├── actions/rovoActions.ts
│   └── services/
│       ├── jira/jiraService.ts
│       ├── confluence/confluenceService.ts
│       ├── teamwork-graph/teamworkGraphService.ts
│       ├── impact-engine/impactEngine.ts
│       ├── risk-engine/riskEngine.ts
│       ├── recommendations/recommendationEngine.ts
│       ├── privacy/
│       │   ├── privacyRegistry.ts
│       │   ├── privacyScrubber.ts
│       │   └── privacyService.ts
│       ├── simulator/
│       │   ├── whatIfCore.ts
│       │   └── whatIfService.ts
│       ├── change-watch/
│       │   ├── changeDetection.ts
│       │   ├── changeWatchService.ts
│       │   └── watchService.ts
│       ├── passport/
│       │   ├── passportCore.ts
│       │   └── passportService.ts
│       └── release-readiness/
│           ├── releaseReadinessCore.ts
│           └── releaseReadinessService.ts
├── static/ripplemap-ui/
│   ├── package.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── styles/
│       │   ├── global.css
│       │   └── tokens.css
│       ├── types/index.ts
│       ├── demo/sampleOrg.ts
│       ├── services/
│       │   ├── bridgeClient.ts
│       │   ├── changeWatchClient.ts
│       │   ├── passportClient.ts
│       │   ├── releaseReadinessClient.ts
│       │   └── whatIfSimulatorClient.ts
│       ├── components/
│       │   ├── ConfirmTaskModal.tsx
│       │   ├── DemoBanner.tsx
│       │   ├── GuidedWalkthrough.tsx
│       │   ├── NewReviewModal.tsx
│       │   ├── NodeDetailsDrawer.tsx
│       │   ├── RiskMeter.tsx
│       │   ├── SidebarNav.tsx
│       │   ├── StatusBadge.tsx
│       │   └── TopBar.tsx
│       ├── pages/
│       │   ├── IntegrationsPage.tsx
│       │   ├── IssuePanelView.tsx
│       │   └── SettingsPage.tsx
│       └── features/
│           ├── activity/ActivityPage.tsx
│           ├── change-watch/ChangeWatchPage.tsx
│           ├── dashboard/OverviewPage.tsx
│           ├── impact-explorer/
│           │   ├── DependencyGraph.tsx
│           │   └── ImpactExplorerPage.tsx
│           ├── passports/ChangeReviewPassportsPage.tsx
│           ├── readiness/ReleaseReadinessPage.tsx
│           ├── risk-analysis/RiskAnalysisPage.tsx
│           └── what-if/WhatIfSimulatorPage.tsx
└── tests/
    ├── change-watch/changeWatch.test.ts
    ├── impact-engine/impactEngine.test.ts
    ├── integration/endToEndScenario.test.ts
    ├── passport/passport.test.ts
    ├── privacy/privacyCompliance.test.ts
    ├── recommendations/recommendationEngine.test.ts
    ├── release-readiness/releaseReadiness.test.ts
    ├── resolvers/validationAndFallback.test.ts
    ├── risk-engine/riskEngine.test.ts
    ├── services/integrationsAudit.test.ts
    └── simulator/whatIfSimulator.test.ts
```

---

## Deterministic Risk Scoring vs Evidence Confidence

RippleMap does **not** use an LLM to guess risk numbers. Risk scores (`0–100`) are calculated deterministically in `riskEngine.ts` across six configurable factors (default weights summing to 100%):

| Factor | Default Weight |
|---|---:|
| Direct dependency impact | 30% |
| Cross-team impact | 20% |
| Priority and severity | 15% |
| Release and deadline proximity | 15% |
| Documentation and review gaps | 10% |
| Dependency staleness | 10% |

**Application-defined Risk Levels**: `0–29` Low · `30–59` Medium · `60–79` High · `80–100` Critical.  
**Evidence Confidence** (`Low`, `Medium`, `High`) is computed separately from risk severity so missing Confluence or Teamwork Graph data lowers confidence and records an explicit gap rather than inflating or fabricating risk.

---

## Teamwork Graph, Forge Scopes & Confluence Publishing

### Teamwork Graph (`teamworkGraphService.ts`)
Uses curated GraphQL queries via `api.asUser().requestTeamworkGraph(...)` (`atlassianUserInTeams`, `atlassianUserGoalsAndProjects`, `atlassianUserPullRequests`, `atlassianTeamMembers`)—never raw `cypherQuery`. Teamwork Graph is an Atlassian Preview feature; if a site lacks Preview enablement or admin consent, RippleMap reports `awaiting_authorization`, `partial`, or `unavailable` and continues operating using Jira data.

### Declared Forge OAuth Scopes (`manifest.yml`)
- `read:jira-work` — Read Jira issues, links, components, versions, projects
- `write:jira-work` — Create confirmed remediation Jira tasks and issue links
- `read:jira-user` — Resolve Jira user context
- `storage:app` — Persist reviews, Change Watch records, Passports, scenarios, privacy registry, and settings in `@forge/kvs`
- `report:personal-data` — Report stored Atlassian `accountId` records to `privacy.reportPersonalData()` for Atlassian User Privacy compliance
- `read:space:confluence`, `write:page:confluence`, `search:confluence`, & `read:confluence-content.summary` — Discover related Confluence specs, runbooks, and release docs, and publish Change Review Passports to Confluence
- Teamwork Graph read-only scopes:
  - `read:graph:issue:jira`
  - `read:graph:user:atlassian`
  - `read:graph:team:atlassian`
  - `read:graph:page:confluence`
  - `read:graph:goal:atlassian`
  - `read:graph:project:atlassian`
  - `read:graph:pull-request:external`

See [`docs/PRIVACY_POLICY.md`](./docs/PRIVACY_POLICY.md) for the complete personal-data inventory, reporting cycle, `updated`/`closed` erasure guarantees, legacy migration rules, and `preUninstall` cleanup behavior.

---

## Local Setup, Verification & Forge Deployment

### Local Development & Checks
```bash
# 1. Install backend and Custom UI dependencies
npm run setup

# 2. Type-check backend and Custom UI TypeScript
npm run typecheck
npm --prefix static/ripplemap-ui exec -- tsc --noEmit

# 3. Build Custom UI production bundle (outputs to static/ripplemap-ui/dist)
npm run build:ui

# 4. Run unit and mocked integration test suites (Vitest: 11 files, 52 tests)
npm test

# 5. Combined typecheck + UI build
npm run build

# 6. Preview Custom UI locally in isolated Demo Mode
npm run dev:ui
```

### Forge CLI Deployment (Requires `@forge/cli@16.0.0+` & Node `^22.23.4 || ^24.22.1 || >=26.12.1`)
`manifest.yml` already contains a registered `app.id` (`ari:cloud:ecosystem::app/95508662-bcc6-4247-80bc-addc8e23308f`). Only run `forge register` if cloning into a brand-new Atlassian Developer ownership context.

```bash
# Authenticate and validate manifest
forge login
forge lint

# Build UI bundle and deploy to Forge
npm run build
forge deploy

# Install (or upgrade after scope/module updates) on your Atlassian Cloud site
forge install
# or: forge install --upgrade
```

---

## Demo Mode vs Live Mode

- **Live Mode** runs inside Jira Cloud (`jira:globalPage` and `jira:issuePanel`) via `@forge/bridge` and Forge resolvers against live Jira, Confluence, Teamwork Graph, Change Watch triggers, and `@forge/kvs`. Unavailable sources remain explicitly distinguished from zero-count results.
- **Demo Mode** runs automatically in standalone browser previews or when toggled via **Open Demo Workspace**, displaying a persistent **`DEMO WORKSPACE — SAMPLE DATA`** banner. It models a 4-project sample organization (`PAYMENTS`, `AUTH`, `CHECKOUT`, `PLATFORM`) anchored on **`PAY-104`**, **`Payment Platform v2.4`** (`NOT_READY`), and **`Payment Platform v2.3`** (`READY`). Demo Mode never writes to live Jira, Confluence, or `@forge/kvs`.

---

## Implementation Status & Known Limitations

| Area | Implemented & Locally Verified | Live Atlassian Cloud Status |
|---|---|---|
| Backend Engines, Resolvers & `@forge/kvs` Store | Implemented + 52 Vitest unit/mocked tests passing | Pending live `forge deploy` / `forge install` |
| Forge User Privacy Compliance (`report:personal-data`, `scheduledTrigger`, `preUninstall`) | Implemented + mocked cycle, batching (`>90`), `updated`/`closed`, legacy & `preUninstall` tests passing | Pending live `forge lint`, scheduled trigger execution & `preUninstall` verification |
| Custom UI (9 primary pages + Settings + Issue Panel) | Built cleanly via Vite (`npm run build:ui`) | Pending live Jira Cloud site verification |
| Jira REST v3 & Event Trigger (`change-watch-trigger`) | Implemented + mocked trigger/API tests passing | Pending live Jira issue mutation & link tests |
| Confluence CQL Search & Passport Publishing | Implemented + mocked tests passing (`write:page:confluence` / `read:space:confluence` declared) | Pending live Confluence tenant test |
| Teamwork Graph Curated Queries (`read:graph:*`) | Implemented + mocked 401/403/partial fallback tested | Pending Preview-enabled Cloud tenant test |
| Rovo Agent (`release-readiness` skill) & `rovo:mcp` | Declared in `manifest.yml` + 12 action handlers unit tested | Pending live Rovo-enabled Cloud site test; `forge lint` not yet run in container (`forge` CLI unavailable here) |

> **Note on Integrations page copy**: `IntegrationsPage.tsx` currently mentions `6` actions / `5` read-only tools in its static description card while `manifest.yml`, backend probes, and Demo metadata expose the full **12 actions / 12 MCP tools** and the **`release-readiness`** skill.
