# RippleMap — 5-Minute Hackathon Demo Script

## Storyline: Preventing a Checkout Outage Before `PAY-104` Merges

### 0:00 – 0:45 | Problem & Overview
- Open **RippleMap** from Jira Apps (`jira:globalPage`) — or open **Demo Workspace** (`PAY-104`).
- Point out the header: *"RippleMap — Understand the impact before it spreads."*
- Highlight the 5 KPI cards, High-Risk Dependencies, Team Impact Summary, and the Risk Trend chart.
- Explain why isolated Jira tickets hide cross-team blast radius across Confluence specs, API gateways, and downstream checkout flows.

### 0:45 – 2:15 | Interactive Impact Explorer (`PAY-104`)
- Navigate to **Impact Explorer** and select **`PAY-104`** (*Update payment authentication flow*).
- Show the **Interactive Dependency Graph**:
  - Pan, zoom, drag nodes, and filter between **Verified Relationships** (solid lines) and **Inferred Signals** (dashed amber line to `PAY-119`).
  - Point out 1st-hop verified links (`AUTH-42`, `CHK-218`), 2nd-hop (`PLAT-89`), Confluence docs (`Payment Auth Gateway API v3 Spec`), PR `#412`, and the Q4 Checkout Reliability Goal.
  - Click **`CHK-218`** to open the **Node Details Drawer** showing impact explanation, stale status (24 days untouched), owner (`Elena Vance`), and supporting evidence.

### 2:15 – 3:15 | Explainable Risk Intelligence & 4 Core Questions
- Inspect the right panel's **Four Core Questions** (*What, Why, Who, What Next*).
- Open **Risk Analysis** to show the deterministic 6-factor scoring breakdown (`82/100 Critical`, separate `89% High Confidence`), entity filters, and Confluence documentation drift.

### 3:15 – 4:15 | Jira Issue Panel & Confirmed Remediation Task Creation
- Show the **Action Recommendations** (Security Review in `AUTH`, Escalate `CHK-218`, Missing QA Regression Task, Confluence Spec Update).
- Click **Create Jira Task** on *Request Security Review for PAY-104*.
- Highlight the **explicit confirmation modal** displaying target project (`AUTH`), issue type (`Task`), summary, evidence rationale, and `Relates to PAY-104` link.
- Confirm creation (in Live Mode, opens the real created Jira issue; in Demo Mode, logs `[DEMO SIMULATION]`).
- Show the **Activity** page recording the audit trail.

### 4:15 – 5:00 | Integration Health, Rovo Agent & Teamwork Graph
- Open **Settings** to show transparent **Integration Health** for Jira Cloud, Confluence (`required: false` multi-product compatibility), Teamwork Graph (`read:graph:*` Preview scopes with graceful fallback), Rovo Agent, and Rovo MCP.
- Explain how the **RippleMap Change Intelligence Agent** (`rovo:agent`) and **Rovo MCP server** (`rovo:mcp`) reuse the same verified backend actions (`analyze-change-impact`, `get-impacted-entities`, `find-affected-owners`, `retrieve-related-documentation`, `generate-remediation-plan`, and confirmation-gated `create-remediation-issue`).
