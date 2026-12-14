import React from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { HealthBadge } from '../components/StatusBadge';
import type { IntegrationStatus } from '../types';

interface IntegrationsPageProps {
  mode: 'live' | 'demo';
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
      'Retrieve issues, links, parent/subtasks, components, and fixVersions',
      'Discover cross-project coupling via JQL',
      'Create remediation tasks with explicit user confirmation',
    ],
    guidance:
      'Required host product (`app.compatibility.jira.required: true`). Ensure the user holds Browse Projects and Create Issues permissions.',
  },
  confluence: {
    displayName: 'Confluence',
    capabilities: [
      'Search related specifications, runbooks, and architecture pages via CQL',
      'Surface documentation drift risk and last-modified timestamps',
    ],
    guidance:
      'Optional companion product (`app.compatibility.confluence.required: false`). If Confluence is absent or unconsented, Jira impact reviews continue unaffected.',
  },
  teamwork_graph: {
    displayName: 'Teamwork Graph',
    capabilities: [
      'Curated GraphQL traversals: atlassianUserInTeams, atlassianUserGoalsAndProjects, atlassianUserPullRequests, atlassianTeamMembers',
      'Connects contributors to Atlassian Teams, Goals, and Pull Requests',
    ],
    guidance:
      'Teamwork Graph is an Atlassian Preview capability. Requires admin consent for granular `read:graph:*` scopes and user-context access (`api.asUser()`).',
  },
  rovo_agent: {
    displayName: 'Rovo Agent',
    capabilities: [
      'Conversational change-impact reviews via ripplemap-impact-agent',
      'Separates 5 read-only GET actions from confirmation-gated task creation',
    ],
    guidance:
      'Declared in manifest (`rovo:agent`). Manifest presence alone does not guarantee live site enablement; verify directly in Rovo on an enabled Atlassian Cloud site.',
  },
  rovo_mcp: {
    displayName: 'Atlassian MCP',
    capabilities: [
      'Exposes 6 RippleMap actions through ripplemap-mcp-server (`rovo:mcp`)',
      'Enables compatible external agents to query dependencies and remediation plans',
    ],
    guidance:
      'Preview capability (`rovo:mcp` with `app.rovo` discovery metadata). Verify availability in Rovo Studio or an authenticated MCP client after deployment.',
  },
};

export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({
  mode,
  integrations,
  isRefreshing,
  error,
  onRefreshHealth,
}) => {
  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      <section className="rm-card-compact rm-flex-between" style={{ flexWrap: 'wrap' }}>
        <div className="rm-flex-center">
          <ShieldCheck size={16} color="var(--rm-primary)" />
          <div>
            <strong style={{ fontSize: 13 }}>Workspace connection health</strong>
            <div className="rm-muted" style={{ fontSize: 12 }}>
              {mode === 'demo'
                ? 'Showing Demo Workspace connection profile. Switch to Live Mode in Jira to probe real endpoints.'
                : 'Live status from Forge backend probes. Manifest-only modules are marked as not runtime-verified.'}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          onClick={onRefreshHealth}
          disabled={isRefreshing || mode === 'demo'}
          title={mode === 'demo' ? 'Switch to Live Mode to run live connection probes' : 'Re-check integrations'}
        >
          <RefreshCw size={13} />
          {isRefreshing ? 'Checking...' : 'Check connections'}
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
              <div className="rm-flex-between">
                <h2 className="rm-card-title" style={{ fontSize: 15 }}>
                  {meta?.displayName || intg.name}
                </h2>
                <HealthBadge status={intg.status} />
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--rm-text-secondary)' }}>{intg.detail}</div>

              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Capabilities</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                  {(meta?.capabilities ?? []).map((cap) => (
                    <li key={cap} style={{ marginBottom: 2 }}>{cap}</li>
                  ))}
                </ul>
              </div>

              <div>
                <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Permissions & scopes</div>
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
                <strong>Guidance:</strong> {meta?.guidance}
                <div className="rm-muted rm-mono" style={{ fontSize: 10.5, marginTop: 4 }}>
                  Last check: {new Date(intg.lastCheckedAt).toLocaleString()}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
