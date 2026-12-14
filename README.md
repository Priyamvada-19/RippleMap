# RippleMap

> **Understand the impact. Connect the context. Move work forward.**

RippleMap is an AI-powered organizational change-impact intelligence platform built natively on **Atlassian Forge** for **Atlassian Codegeist 2026**.

When a Jira issue, technical decision, or release dependency changes, RippleMap discovers connected issues, projects, components, people, Confluence documentation, and Teamwork Graph relationships (teams, goals, pull requests), calculates a deterministic and explainable risk score, and recommends evidence-backed next steps including confirmed Jira remediation task creation.

---

## Core Questions RippleMap Answers

1. **What could this change affect?** — Multi-hop Jira dependencies, cross-project links, components, Confluence pages, pull requests, and Teamwork Graph goals.
2. **Why could it affect those things?** — Explicit relationship semantics (`BLOCKS`, `DEPENDS_ON`, `DOCUMENTS`, `BELONGS_TO`) separated cleanly from unverified heuristic inferences.
3. **Who needs to know about it?** — Issue assignees, component leads, project leads, and Teamwork Graph teams.
4. **What should happen next?** — Prioritized, actionable recommendations with explicit-confirmation Jira task creation.

---

## Architecture

### Forge Modules (`manifest.yml`)
- **`jira:globalPage`** (`ripplemap-global-page`): Full 5-page enterprise dashboard (**Overview**, **Impact Explorer**, **Risk Analysis**, **Activity**, **Settings**) with `layout: blank` Custom UI.
- **`jira:issuePanel`** (`ripplemap-issue-panel`): Context-aware panel inside any Jira issue to analyze downstream blast radius and create remediation tasks.
- **`rovo:agent`** (`ripplemap-impact-agent`): **RippleMap Change Intelligence Agent** backed by 6 reusable Forge `action` modules.
- **`rovo:mcp`** (`ripplemap-mcp-server`): Optional Rovo MCP server exposing all 6 RippleMap actions as MCP tools with `app.rovo` discovery metadata.
- **Storage**: Persists settings, analysis history, cached analyses, and activity audit trail using `@forge/kvs` (`storage:app`).
- **Multi-Product Compatibility (`app.compatibility`)**:
  - `jira.required: true` (Jira Cloud is the primary host product).
  - `confluence.required: false` (Confluence Cloud is optional).
  - **Marketplace & installation consequence**: Customers can install RippleMap on Jira-only sites without requiring a Confluence license or installation. When Confluence is present and authorized on the site, RippleMap enriches analyses with related Confluence pages; when absent or unauthorized, RippleMap degrades gracefully and marks Confluence as `unavailable` or `awaiting_authorization`. Multi-app compatible Forge apps with one required Atlassian app remain eligible for paid Atlassian Marketplace listings.

### Project Structure

```text
ripplemap/
├── manifest.yml
├── package.json
├── tsconfig.json
├── vitest.config.ts
├── resources/
│   └── rovo-agent-prompt.md
├── docs/
│   ├── DEMO_SCRIPT.md
│   └── SUBMISSION_CHECKLIST.md
├── src/
│   ├── index.ts
│   ├── models/index.ts
│   ├── storage/kvsStore.ts
│   ├── utils/validation.ts
│   ├── resolvers/ripplemapResolver.ts
│   ├── actions/rovoActions.ts
│   └── services/
│       ├── jira/jiraService.ts
│       ├── confluence/confluenceService.ts
│       ├── teamwork-graph/teamworkGraphService.ts
│       ├── impact-engine/impactEngine.ts
│       ├── risk-engine/riskEngine.ts
│       └── recommendations/recommendationEngine.ts
├── static/ripplemap-ui/
│   ├── package.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── styles/
│       ├── types/
│       ├── demo/sampleOrg.ts
│       ├── services/bridgeClient.ts
│       ├── components/
│       ├── features/
│       └── pages/
└── tests/
    ├── impact-engine/
    ├── risk-engine/
    ├── recommendations/
    ├── resolvers/
    ├── services/
    └── integration/
```

---

## Risk Intelligence Engine (Deterministic & Explainable)

RippleMap does **not** fabricate risk scores with an LLM. It calculates an application-defined score (`0–100`) from six configurable factors (default weights summing to 100%):

| Factor | Default Weight |
|---|---:|
| Direct dependency impact | 30% |
| Cross-team impact | 20% |
| Priority and severity | 15% |
| Release and deadline proximity | 15% |
| Documentation and review gaps | 10% |
| Dependency staleness | 10% |

**Application-defined Risk Classifications** (not official Atlassian classifications):
- `0–29`: Low
- `30–59`: Medium
- `60–79`: High
- `80–100`: Critical

**Evidence Confidence** (`Low`, `Medium`, `High`) is calculated and displayed separately from risk severity. Missing Confluence or Teamwork Graph data reduces confidence and surfaces explicit evidence gap notes rather than inventing risks.

---

## Required Forge OAuth Scopes

- `read:jira-work` — Read Jira issues, links, components, versions, projects
- `write:jira-work` — Create confirmed remediation Jira tasks and issue links
- `read:jira-user` — Resolve Jira user context
- `storage:app` — Persist analysis history, activity log, and risk settings in `@forge/kvs`
- `search:confluence` & `read:confluence-content.summary` — Discover related Confluence specs and runbooks
- Teamwork Graph granular read-only scopes:
  - `read:graph:issue:jira`
  - `read:graph:user:atlassian`
  - `read:graph:team:atlassian`
  - `read:graph:page:confluence`
  - `read:graph:goal:atlassian`
  - `read:graph:project:atlassian`
  - `read:graph:pull-request:external`

---

## Local Setup & Verification

```bash
# 1. Install backend and Custom UI dependencies
npm run setup

# 2. Type-check backend TypeScript
npm run typecheck

# 3. Build Custom UI production bundle (outputs to static/ripplemap-ui/dist)
npm run build:ui

# 4. Run unit and integration tests
npm test

# 5. Preview Custom UI locally in Demo Mode (optional)
npm run dev:ui
```

---

## Atlassian Forge Deployment & Installation

### Prerequisites
- **Node.js**: Forge `nodejs24.x` runtime; local `@forge/cli@16.0.0` requires Node `^22.23.4 || ^24.22.1 || >=26.12.1` (older `@forge/cli@14.x` does not validate `app.rovo`).
- **Atlassian Cloud Dev Site**: Jira Cloud required; Confluence Cloud optional (`app.compatibility.confluence.required: false`).

### Step-by-Step Deployment
1. **Install and authenticate Forge CLI**:
   ```bash
   npm install -g @forge/cli@latest
   forge login
   ```
2. **Register your app ID in `manifest.yml`** (replaces the placeholder UUID `00000000-...` with your registered Atlassian App ID):
   ```bash
   forge register
   ```
3. **Validate manifest & scopes**:
   ```bash
   forge lint
   ```
4. **Build frontend & deploy to Forge**:
   ```bash
   npm run build
   forge deploy
   ```
5. **Install onto your Atlassian Cloud development site**:
   ```bash
   forge install
   ```
   Select **Jira** (required) and optionally install/grant **Confluence** and **Teamwork Graph** scopes during OAuth consent.

---

## Teamwork Graph, Rovo Agent, and Rovo MCP Setup

- **Teamwork Graph (`api.asUser().requestTeamworkGraph`)**:
  - Uses documented curated GraphQL queries (`atlassianUserInTeams`, `atlassianUserGoalsAndProjects`, `atlassianUserPullRequests`, `atlassianTeamMembers`)—never raw `cypherQuery`.
  - Runs in user context (`api.asUser()`) with granular read-only `read:graph:*` scopes.
  - **Preview limitation**: Teamwork Graph is an Atlassian Preview capability. If the target tenant lacks Teamwork Graph Preview or admin consent, queries return partial/empty data or 401/403; RippleMap surfaces `awaiting_authorization` or `unavailable` in Integration Health and continues using Jira relationships.
- **Rovo Agent (`rovo:agent`)**:
  - Declared as `ripplemap-impact-agent` with 5 read-only `GET` actions and 1 write `CREATE` action (`create-remediation-issue`).
  - `create-remediation-issue` enforces `confirmed: true` in code (`actionCreateRemediationIssue`) and prompt instructions.
  - Requires Rovo to be enabled on the target Atlassian Cloud site; not verified live until tested post-install.
- **Rovo MCP (`rovo:mcp`)**:
  - Exposes all 6 RippleMap `action` modules via `ripplemap-mcp-server` with `app.rovo` metadata (`tag`, `description`, `keywords`).
  - Preview capability; requires Atlassian Cloud site Rovo/MCP support and post-deploy verification.

---

## Integration Verification Status

| Integration | Implementation Status | Live Cloud Verification |
|---|---|---|
| Jira Cloud REST API v3 | Implemented (`jiraService.ts`) + unit/mocked integration tested | Pending `forge deploy` / `forge install` |
| Forge KVS (`@forge/kvs`) | Implemented (`kvsStore.ts`) + mocked runtime tested | Pending `forge deploy` / `forge install` |
| Confluence Cloud CQL Search | Implemented (`confluenceService.ts`) + mocked error/URL tested | Pending live Confluence tenant test |
| Teamwork Graph Curated Queries | Implemented (`teamworkGraphService.ts`) + mocked partial/403 tested | Pending Teamwork Graph Preview tenant test |
| Rovo Agent & Rovo MCP | Declared in `manifest.yml` + action handlers unit tested | Pending live Rovo-enabled site test |
| Demo Mode (`PAY-104`) | Implemented & isolated (`sampleOrg.ts`) | Verified locally in Vite build |

---

## Demo Mode vs Live Mode

- **Live Mode** runs inside Atlassian Jira (`jira:globalPage` & `jira:issuePanel`) using `@forge/bridge` and `@forge/api` against real Jira, Confluence, and Teamwork Graph endpoints.
- **Demo Mode** displays a persistent **`DEMO WORKSPACE — SAMPLE DATA`** banner and models a realistic 4-project organization (`PAYMENTS`, `AUTH`, `CHECKOUT`, `PLATFORM`) anchored on `PAY-104` (*Update payment authentication flow*). Demo data is strictly isolated from live storage and APIs.
