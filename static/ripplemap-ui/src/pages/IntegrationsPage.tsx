import React from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { HealthBadge } from '../components/StatusBadge';
import type { AppRuntimeState } from '../services/environmentState';
import type { IntegrationStatus } from '../types';

interface IntegrationsPageProps {
  mode: 'live' | 'demo';
  runtimeState?: AppRuntimeState;
  integrations: IntegrationStatus[];
  isRefreshing: boolean;
  error: string | null;
  onRefreshHealth: () => void;
}

const INTEGRATION_META: Record<
  IntegrationStatus['id'],
  {
    displayName: string;
    capabilities: string[];
    guidance: string;
  }
> = {
  jira: {
    displayName: 'Jira Cloud',
    capabilities: [
      'Retrieve issues, issue links, parent/subtasks, components, and Fix Versions',
      'Discover cross-project coupling via JQL search',
      'Create remediation tasks only after explicit user confirmation',
    ],
    guidance:
      'Required host product (app.compatibility.jira.required: true). Users need Browse Projects and Create Issues permissions for full workflows.',
  },
  confluence: {
    displayName: 'Confluence',
    capabilities: [
      'Search related specifications, runbooks, and architecture pages via CQL',
      'Surface documentation drift risk and last-modified timestamps',
      'Publish approved Change Review Passports directly to a selected space (write:page:confluence)',
    ],
    guidance:
      'Optional companion product (app.compatibility.confluence.required: false). When Confluence is unavailable or unconsented, Jira reviews continue unaffected and inaccessible docs are never reported as missing docs.',
  },
  teamwork_graph: {
    displayName: 'Teamwork Graph',
    capabilities: [
      'Curated GraphQL traversals: atlassianUserInTeams, atlassianUserGoalsAndProjects, atlassianUserPullRequests, atlassianTeamMembers',
      'Connects contributors to Atlassian Teams, Goals, and Pull Requests',
    ],
    guidance:
      'Relationships from Teamwork Graph are marked Observed only when genuinely retrieved via user-context GraphQL (api.asUser()). Otherwise they are clearly flagged unavailable or permission missing.',
  },
  rovo_agent: {
    displayName: 'Rovo Agent',
    capabilities: [
      'Declared as ripplemap-impact-agent with the release-readiness skill',
      '12 registered actions: 11 read-only GET actions and 1 confirmation-gated CREATE action (create-remediation-issue)',
    ],
    guidance:
      'Declared in manifest.yml (rovo:agent + rovo:skill). Manifest presence alone does not confirm runtime enablement on every site; verify directly inside Rovo.',
  },
  rovo_mcp: {
    displayName: 'Atlassian MCP',
    capabilities: [
      'Exposes all 12 RippleMap actions through ripplemap-mcp-server (rovo:mcp)',
      'Allows compatible MCP clients and agents to query dependencies, Change Watch, Passports, and Release Readiness',
    ],
    guidance:
      'Configured in manifest.yml with app.rovo discovery metadata. Verify availability in Rovo Studio or an authenticated MCP client after deployment.',
  },
};

const MCP_TOOLS: Array<{ key: string; mode: 'GET' | 'CREATE'; purpose: string }> = [
  { key: 'analyze-change-impact', mode: 'GET', purpose: 'Full change-impact analysis with risk score, confidence, and evidence' },
  { key: 'get-impacted-entities', mode: 'GET', purpose: 'List direct, indirect, and inferred connected entities' },
  { key: 'find-affected-owners', mode: 'GET', purpose: 'Identify assignees, component leads, project leads, and teams' },
  { key: 'retrieve-related-documentation', mode: 'GET', purpose: 'Find related Confluence specs, runbooks, and architecture docs' },
  { key: 'generate-remediation-plan', mode: 'GET', purpose: 'Generate prioritized, evidence-backed remediation recommendations' },
  { key: 'create-remediation-issue', mode: 'CREATE', purpose: 'Create a remediation Jira task only with explicit confirmation' },
  { key: 'get-change-watch-alerts', mode: 'GET', purpose: 'Retrieve Change Watch alerts, risk increases, and dependency shifts' },
  { key: 'get-watch-subscriptions', mode: 'GET', purpose: 'List active Jira issue and project monitoring subscriptions' },
  { key: 'summarize-project-changes', mode: 'GET', purpose: 'Summarize recent Change Watch updates and deltas for a project' },
  { key: 'get-release-issues', mode: 'GET', purpose: 'Fetch Jira issues scoped to a project and Fix Version' },
  { key: 'get-review-passport-status', mode: 'GET', purpose: 'Check Change Review Passport statuses and reassessment flags' },
  { key: 'calculate-release-readiness', mode: 'GET', purpose: 'Run deterministic 7-dimension Release Readiness evaluation' },
];

export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({
  mode,
  runtimeState,
  integrations,
  isRefreshing,
  error,
  onRefreshHealth,
}) => {
  const isLocalPreview = runtimeState === 'local_preview';
  return (
    <div className="rm-list-stack" style={{ gap: 18 }}>
      <section className="rm-card rm-flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div className="rm-flex-center" style={{ alignItems: 'flex-start' }}>
          <ShieldCheck size={17} color="var(--rm-primary)" style={{ marginTop: 2, flexShrink: 0 }} />
          <div>
            <div className="rm-flex-center" style={{ gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 15, fontWeight: 600 }}>Connection transparency &amp; source provenance</strong>
              <span className={`rm-badge ${mode === 'demo' ? 'rm-badge-cobalt' : 'rm-badge-low'}`}>
                {isLocalPreview ? 'Local Preview · Not connected' : mode === 'demo' ? 'Demo data · Live not queried' : 'Live retrieved data'}
              </span>
            </div>
            <div className="rm-muted" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 3, maxWidth: '68ch' }}>
              {isLocalPreview
                ? 'Forge bridge is not present in this browser preview. Jira, Confluence, Teamwork Graph, Rovo, and MCP are not connected here — install and open RippleMap inside Jira Cloud to verify live connectivity.'
                : mode === 'demo'
                  ? 'Displaying the isolated Demo Mode connection profile. No live APIs are queried until you switch to Live Mode.'
                  : 'Reflecting live Forge backend probes. Manifest-declared capabilities that are not runtime-probed are marked Available / not configured.'}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          onClick={onRefreshHealth}
          disabled={isRefreshing || mode === 'demo'}
          title={
            isLocalPreview
              ? 'Live connection probes require the installed Jira Forge app.'
              : mode === 'demo'
                ? 'Switch to Live Mode to run live connection probes'
                : 'Re-check integrations'
          }
        >
          <RefreshCw size={13} />
          <span>{isRefreshing ? 'Checking...' : 'Check connections'}</span>
        </button>
      </section>

      {error && (
        <div className="rm-alert rm-alert-error">{error}</div>
      )}

      <div className="rm-grid-2">
        {integrations.map((intg) => {
          const meta = INTEGRATION_META[intg.id];
          return (
            <section key={intg.id} className="rm-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <h2 className="rm-card-title" style={{ fontSize: 16.5 }}>
                  {meta?.displayName || intg.name}
                </h2>
                <HealthBadge status={intg.status} />
              </div>

              <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--rm-text-secondary)' }}>{intg.detail}</div>

              <div>
                <div className="rm-section-kicker" style={{ marginBottom: 5 }}>Capabilities</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, lineHeight: 1.52, color: 'var(--rm-text-secondary)' }}>
                  {(meta?.capabilities ?? []).map((cap) => (
                    <li key={cap} style={{ marginBottom: 4 }}>{cap}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="rm-section-kicker" style={{ marginBottom: 4 }}>Required scopes</div>
                <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 4 }}>
                  {intg.scopesRequired.map((s) => (
                    <span key={s} className="rm-badge rm-badge-neutral rm-mono" style={{ fontSize: 10.5 }}>
                      {s}
                    </span>
                  ))}
                </div>
              </div>

              <div
                className="rm-card-compact"
                style={{ background: 'var(--rm-surface-subtle)', fontSize: 12, marginTop: 'auto' }}
              >
                <strong>Operational note:</strong> {meta?.guidance}
                <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginTop: 4 }}>
                  Last checked: {new Date(intg.lastCheckedAt).toLocaleString()}
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Accurate MCP Tool Catalog Matching manifest.yml */}
      <section className="rm-card">
        <div className="rm-card-header" style={{ flexWrap: 'wrap' }}>
          <div>
            <div className="rm-section-kicker">ripplemap-mcp-server · rovo:mcp</div>
            <h2 className="rm-editorial-heading" style={{ marginTop: 2 }}>
              Exposed MCP Tools ({MCP_TOOLS.length})
            </h2>
          </div>
          <span className="rm-muted rm-mono" style={{ fontSize: 11.5 }}>
            11 GET · 1 confirmation-gated CREATE
          </span>
        </div>

        <div className="rm-table-wrap">
          <table className="rm-table">
            <thead>
              <tr>
                <th>Tool Key</th>
                <th>Action Verb</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              {MCP_TOOLS.map((tool) => (
                <tr key={tool.key}>
                  <td className="rm-mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                    {tool.key}
                  </td>
                  <td>
                    <span
                      className={`rm-badge rm-mono ${
                        tool.mode === 'CREATE' ? 'rm-badge-high' : 'rm-badge-neutral'
                      }`}
                    >
                      {tool.mode}
                    </span>
                  </td>
                  <td style={{ color: 'var(--rm-text-secondary)' }}>{tool.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
