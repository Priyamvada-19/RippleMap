# RippleMap — 5-Minute Codegeist 2026 Demo Script

## Storyline: Catching Cross-Team Blast Radius and Blocking a Risky Release Before Production

**Anchor Scenario (`PAYMENTS` & `PAY-104`)**: An engineering team is updating payment token authentication in **`PAY-104`** (*Update payment authentication flow to enforce short-lived OAuth2 token rotation*) targeting **`Payment Platform v2.4`**. Isolated inside Jira, `PAY-104` looks like a single Story—but across the organization it touches Identity (`AUTH`), Checkout (`CHECKOUT`), API Gateway (`PLATFORM`), stale architecture docs, an active Change Watch escalation, and an unapproved Change Review Passport.

> **Demo Mode Boundary Note**: When running outside a live Jira site (or via **Open Demo Workspace**), RippleMap displays **`DEMO WORKSPACE — SAMPLE DATA`**. Actions such as **Trigger Demo Event** and **Create Jira Task** execute safely in local simulation (`[DEMO SIMULATION]`) and **never write to live Jira, Confluence, or Forge KVS**.

---

### 0:00 – 0:40 | Problem & Overview (`Overview`)
- **Open**: **Overview** (`Engineering change intelligence`) inside Jira (`jira:globalPage`) or the Demo Workspace.
- **Show**:
  - Top bar & persistent **`Demo Mode`** / **`Live Mode`** status badge plus workspace KPIs, **High-Risk Dependencies**, **Team Impact Summary**, **Attention Required** passports, and the **Risk Trend** chart.
  - Mention the optional 8-step **Guided Walkthrough** bar available in Demo Mode.
- **Narration**:
  > *"When a critical auth change lands in Jira, the ticket itself hides what breaks downstream. RippleMap connects Jira issues, cross-project links, Confluence specs, and Teamwork Graph context so teams see organizational blast radius before merging or shipping."*

---

### 0:40 – 1:35 | Interactive Impact Explorer & Verified vs Inferred Evidence (`Impact Explorer`)
- **Open**: **Impact Explorer** and select **`PAY-104`**.
- **Show**:
  - Pan, zoom, and toggle edge/tier filters on the dark-canvas **Dependency Graph**:
    - **Verified relationships (solid edges)**: `AUTH-42` (*Rotate HMAC signing keys*), `CHK-218` (*Handle 401 token refresh retry inside Checkout 3DS confirmation modal*), 2nd-hop `PLAT-89` (*Upgrade API Gateway JWT claim validator middleware to v4.2*), Confluence spec (`Payment Auth Gateway API v3 Spec`), PR `#412`, and the Q4 Checkout Reliability Goal.
    - **Inferred signal (dashed amber edge)**: **`PAY-119`** (*Webhook signature verification for refund retries*), explicitly labeled as unverified/inferred heuristic overlap rather than a confirmed Jira link.
  - Click **`CHK-218`** to open the **Node Details Drawer**, highlighting its 24-day staleness, owner (`Elena Vance`), and exact evidence source.
  - Briefly point out the **Four Core Questions** panel (*What could this change affect? Why? Who needs to know? What should happen next?*).
- **Narration**:
  > *"RippleMap never blurs facts with guesses. Solid edges come straight from Jira links, Confluence, and Teamwork Graph; dashed edges like PAY-119 are explicitly flagged as inferred signals."*

---

### 1:35 – 2:15 | Deterministic Risk & What-if Impact Simulator (`Risk & Dependencies` → `What-if Simulator`)
- **Open**: **Risk & Dependencies**, pointing out the deterministic **6-factor score** (`82/100 Critical`) displayed **separately** from **Evidence Confidence** (`89% High Confidence`).
- **Navigate to**: **What-if Simulator** (`Understand the potential impact before making the change`).
- **Show**:
  - Baseline (`PAY-104`) vs the loaded hypothetical scenario (**`[DEMO] PAY-104 Auth Service Replacement`**), or modify the hypothetical change type/scope/flags (`breaking change`, `affects auth/security`) and click run.
  - Show the before/after **Risk Delta**, newly affected entities/teams, updated recommendations, and the read-only disclaimer banner confirming simulations do not modify Jira.
- **Narration**:
  > *"Before engineers touch production or edit tickets, the What-if Simulator reuses RippleMap's exact dependency and deterministic risk engines to preview how an auth service replacement changes blast radius—completely read-only."*

---

### 2:15 – 3:05 | Proactive Change Watch & Change Review Passport (`Change Watch` → `Change Review Passports`)
- **Open**: **Change Watch** (`Catch the ripple before it spreads`).
- **Show**:
  - Active watched issues/projects, recent risk-increase alerts, and the **Demo Event Simulation** controls (e.g., **`Simulate New Blocking Link (PAY-104 → PAY-119)`**) showing how `change-watch-trigger` recalculates risk delta without polling or manual checks.
- **Navigate to**: **Change Review Passports** (`Every important change deserves an evidence-backed review`).
- **Show**:
  - Open **`demo-crp-pay-104`** (status **`IN_REVIEW`**, plus mention `demo-crp-auth-42` which is **`APPROVED`**).
  - Show linked evidence snapshots, reviewer comment/decision workflow, reassessment alert flag when underlying analysis shifts, and **Preview & Publish to Confluence** (noting that live Confluence publishing checks for `write:page:confluence` and `read:space:confluence` and surfaces a clear `scope_missing` guide if undeclared).
  - Click **Create Jira Task** on a remediation item to show the **explicit confirmation modal** (`AUTH`, `Task`, evidence rationale, `Relates to PAY-104`)—confirming creates a `[DEMO SIMULATION]` entry in **Activity** in Demo Mode (or a real issue via `api.asUser()` in Live Mode).

---

### 3:05 – 4:15 | Release Readiness Assessment (`Release Readiness`)
- **Open**: **Release Readiness** (`Know what's blocking your release before it reaches production`).
- **Show**:
  - Select project **`PAYMENTS`** and Fix Version **`Payment Platform v2.4`**.
  - Point out the deterministic classification **`NOT_READY`**, the **7-dimension assessment** cards (*Issue Completion*, *Dependency Readiness*, *Risk Assessment*, *Change Watch*, *Change Review Passports*, *Documentation Readiness*, *Team Ownership & Readiness*), and critical blockers:
    - Unresolved Highest-priority work and active blocking links
    - High-risk chain & Change Watch escalation (clearly separating analyzed events from unanalyzed queued/processing events)
    - Unapproved **`IN_REVIEW`** Change Review Passport & incomplete subtasks / unassigned **`PAY-119`**
    - **Evidence Coverage** panel tracking Jira, Confluence, Teamwork Graph, Change Watch, and Passports (without treating unavailable docs as missing docs).
  - Switch Fix Version to **`Payment Platform v2.3`** to contrast **`READY`**—and highlight the persistent disclaimer: *Even `READY` does not guarantee a successful production deployment.*
- **Narration**:
  > *"Release Readiness pulls all seven engineering signals into one deterministic verdict. Payment Platform v2.4 is blocked as NOT_READY with exact Jira and Passport evidence, while v2.3 evaluates READY—always paired with an explicit non-guarantee disclaimer."*

---

### 4:15 – 5:00 | Rovo Release Readiness Agent, Integrations & Closing (`Open in Rovo` / `Integrations` / `Issue Panel`)
- **Show**:
  - Click **`Open in Rovo`** on Release Readiness (or summarize `ripplemap-impact-agent` + the **`release-readiness`** Rovo skill) explaining how Rovo orchestrates the 10 read-only tools and outputs the structured **10-section RELEASE READINESS REPORT**—and requires explicit confirmation (`confirmed: true`) before running `create-remediation-issue`.
  - Briefly open **Integrations** to highlight live probe transparency (`connected`, `awaiting_authorization`, `unavailable`, `manifest_configured`), `app.compatibility.confluence.required: false`, Teamwork Graph curated queries, and the **`ripplemap-mcp-server`** (`rovo:mcp`) exposing all 12 tools.
  - Mention the **`jira:issuePanel`** mount inside individual Jira tickets for in-context impact checks.
- **Closing Line**:
  > *"From early What-if simulation and event-driven Change Watch triggers to Change Review Passports, deterministic Release Readiness, and Rovo orchestration, RippleMap gives Atlassian teams one evidence-backed source of truth before change reaches production."*
