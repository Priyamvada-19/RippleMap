# RippleMap
### Every engineering change leaves a ripple. See where it travels.

<p align="center">
  <img src="assets/RippleMap_LandingPage.png" 
       alt="RippleMap Landing Page"
       width="100%">
</p>

**An Engineering Observatory for change impact intelligence, dependency discovery, risk analysis, and release confidence — built natively on Atlassian Forge.**

[![Built with Atlassian Forge](https://img.shields.io/badge/Built%20with-Atlassian%20Forge-1868DB?style=flat-square)](https://developer.atlassian.com/platform/forge/)
[![React](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Runtime-Node.js%2024-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Vite](https://img.shields.io/badge/Bundler-Vite-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Tests](https://img.shields.io/badge/Testing-Vitest-6E9F18?style=flat-square)](https://vitest.dev/)

---

## The problem isn't the change. It's everything the change touches.

A developer updates one Jira issue.

Seems harmless.

But that issue might be connected to three other services, an architectural specification, another team's deliverable, a pending release, and a dependency nobody has reviewed in weeks.

The actual impact is rarely contained within the issue being edited.

And yet, engineering teams often discover these consequences only after something breaks, a release gets delayed, or an overlooked dependency becomes everyone's problem.

**RippleMap exists to make those consequences visible before they become incidents.**

It connects engineering context across Jira, Confluence, Atlassian Teamwork Graph, and Rovo to help teams understand what a change affects, why it matters, who needs to know, and what should happen next.

Not another issue tracker.

Not another dashboard full of disconnected metrics.

An observatory for understanding how engineering decisions ripple across an organization.

---

## Imagine this.

Your team is preparing to modify `PAY-104`, an issue associated with the Payment Platform.

The change looks isolated.

RippleMap starts tracing its connections.

It discovers related Jira issues, follows downstream dependencies, identifies potentially affected components and teams, checks related documentation, and evaluates the risk associated with the change.

Suddenly, the original issue is no longer the whole story.

<details>
<summary><strong>What RippleMap helps uncover</strong></summary>

- A directly connected issue blocks the planned change.
- Another project depends on the affected component.
- A related Confluence specification may need review.
- A high-priority issue has an incomplete change review.
- A release contains unresolved dependencies.
- Certain relationships are inferred rather than explicitly verified.

</details>

Instead of leaving the engineering team to connect these dots manually, RippleMap turns the available evidence into an explainable impact analysis and a prioritized set of next steps.

**The goal is simple: understand the consequences before shipping the change.**

---

## What can RippleMap actually do?

RippleMap is organized around four questions.

| Question | What RippleMap does |
|---|---|
| What could this change affect? | Discovers direct and multi-hop dependencies across engineering entities. |
| Why is it connected? | Explains verified relationships separately from inferred signals. |
| Who needs to know? | Identifies affected owners, project leads, component leads and teams. |
| What should happen next? | Produces remediation recommendations, review records and release readiness assessments. |

### Explore the Observatory

#### 01. Engineering Pulse — The overview

Your engineering landscape, without the noise.

- Workspace-level engineering metrics.
- High-risk dependencies and attention-needed reviews.
- Change activity and risk trends.
- Release outlook and priority queue.
- Quick Jira issue lookup.
- Guided walkthrough using the sample `PAY-104` scenario.

#### 02. Impact Explorer — Follow the ripple

An interactive dependency graph that helps teams understand how changes propagate.

- Direct and indirect dependency paths.
- Verified and inferred relationship filters.
- Multi-hop graph traversal.
- Shortest-path propagation highlighting.
- Connected component analysis.
- Evidence explanations and node inspection.
- Clear distinction between observed relationships and inferred signals.

#### 03. Release Readiness — Should this ship?

A deterministic release decision centre that evaluates a Jira project and Fix Version.

Its seven assessment dimensions cover:

1. Issue completion.
2. Dependency readiness.
3. Risk assessment.
4. Change Watch activity.
5. Change Review Passport coverage.
6. Documentation readiness.
7. Team ownership and readiness.

Every assessment produces a structured explanation of blockers, warnings, evidence coverage and recommended next steps.

Possible outcomes:

- `READY`
- `AT_RISK`
- `NOT_READY`
- `INSUFFICIENT_DATA`

Importantly, `READY` does not guarantee a successful production deployment.

#### 04. Change Watch — Catch the ripple early

Proactive monitoring of watched Jira issues and projects.

- Event-driven monitoring through Forge triggers.
- Newly detected dependency changes.
- Risk score changes.
- Watch subscriptions.
- Attention-required notifications.
- Change activity summaries.

#### 05. Change Review Passports — Give important changes a paper trail

Structured, traceable engineering review records.

- Draft and review workflows.
- Reviewer discussions and decisions.
- Approval and verification states.
- Evidence snapshots.
- Staleness and reassessment tracking.
- JSON and print exports.
- Optional Confluence publishing.

Supported states include `DRAFT`, `IN_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `VERIFIED` and `ARCHIVED`.

#### 06. What-if Simulator — Explore before committing

Not every engineering decision needs to start with an actual Jira modification.

Simulate hypothetical changes using existing issues, projects, components or dependencies.

Compare baseline and hypothetical impact, inspect risk changes and save scenarios without modifying live Jira issues.

#### 07. Risk & Dependencies — Make risk explainable

A configurable, six-factor deterministic risk model evaluates engineering exposure.

Default weights:

| Risk factor | Weight |
|---|---:|
| Direct dependency impact | 30% |
| Cross-team impact | 20% |
| Priority and severity | 15% |
| Release and deadline proximity | 15% |
| Documentation and review gaps | 10% |
| Dependency staleness | 10% |

Risk severity and evidence confidence are evaluated separately.

Missing information does not automatically become evidence of risk. Instead, RippleMap makes evidence gaps visible.

#### 08. Activity & Integrations

- Chronological engineering activity.
- Review and monitoring events.
- Remediation task history.
- Jira and Confluence connection health.
- Teamwork Graph availability.
- Rovo and MCP integration status.
- Transparent reporting of unavailable or unauthorized integrations.

#### 09. Jira Issue Panel

RippleMap also lives directly inside Jira issues.

The contextual issue panel brings impact analysis, affected entities, risk insights and remediation actions closer to the developer's actual workflow.

---

## Beyond a dashboard: Rovo + MCP

RippleMap includes an Atlassian Rovo Agent, a dedicated `release-readiness` skill and a Forge MCP server.

The integration exposes 12 tools:

| Tool | Purpose |
|---|---|
| `analyze-change-impact` | Analyze the impact of a Jira issue. |
| `get-impacted-entities` | Retrieve affected engineering entities. |
| `find-affected-owners` | Identify affected owners and teams. |
| `retrieve-related-documentation` | Discover related Confluence documentation. |
| `generate-remediation-plan` | Generate prioritized remediation recommendations. |
| `create-remediation-issue` | Create a confirmed Jira remediation task. |
| `get-change-watch-alerts` | Retrieve monitoring alerts. |
| `get-watch-subscriptions` | Inspect active watch subscriptions. |
| `summarize-project-changes` | Summarize project-level changes. |
| `get-release-issues` | Retrieve release-scoped Jira issues. |
| `get-review-passport-status` | Inspect review and reassessment status. |
| `calculate-release-readiness` | Run the deterministic release assessment. |

The agent operates read-only by default.

Creating a Jira remediation task requires an explicit user confirmation. RippleMap does not silently turn recommendations into Jira writes.

---

## The engineering behind the intelligence

RippleMap deliberately separates deterministic engineering logic from AI-assisted interaction.

### Deterministic risk engine

Risk scores are calculated through configurable rules and weighted factors rather than generated by an LLM.

### Evidence-aware dependency engine

Relationships retain their provenance and semantics.

Examples include:

- `BLOCKS`
- `DEPENDS_ON`
- `DOCUMENTS`
- `BELONGS_TO`

Verified relationships and inferred signals are never presented as interchangeable facts.

### Evidence confidence

Evidence confidence is separate from risk severity.

If Confluence or Teamwork Graph is unavailable, RippleMap reports the limitation instead of pretending that no related documentation or relationships exist.

### Release governance

The release engine evaluates seven dimensions, applies explicit blocking rules and reports evidence coverage.

### Privacy-conscious storage

RippleMap uses Forge storage and implements personal-data reporting, account lifecycle handling and uninstall cleanup.

See [`docs/PRIVACY_POLICY.md`](docs/PRIVACY_POLICY.md) for the privacy implementation.

---

## Architecture & Technology

RippleMap is built as an Atlassian Forge application with a React-based Custom UI.

| Layer | Technology |
|---|---|
| Platform | Atlassian Forge |
| Frontend | React 18, TypeScript |
| UI bundling | Vite |
| Backend | Node.js 24, TypeScript |
| Forge APIs | `@forge/api`, `@forge/resolver`, `@forge/kvs` |
| Jira integration | Jira REST APIs and Forge bridge |
| Documentation | Confluence APIs and CQL |
| Organizational context | Atlassian Teamwork Graph |
| Agent capabilities | Atlassian Rovo |
| Tool interoperability | Forge MCP |
| Testing | Vitest |
| Styling | Custom CSS design system |

### Architecture at a glance

```text
                 RIPPLEMAP
                     |
          +----------+----------+
          |                     |
      CUSTOM UI              FORGE BACKEND
   React + TypeScript       Node.js + TypeScript
          |                     |
          |                Forge Resolvers
          |                     |
          +----------+----------+
                     |
          +----------+----------+
          |          |          |
         Jira    Confluence  Teamwork Graph
          |          |          |
          +----------+----------+
                     |
           IMPACT & RISK ENGINES
                     |
          +----------+----------+
          |          |          |
      Change Watch  Passports  Release Readiness
          |
      Forge Triggers
                     |
              ROVO + MCP
```

---

# Get RippleMap running

There are two ways to experience RippleMap.

**You can explore it immediately using Demo Mode, or install it into your own Atlassian environment to use Forge Live Mode.**

You do not need a Jira developer environment just to explore the standalone demo.

## Option A — Run locally in Demo Mode

This is the easiest way to explore the product.

### Prerequisites

Install the following:

| Requirement | Recommended version |
|---|---|
| Node.js | 24.x |
| npm | Bundled with Node.js |
| Git | Latest stable version |
| Code editor | VS Code recommended |
| Browser | Chrome, Edge or Firefox |

### Step 1. Clone the repository

```bash
git clone https://github.com/Priyamvada-19/RippleMap.git

cd RippleMap
```

### Step 2. Install dependencies

```bash
npm run setup
```

This installs both:

- Root/backend dependencies.
- React Custom UI dependencies.

### Step 3. Start the frontend

```bash
npm run dev:ui
```

Vite will display a local development URL, usually:

```text
http://localhost:5173
```

Open that URL in your browser.

RippleMap detects that it is running outside the installed Forge runtime and uses its standalone Demo Mode.

### Step 4. Explore the sample workspace

The sample organization contains four projects:

- `PAYMENTS`
- `AUTH`
- `CHECKOUT`
- `PLATFORM`

Start with the guided `PAY-104` walkthrough and explore the impact graph, risk analysis, release assessments, Change Watch and review workflows.

**Demo Mode uses sample data. It does not modify your Jira, Confluence or live Forge storage.**

### Step 5. Run the checks

Open another terminal from the project root.

```bash
# Backend TypeScript typecheck
npm run typecheck

# Frontend TypeScript typecheck
npm --prefix static/ripplemap-ui exec -- tsc --noEmit

# Run tests
npm test

# Build the complete application
npm run build
```

---

## Option B — Connect RippleMap to your own Jira workspace

Want to see the real engineering context?

Install RippleMap into your own Atlassian developer environment.

### Additional prerequisites

- An Atlassian Cloud site with Jira.
- Atlassian developer access and permission to install Forge apps.
- Node.js 24.x.
- Forge CLI (version 16.1.0 or later recommended).

### Step 1. Install Forge CLI

```bash
npm install -g @forge/cli@latest
```

Verify:

```bash
forge --version
```

### Step 2. Authenticate

```bash
forge login
```

Complete the Atlassian authentication process in your browser.

### Step 3. Validate the application

From the RippleMap repository root:

```bash
forge lint
```

### Step 4. Build the application

```bash
npm run build
```

This compiles the backend and builds the frontend bundle into:

```text
static/ripplemap-ui/dist
```

### Step 5. Deploy to development

```bash
forge deploy --environment development
```

If Forge reports that a major version approval is required because of a scope modification, review the requested scopes and acknowledge the applicable approval before continuing.

### Step 6. Install RippleMap into Jira

Replace the example domain with your own Atlassian Cloud site:

```bash
forge install --site YOUR-SITE.atlassian.net --product Jira --environment development
```

Follow the permission and installation prompts.

### Step 7. Upgrade after scope changes

If you add or change Forge permissions or modules, run:

```bash
forge install --upgrade --site YOUR-SITE.atlassian.net --product Jira --environment development
```

If you use Confluence integrations, install or upgrade the Confluence product installation as appropriate:

```bash
forge install --upgrade --site YOUR-SITE.atlassian.net --product Confluence --environment development
```

Confluence is optional. Jira remains the required product.

### Step 8. Open RippleMap in Jira

Navigate to Jira → Apps → RippleMap.

You can also access the contextual RippleMap Issue Panel inside supported Jira issues.

### Step 9. Use Forge Tunnel for local backend development

When changing backend code and testing it against your installed development app:

```bash
forge tunnel --environment development
```

Keep the terminal running while testing.

The tunnel redirects supported Forge requests from your installed development environment to your local code.

When you finish, press `Ctrl + C`.

---

## Demo Mode vs Forge Live Mode

One application. Two different environments. No pretend connections.

| Capability | Local Demo Mode | Forge Live Mode |
|---|---|---|
| Application UI | Yes | Yes |
| Sample engineering organization | Yes | Available as demo workspace |
| Real Jira issue access | No | Yes, when authorised |
| Real Jira dependency analysis | No | Yes |
| Confluence integration | Sample/demo context | When installed and authorised |
| Teamwork Graph | Sample/demo context | Subject to availability and authorisation |
| Forge storage | No live workspace writes | Yes |
| Jira remediation writes | No | Only after explicit confirmation |

### How does RippleMap choose the environment?

RippleMap detects whether it is running inside an installed Jira Forge runtime.

- **Local Preview Mode:** Standalone browser execution with sample data.
- **Forge Live Mode:** Runs inside Jira using the Forge bridge and backend resolvers.
- **Forge Connection Error:** Shows an honest connection error if the installed Forge environment cannot be reached.

Live Mode is not artificially enabled in a standalone browser.

### Important: Google AI Studio, GitHub and Jira are different

The three environments serve different purposes.

| Environment | What it represents |
|---|---|
| Google AI Studio | Development and UI iteration workspace |
| GitHub | Version-controlled source code and project distribution |
| Jira | Installed Forge application and its authorised live runtime |

Changes made in Google AI Studio do not automatically appear in GitHub or Jira unless you sync or push those changes and deploy the updated Forge application.

**If someone clones this GitHub repository, they receive the latest committed RippleMap code, not your private Jira workspace or your Google AI Studio session.**

They can explore the application locally in Demo Mode.

To use Live Mode, they must install their own copy into an authorised Atlassian environment and grant the required permissions.

No personal Jira credentials or workspace data are included as a substitute for their own authorisation.

---

## Configuration & Permissions

RippleMap declares its required Forge permissions in `manifest.yml`.

Key scopes include:

- `read:jira-work`
- `write:jira-work`
- `read:jira-user`
- `storage:app`
- `report:personal-data`
- `read:space:confluence`
- `write:page:confluence`
- `search:confluence`
- `read:confluence-content.summary`

Teamwork Graph scopes are also declared for supported organizational context.

Some capabilities depend on the Atlassian site's product availability, feature access, administrator consent and user permissions.

An unavailable integration is reported transparently rather than being represented as connected.

---

## Project Structure

```text
RippleMap/
│
├── manifest.yml
├── package.json
├── tsconfig.json
├── vitest.config.ts
│
├── src/
│   ├── index.ts
│   ├── models/
│   ├── storage/
│   ├── resolvers/
│   ├── actions/
│   └── services/
│       ├── jira/
│       ├── confluence/
│       ├── teamwork-graph/
│       ├── impact-engine/
│       ├── risk-engine/
│       ├── recommendations/
│       ├── simulator/
│       ├── change-watch/
│       ├── passport/
│       ├── release-readiness/
│       └── privacy/
│
├── static/
│   └── ripplemap-ui/
│       ├── index.html
│       ├── package.json
│       └── src/
│           ├── main.tsx
│           ├── App.tsx
│           ├── components/
│           ├── features/
│           ├── pages/
│           ├── services/
│           ├── styles/
│           └── demo/
│
├── resources/
│   └── rovo-agent-prompt.md
│
├── skills/
│   └── release-readiness/
│       └── SKILL.md
│
├── docs/
│   ├── DEMO_SCRIPT.md
│   ├── PRIVACY_POLICY.md
│   └── SUBMISSION_CHECKLIST.md
│
└── tests/
    ├── change-watch/
    ├── impact-engine/
    ├── integration/
    ├── passport/
    ├── privacy/
    ├── recommendations/
    ├── release-readiness/
    ├── resolvers/
    ├── risk-engine/
    ├── services/
    └── simulator/
```

---

## Engineering Principles

RippleMap is built around a few non-negotiable principles:

**Evidence over assumptions.** Verified relationships and inferred signals must remain distinguishable.

**Deterministic risk over invented certainty.** Risk scores come from explicit rules, not arbitrary AI-generated numbers.

**Read-only by default.** Recommendations do not become Jira writes without explicit confirmation.

**Transparency over fake integrations.** Missing permissions and unavailable services are reported honestly.

**Privacy by design.** Personal-data handling and app lifecycle cleanup are part of the architecture, not an afterthought.

---

## Testing & Verification

The repository includes Vitest unit and integration-style tests covering:

- Dependency propagation.
- Risk scoring.
- Release readiness.
- Change Watch.
- Change Review Passports.
- What-if simulations.
- Resolver validation and fallback.
- Privacy compliance.
- Integration availability.

Run:

```bash
npm test
npm run typecheck
npm run build
forge lint
```

These commands verify different parts of the project. Live integration behaviour should additionally be tested inside an appropriately configured Atlassian environment.

---

## Current Limitations

Some capabilities depend on the destination Atlassian environment.

- Teamwork Graph access depends on feature availability and authorisation.
- Confluence functionality requires the relevant Confluence installation and permissions.
- Rovo features require a compatible Rovo-enabled environment.
- MCP availability depends on the supported Atlassian integration environment.
- Live Jira data is not available in standalone Demo Mode.

These are environment-dependent capabilities, not reasons to fabricate successful connection states.

---

## Built for Atlassian Codegeist 2026

RippleMap explores a simple but consequential engineering idea:

**A change is never just a change to one issue. It is a decision that can travel across an entire engineering organization.**

By connecting impact analysis, explainable risk, proactive monitoring, engineering reviews and release governance, RippleMap aims to help teams make those decisions with better context.

If you explore one thing, start with the `PAY-104` walkthrough.

Follow the connections. Inspect the evidence. See what changes when one issue changes.

That's the ripple.

---

**Repository:** https://github.com/Priyamvada-19/RippleMap

**Built by:** ProsperX

*Every engineering change leaves a ripple. RippleMap helps you see where it travels.*
