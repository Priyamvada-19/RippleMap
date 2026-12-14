# Codegeist 2026 Submission Checklist & Integration Status

## Suggested Devpost Screenshots
1. **Overview Dashboard**: KPI summary, High-Risk Dependencies, Team Impact Summary, Risk Trend chart.
2. **Impact Explorer (Graph + Drawer)**: Interactive dark-canvas dependency graph centered on `PAY-104` with solid vs dashed edges and Node Details Drawer open on `CHK-218`.
3. **Risk Analysis**: Deterministic 6-factor scoring table, separate Confidence indicator, and entity risk register.
4. **Confirmed Remediation Modal**: `Create Jira Task` confirmation dialog showing target project, summary, and `Relates to PAY-104` link.
5. **Jira Issue Panel (`jira:issuePanel`)**: Compact panel mounted inside a Jira issue showing downstream impact and one-click action buttons.
6. **Settings & Integration Health**: Transparent status for Jira, Confluence, Teamwork Graph, Rovo Agent, and Rovo MCP.

## Manual Atlassian Setup Required Before Deployment
1. Ensure Node.js `^22.23.4 || ^24.22.1 || >=26.12.1` is active when running `@forge/cli@16.0.0` (required for `app.rovo` schema validation).
2. Run `forge login` and `forge register` to replace the placeholder `app.id` (`00000000-...`) in `manifest.yml` with your real Forge App ARI.
3. Run `forge lint`, `npm run build`, `forge deploy`, and `forge install` against a Jira Cloud development site (`app.compatibility.jira.required: true`).
4. Optionally install/grant Confluence Cloud access (`app.compatibility.confluence.required: false`) and Teamwork Graph Preview scopes (`read:graph:*`) in site admin permissions.
5. Verify **Rovo** product activation on the target Atlassian site before testing `rovo:agent` (`ripplemap-impact-agent`) and `rovo:mcp` (`ripplemap-mcp-server`).

## Integration Status & Known Limitations
- **Pre-deployment status**: All backend services, resolvers, actions, Custom UI bundle, and unit/mocked integration tests are complete and passing locally. Live Atlassian Cloud integrations (Jira, Confluence, KVS, Teamwork Graph, Rovo Agent, Rovo MCP) have **not** yet been tested against a live Atlassian Cloud site.
- **Teamwork Graph Preview**: If the target tenant does not have Teamwork Graph enabled or lacks admin consent, RippleMap reports `awaiting_authorization`, `partial`, or `unavailable` and continues operating cleanly with Jira-derived relationships.
- **Multi-product compatibility**: Because `confluence.required` is `false`, Jira-only sites can install RippleMap without Confluence; Confluence search gracefully degrades when absent or unauthorized.
- **Demo Mode isolation**: Outside Forge (local browser preview), the UI runs in isolated **Demo Mode** (`DEMO WORKSPACE — SAMPLE DATA`) and never writes to live Jira or `@forge/kvs`.
