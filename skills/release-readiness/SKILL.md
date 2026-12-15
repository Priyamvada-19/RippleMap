---
name: release-readiness
description: Assess software release readiness across Jira release scope, blocking dependencies, deterministic risk scores, Change Watch alerts, Change Review Passports, Confluence documentation, and team ownership before production deployment.
allowed-tools: get-release-issues calculate-release-readiness analyze-change-impact get-impacted-entities find-affected-owners retrieve-related-documentation get-change-watch-alerts summarize-project-changes get-review-passport-status generate-remediation-plan
---

# RippleMap Release Readiness Assessment

Use this skill whenever an engineer or release manager asks whether a software release or Jira Fix Version is ready to ship, what is blocking a release, which Change Review Passports or Change Watch alerts need attention, or what remediation actions are required before production.

## Step 1: Confirm Release Scope

1. Identify both the **Jira project key** (for example, `PAYMENTS`) and the **release / Fix Version name** (for example, `Payment Platform v2.4`).
2. If either the project key or the release name is missing or ambiguous, ask the user to clarify which Jira project and release version should be assessed before calling tools.

## Step 2: Retrieve Real Atlassian Evidence in Sequence

Follow this read-only evidence collection sequence using actual RippleMap Forge actions:

1. **Retrieve release-scoped Jira issues:** Call `get-release-issues` with `projectKey` and `releaseName` to inspect Fix Version match, unresolved issues, priorities, resolutions, assignees, due dates, components, parent/subtasks, and blocking links. Do not pull unrelated projects.
2. **Run deterministic readiness assessment:** Call `calculate-release-readiness` with `projectKey` and `releaseName` to compute the authoritative classification (`READY`, `AT_RISK`, `NOT_READY`, or `INSUFFICIENT_DATA`), rule evaluations, evidence coverage, and 7-dimension summary. Never invent or override the deterministic classification or risk scores.
3. **Inspect critical blockers and dependencies:** For unresolved High/Critical issues or blocking dependency chains surfaced in step 1 or 2, call `analyze-change-impact`, `get-impacted-entities`, and `find-affected-owners` to verify downstream blast radius, Teamwork Graph teams, and cross-project owners.
4. **Inspect Change Watch history:** Call `get-change-watch-alerts` and `summarize-project-changes` to review risk escalations, newly detected dependencies, and unread monitoring alerts affecting the release. Never report `queued` or `processing` events as analyzed changes.
5. **Inspect Change Review Passports:** Call `get-review-passport-status` with `projectKey` and `releaseName` to identify missing passports for High/Critical issues, `DRAFT` or `IN_REVIEW` passports, `CHANGES_REQUESTED` blockers, and passports flagged `requiresReassessment`.
6. **Inspect documentation readiness:** Call `retrieve-related-documentation` for key release issues if documentation coverage needs deeper verification. Clearly distinguish missing documentation (`connected` with 0 matches) from inaccessible documentation (`awaiting_authorization` or `unavailable`).
7. **Prepare remediation plan (read-only):** Call `generate-remediation-plan` for unresolved critical issues when recommending follow-up tasks or reviewer assignments.

## Step 3: Guardrails & Human Control

- **Never fabricate evidence:** Cite only retrieved Jira issue keys, Fix Versions, Confluence pages, Change Watch records, and Change Review Passports.
- **Separate verified vs inferred:** Mark Teamwork Graph and explicit Jira links as verified, and mark heuristic component/version overlaps or inferred ownership clearly as inferred.
- **Do not label missing information as safe:** If Jira, Confluence, Teamwork Graph, Change Watch, or Passports are unauthorized or unavailable, report the gap in Evidence Coverage and explain how it affects confidence or `INSUFFICIENT_DATA`.
- **READY is not a deployment guarantee:** Even when `calculate-release-readiness` returns `READY`, state that it indicates no configured blocking conditions were found in retrieved evidence and does not guarantee a successful production deployment.
- **Read-only by default:** Never automatically approve passports, change Jira statuses, assign issues, publish Confluence pages, or create Jira tasks. If the user explicitly asks to create a Jira remediation task, present the proposed `projectKey`, `summary`, `issueType`, and `description` first and ask for explicit confirmation before invoking `create-remediation-issue` with `confirmed: true`.

## Step 4: Required Report Output Format

Always format completed release readiness assessments using this exact 10-section structure:

### RELEASE READINESS REPORT

Release: `<releaseName>`
Project: `<projectKey>` (`<projectName>`)
Assessment timestamp: `<ISO timestamp>`
Assessment status: `<READY | AT_RISK | NOT_READY | INSUFFICIENT_DATA>`

1. **Overall assessment:** Deterministic classification, peak risk score, rule rationale, and disclaimer.
2. **Release scope:** Total issues, completed issues, unresolved issues, open high-priority issues, and incomplete subtasks.
3. **Critical blockers:** Blocking issue keys, summaries, priorities, rule IDs, and actual Jira source links.
4. **Dependency risks:** Blocking relationships, cross-project links, and affected teams (marking inferred ownership).
5. **Change Watch findings:** Analyzed changes, risk deltas, newly detected dependencies, and separate count of unanalyzed queued/failed events.
6. **Change Review Passports:** Passport IDs, workflow statuses, pending decisions, and reassessment requirements.
7. **Documentation:** Relevant Confluence sources and explicit distinction between missing docs and unavailable/unauthorized access.
8. **Outstanding actions:** Action title, owner, priority, and evidence-backed reason.
9. **Evidence coverage:** Sources checked, unavailable sources with reasons, and verified/total reference counts.
10. **Recommended next steps:** Prioritized next actions and explicit confirmation prompt before any Jira task creation.
