# Codegeist 2026 Submission Checklist & Verification Matrix

Use this checklist to prepare screenshots, verify live Atlassian Cloud integrations after `forge deploy` / `forge install`, record the demo video, and complete Devpost metadata.

---

## 1. Required Screenshots Checklist

Capture clean screenshots (recommended 1920x1080 or 1440x900) clearly showing whether the view is Live Site or Demo Workspace:

- [ ] **Overview Dashboard** (`Overview`): KPI strip, High-Risk Dependencies, Team Impact Summary, Attention Required passports, and Risk Trend chart.
- [ ] **Impact Explorer** (`Impact Explorer`): Interactive dark-canvas graph centered on `PAY-104` (or live issue) showing solid verified edges vs dashed inferred edge (`PAY-119`), with **Node Details Drawer** open on `CHK-218` and the **Four Core Questions** panel visible.
- [ ] **Risk & Dependencies** (`Risk & Dependencies`): Deterministic 6-factor scoring breakdown (`82/100 Critical`), separate **Evidence Confidence** badge (`89% High`), and entity risk register.
- [ ] **What-if Simulator** (`What-if Simulator`): Baseline vs hypothetical comparison (`[DEMO] PAY-104 Auth Service Replacement`), risk delta metrics, updated impact/recommendations, and read-only simulation banner.
- [ ] **Change Watch** (`Change Watch`): Watched issues/projects table, risk escalation alert feed, monitoring activity stages, and Demo Event / Re-check controls.
- [ ] **Change Review Passports** (`Change Review Passports`): Passport detail view (`demo-crp-pay-104`), evidence snapshots, reviewer comment/decision workflow, and Confluence export preview modal (or Jira Task explicit-confirmation dialog).
- [ ] **Release Readiness** (`Release Readiness`): `PAYMENTS` / `Payment Platform v2.4` showing `NOT_READY` classification, 7-dimension summary, critical blockers, evidence coverage, and explicit non-guarantee disclaimer (plus optional second capture of `Payment Platform v2.3` showing `READY`).
- [ ] **Rovo Agent** (`Open in Rovo` / Atlassian Rovo Chat): `RippleMap Impact Agent` executing the `release-readiness` skill 10-section **RELEASE READINESS REPORT** and asking confirmation before `create-remediation-issue`.
- [ ] **Integrations** (`Integrations`): Workspace connection health cards (Jira, Confluence, Teamwork Graph, Rovo Agent, Atlassian MCP) with OAuth scope badges.
- [ ] *(Recommended bonus)* **Jira Issue Panel** (`jira:issuePanel`): Compact RippleMap panel mounted inside a real Jira Cloud issue view.

---

## 2. Verification Matrix (Honest Current Status)

> **Important**: Automated Vitest runs execute against mocked `@forge/api` and `@forge/kvs` boundaries. Live Atlassian Cloud integrations have **not yet been verified on a live Atlassian Cloud site** until deployed and tested post-install.

| Capability / Integration | Implemented in Source Code | Automated / Mocked Tests Passed (`vitest`: 10 files, 45 tests) | Manually Verified on Live Dev Site | Not Yet Independently Verified |
|---|---|---|---|---|
| Jira Global Page (`jira:globalPage`) & 10 Custom UI Views | Yes | Partial (UI builds cleanly via Vite + TypeScript; client logic tested) | No | Live Jira iframe rendering, `@forge/bridge` navigation/theme/links |
| Jira Issue Panel (`jira:issuePanel`) | Yes | No dedicated UI E2E test | No | Live Jira Issue View panel rendering & auto-loading `extension.issue.key` |
| Jira Cloud REST API v3 (`jiraService.ts`) | Yes | Yes (mocked responses & error paths) | No | Live OAuth consent, real JQL/fixVersions pagination, live `create-remediation-issue` write |
| Deterministic Engines (Impact, Risk, Recommendations) | Yes | Yes (unit + end-to-end mocked scenarios) | No | Accuracy/latency on large real-world multi-project Jira datasets |
| What-if Impact Simulator (`whatIfService.ts` / `whatIfCore.ts`) | Yes | Yes (`tests/simulator/whatIfSimulator.test.ts`) | No | Live KVS scenario persistence across Forge invocations |
| Change Watch Trigger & Monitoring (`change-watch-trigger`) | Yes | Yes (`tests/change-watch/changeWatch.test.ts`, mocked trigger/KVS) | No | Real async Forge event delivery from live Jira issue & issuelink mutations |
| Change Review Passports (`passportService.ts` / `passportCore.ts`) | Yes | Yes (`tests/passport/passport.test.ts`) | No | Live multi-user review workflows & KVS concurrency on a live site |
| Confluence CQL Search (`confluenceService.ts`) | Yes | Yes (mocked HTTP 200 / 401 / 403 / unavailable) | No | Live Confluence search matching & optional `app.compatibility.confluence.required: false` Jira-only install |
| Passport Confluence Publishing (`write:page:confluence` / `read:space:confluence`) | Yes (graceful `scope_missing` guard; scopes intentionally omitted from `manifest.yml`) | Yes (`scope_missing` tested) | No | Live Confluence v2 page creation (only testable if publishing scopes are added to `manifest.yml`) |
| `@forge/kvs` Persistence (`kvsStore.ts`) | Yes (with in-memory test fallback outside Forge runtime) | Yes (in-memory/mocked storage behavior) | No | Live Forge KVS quota, serialization, and cross-invocation durability |
| Teamwork Graph (`teamworkGraphService.ts`, `read:graph:*`) | Yes (4 curated GraphQL queries) | Yes (mocked 200 / partial / 403 degradation) | No | Live Preview-enabled Atlassian tenant GraphQL responses |
| Release Readiness 7-Dimension Evaluator (`releaseReadinessService.ts`) | Yes | Yes (`tests/release-readiness/releaseReadiness.test.ts`) | No | Live Jira Fix Version assessment end-to-end |
| Rovo Agent & `release-readiness` Skill (`rovo:agent`, `rovo:skill`) | Yes (`manifest.yml` + `skills/release-readiness/SKILL.md` + 12 action handlers) | Yes (action handlers unit tested) | No | Live Rovo agent conversation, `Open in Rovo` bridge invocation, and skill execution |
| Rovo MCP Server (`rovo:mcp`: `ripplemap-mcp-server`) | Yes (`manifest.yml` declares 12 tools) | No live MCP protocol test | No | Live Rovo Studio / external MCP client discovery and tool invocation |
| `forge lint` Manifest & Scope Validation | Yes (`manifest.yml` authored for `@forge/cli@16+`) | **Not run in current container** (`forge` CLI unavailable here) | No | Must be run locally with `@forge/cli@16.0.0+` before deploy |

---

## 3. Live Atlassian Cloud Verification Checklist (Run Post-Deploy)

1. **CLI & Environment Validation**:
   - [ ] Node.js `^22.23.4 || ^24.22.1 || >=26.12.1` active and `@forge/cli@16.0.0+` installed (`forge --version`).
   - [ ] `npm run typecheck`, `npm --prefix static/ripplemap-ui exec -- tsc --noEmit`, `npm test`, and `npm run build` all pass cleanly.
   - [ ] `forge lint` passes cleanly with zero errors on `manifest.yml` (verifying `app.id: ari:cloud:ecosystem::app/95508662-bcc6-4247-80bc-addc8e23308f`, `nodejs24.x`, `rovo:agent`, `rovo:skill`, `rovo:mcp`, `trigger`, and scopes).
2. **Development Site Deployment & OAuth Consent**:
   - [ ] Run `forge deploy` (development environment) and `forge install` onto your Atlassian Cloud dev site.
   - [ ] Confirm **Jira** access grants successfully; optionally install/grant **Confluence** and **Teamwork Graph** Preview scopes (`read:graph:*`).
   - [ ] *(Optional)* If testing Jira-only compatibility, verify installation succeeds on a Jira site without Confluence enabled (`app.compatibility.confluence.required: false`).
3. **Live Integration Smoke Tests on Dev Site**:
   - [ ] Open **Integrations** in RippleMap and click **Check connections** to record actual statuses.
   - [ ] Open a real Jira issue -> check **Jira Issue Panel (`RippleMap Impact`)** loads issue context automatically.
   - [ ] Analyze a real Jira issue in **Impact Explorer**, verify KVS history persists after page reload, and test confirmation-gated **Create Jira Task**.
   - [ ] Watch an issue in **Change Watch**, edit/link that issue in Jira, and confirm `change-watch-trigger` fires and records a real Change Watch event/alert.
   - [ ] Create and transition a **Change Review Passport**, save a **What-if Simulator** scenario, and run **Release Readiness** against a real Jira Project + Fix Version.
   - [ ] If testing Confluence page publishing from Passports, verify either the `scope_missing` remediation banner behaves as designed OR temporarily add `write:page:confluence` + `read:space:confluence` to `manifest.yml`, redeploy, run `forge install --upgrade`, and test publishing.
   - [ ] Open **Rovo** on a Rovo-enabled site (and via **Open in Rovo** inside Release Readiness), run `"What is blocking the Payment Platform v2.4 release?"` or a real project/version query, verify the 10-section report and confirmation prompt before `create-remediation-issue`, and verify **`ripplemap-mcp-server`** in Rovo Studio / MCP client if available.

---

## 4. Production Deployment & Judge Distribution Checklist

- [ ] Confirm `npm run build` succeeds after any final changes before deploying production.
- [ ] Deploy to Forge production environment: `forge deploy -e production` (and install/upgrade on your demo/judge reference site if applicable).
- [ ] In **Atlassian Developer Console** (`Sharing` / `Distribution`), enable app distribution for Codegeist judges if required by submission rules and copy the **live Forge Installation Link** (do not commit placeholder links).
- [ ] Verify whether your Codegeist submission relies on **Demo Workspace** fallback, a **public/sandboxed live site video**, or an **installable Forge link**, and disclose Demo vs Live boundaries clearly.

---

## 5. Demo Video & Devpost Submission Artifacts

- [ ] Record ~5-minute walkthrough following [`docs/DEMO_SCRIPT.md`](./DEMO_SCRIPT.md) (`PAY-104` -> Impact Explorer -> Risk & What-if -> Change Watch & Change Review Passport -> Release Readiness `v2.4` vs `v2.3` -> Rovo Agent & Integrations).
- [ ] Clearly label on-screen if any segment uses **`DEMO WORKSPACE — SAMPLE DATA`** vs live Jira Cloud data, and confirm no unverified live claims are stated in voiceover or captions.
- [ ] Verify Devpost fields:
  - [ ] Project title, tagline (*Understand the impact. Connect the context. Move work forward.*), and Codegeist 2026 category/tracks
  - [ ] Built With tags (`Atlassian Forge`, `Jira`, `Confluence`, `Rovo`, `Teamwork Graph`, `Forge KVS`, `React`, `TypeScript`)
  - [ ] Public repository URL (`Priyamvada-19/RippleMap`), verified demo video URL, screenshots, and Forge distribution link (confirm manually before publishing)
  - [ ] Honest summary of verified local capabilities vs Preview/site-dependent Atlassian features (`Teamwork Graph`, `rovo:mcp`, optional Confluence publishing scopes)
