import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEMO_ANALYSES,
  DEMO_CHANGE_WATCH_INITIAL,
  DEMO_INTEGRATIONS,
  DEMO_PASSPORTS_INITIAL,
} from '../../static/ripplemap-ui/src/demo/sampleOrg';
import {
  canSwitchToLiveMode,
  classifyForgeError,
  deriveAppRuntimeState,
  FORGE_DEMO_STATUS_STRIP,
  getForgeErrorExplanation,
  getLiveModeDisabledTooltip,
  getModeIndicatorLabel,
  LOCAL_PREVIEW_BANNER_TEXT,
  LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP,
  LOCAL_PREVIEW_STATUS_STRIP,
  resolveHeroStatusCopy,
  resolveWorkspaceLabel,
  sanitizeDemoIntegrations,
} from '../../static/ripplemap-ui/src/services/environmentState';
import { runDemoReleaseReadiness } from '../../static/ripplemap-ui/src/services/releaseReadinessClient';

// Drive the real @forge/bridge runtime via a delegating globalThis.__bridge.callBridge host stub.
// Because @forge/bridge captures globalThis.__bridge.callBridge once on first import,
// delegating through mockCallBridge lets every test swap behavior cleanly — including
// testing bridge failures, timeouts, resolver errors, and Retry Connection recovery.
const mockGetContext = vi.fn();
const mockInvoke = vi.fn();

const delegatingCallBridge = (action: string, payload?: unknown) => {
  if (action === 'getContext') {
    return mockGetContext();
  }
  if (action === 'invoke') {
    const req = (payload || {}) as { functionKey?: string; payload?: unknown; metadata?: unknown };
    return mockInvoke(req.functionKey, req.payload, req.metadata);
  }
  return Promise.resolve(undefined);
};

import {
  detectForgeContext,
  fetchDashboardBootstrap,
  resetForgeBridgeCache,
} from '../../static/ripplemap-ui/src/services/bridgeClient';

const globalWithBridge = globalThis as {
  __bridge?: { callBridge?: (action: string, payload?: unknown) => unknown };
};

function attachForgeBridgeHost(): void {
  globalWithBridge.__bridge = { callBridge: delegatingCallBridge };
}

describe('RippleMap environment detection, Demo/Live isolation & startup reliability', () => {
  beforeEach(() => {
    delete globalWithBridge.__bridge;
    resetForgeBridgeCache();
    mockGetContext.mockReset();
    mockInvoke.mockReset();
  });

  afterEach(() => {
    delete globalWithBridge.__bridge;
    resetForgeBridgeCache();
  });

  it('1. Detects Google AI Studio / local browser preview honestly when Forge bridge host is absent', async () => {
    const ctx = await detectForgeContext();
    expect(ctx.inForgeRuntime).toBe(false);
    expect(ctx.bridgeHostDetected).toBe(false);
    expect(ctx.runtimeState).toBe('local_preview');
    expect(ctx.isIssuePanel).toBe(false);

    expect(canSwitchToLiveMode(ctx)).toBe(false);
    expect(getLiveModeDisabledTooltip(ctx)).toBe(LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP);
    expect(deriveAppRuntimeState(ctx, null)).toBe('local_preview');
    expect(resolveWorkspaceLabel({ runtimeState: 'local_preview', mode: 'demo' })).toBe(
      'Local Preview'
    );
    expect(getModeIndicatorLabel('local_preview', 'demo')).toEqual({
      label: 'LOCAL PREVIEW',
      className: 'preview',
    });
    expect(LOCAL_PREVIEW_BANNER_TEXT).toBe(
      "LOCAL PREVIEW — You're exploring RippleMap with sample engineering data. Open the installed Jira app to connect your workspace."
    );
    expect(LOCAL_PREVIEW_STATUS_STRIP).toBe(
      'LOCAL PREVIEW · SAMPLE DATA · FORGE NOT CONNECTED'
    );
  });

  it('2. Enters Forge Live Mode only when Forge bridge host exists and view.getContext() succeeds', async () => {
    attachForgeBridgeHost();
    mockGetContext.mockResolvedValueOnce({
      moduleKey: 'ripplemap-global-page',
      cloudId: 'cloud-123',
      siteUrl: 'https://acme.atlassian.net',
      extension: { type: 'jira:globalPage' },
    });

    const ctx = await detectForgeContext();
    expect(ctx.inForgeRuntime).toBe(true);
    expect(ctx.bridgeHostDetected).toBe(true);
    expect(ctx.runtimeState).toBe('forge_live');
    expect(ctx.isIssuePanel).toBe(false);
    expect(ctx.siteUrl).toBe('https://acme.atlassian.net');
    expect(canSwitchToLiveMode(ctx)).toBe(true);
    expect(getLiveModeDisabledTooltip(ctx)).toBeUndefined();
    expect(
      resolveWorkspaceLabel({
        runtimeState: 'forge_live',
        mode: 'live',
        siteUrl: ctx.siteUrl,
      })
    ).toBe('acme.atlassian.net');
    expect(getModeIndicatorLabel('forge_live', 'live')).toEqual({
      label: 'LIVE',
      className: 'live',
    });
  });

  it('3. Classifies Forge bridge initialization failures inside Jira as forge_error (never local_preview or forge_live)', async () => {
    attachForgeBridgeHost();
    mockGetContext.mockRejectedValueOnce(new Error('Host bridge getContext failed'));

    const ctx = await detectForgeContext();
    expect(ctx.inForgeRuntime).toBe(false);
    expect(ctx.bridgeHostDetected).toBe(true);
    expect(ctx.runtimeState).toBe('forge_error');
    expect(ctx.errorCategory).toBe('bridge_init');
    expect(canSwitchToLiveMode(ctx)).toBe(false);
    expect(deriveAppRuntimeState(ctx, null)).toBe('forge_error');
    expect(getForgeErrorExplanation('bridge_init').title).toContain('Bridge');
  });

  it('3b. Classifies Forge bridge timeouts accurately as timeout error', async () => {
    attachForgeBridgeHost();
    mockGetContext.mockImplementationOnce(() => new Promise(() => {}));

    const ctx = await detectForgeContext(25);
    expect(ctx.inForgeRuntime).toBe(false);
    expect(ctx.bridgeHostDetected).toBe(true);
    expect(ctx.runtimeState).toBe('forge_error');
    expect(ctx.errorCategory).toBe('timeout');
    expect(getForgeErrorExplanation('timeout').label).toBe('TIMEOUT');
  });

  it('4. Reports resolver/bootstrap failures honestly as forge_error with category classification', async () => {
    attachForgeBridgeHost();
    mockGetContext.mockResolvedValueOnce({
      moduleKey: 'ripplemap-global-page',
      siteUrl: 'https://acme.atlassian.net',
    });
    const ctx = await detectForgeContext();
    expect(ctx.runtimeState).toBe('forge_live');

    mockInvoke.mockResolvedValueOnce({
      ok: false,
      error: '403 Forbidden: Missing read:jira-work permission',
    });
    await expect(fetchDashboardBootstrap()).rejects.toThrow(/403 Forbidden/);

    const authCategory = classifyForgeError(
      new Error('403 Forbidden: Missing read:jira-work permission'),
      'bootstrap'
    );
    expect(authCategory).toBe('authorization');
    expect(
      deriveAppRuntimeState(ctx, {
        category: authCategory,
        message: '403 Forbidden',
      })
    ).toBe('forge_error');
    expect(
      resolveHeroStatusCopy({
        runtimeState: 'forge_error',
        mode: 'live',
        jiraStatus: 'unavailable',
      }).isJiraConnected
    ).toBe(false);

    const backendCategory = classifyForgeError(
      new Error('Resolver "getDashboardData" failed with HTTP 502'),
      'bootstrap'
    );
    expect(backendCategory).toBe('backend_load');
  });

  it('5. Recovers cleanly when Retry Connection runs after a failed initialization', async () => {
    attachForgeBridgeHost();

    // First attempt fails during bridge initialization
    mockGetContext.mockRejectedValueOnce(new Error('Temporary bridge disconnect'));
    const failedCtx = await detectForgeContext();
    expect(failedCtx.runtimeState).toBe('forge_error');
    expect(failedCtx.inForgeRuntime).toBe(false);

    // Retry succeeds and live resolver loads workspace data
    resetForgeBridgeCache();
    mockGetContext.mockResolvedValueOnce({
      moduleKey: 'ripplemap-issue-panel',
      siteUrl: 'https://acme.atlassian.net',
      extension: { type: 'jira:issuePanel', issue: { key: 'ACME-12' } },
    });
    const recoveredCtx = await detectForgeContext();
    expect(recoveredCtx.runtimeState).toBe('forge_live');
    expect(recoveredCtx.inForgeRuntime).toBe(true);
    expect(recoveredCtx.isIssuePanel).toBe(true);
    expect(recoveredCtx.contextIssueKey).toBe('ACME-12');

    mockInvoke.mockResolvedValueOnce({
      ok: true,
      data: {
        history: [],
        activity: [],
        settings: {},
        issues: [],
        integrations: [
          {
            id: 'jira',
            name: 'Jira Cloud REST API',
            status: 'connected',
            detail: 'Connected as Live User',
            lastCheckedAt: '2026-12-21T00:00:00Z',
            scopesRequired: ['read:jira-work'],
          },
        ],
      },
    });
    const bootstrap = await fetchDashboardBootstrap();
    expect(bootstrap.integrations[0].status).toBe('connected');
    expect(
      resolveHeroStatusCopy({
        runtimeState: recoveredCtx.runtimeState,
        mode: 'live',
        jiraStatus: bootstrap.integrations[0].status,
      })
    ).toEqual({
      text: 'Jira Connected',
      tone: 'connected',
      isJiraConnected: true,
    });
  });

  it('6. Keeps Demo / Local Preview integration indicators honest and never claims Jira Connected', () => {
    const jira = DEMO_INTEGRATIONS.find((i) => i.id === 'jira');
    const confluence = DEMO_INTEGRATIONS.find((i) => i.id === 'confluence');
    const tg = DEMO_INTEGRATIONS.find((i) => i.id === 'teamwork_graph');
    const rovo = DEMO_INTEGRATIONS.find((i) => i.id === 'rovo_agent');
    const mcp = DEMO_INTEGRATIONS.find((i) => i.id === 'rovo_mcp');

    expect(jira?.status).toBe('not_connected');
    expect(confluence?.status).toBe('not_connected');
    expect(tg?.status).toBe('not_connected');
    expect(rovo?.status).toBe('manifest_configured');
    expect(mcp?.status).toBe('manifest_configured');
    expect(DEMO_INTEGRATIONS.some((i) => i.status === 'connected')).toBe(false);

    // Even if passed connected fixtures, sanitizeDemoIntegrations keeps Demo strictly disconnected
    const sanitized = sanitizeDemoIntegrations([
      { ...jira!, status: 'connected' },
      { ...rovo!, status: 'connected' },
    ]);
    expect(sanitized[0].status).toBe('not_connected');
    expect(sanitized[1].status).toBe('manifest_configured');

    // Hero status strip honesty across all modes
    expect(
      resolveHeroStatusCopy({
        runtimeState: 'local_preview',
        mode: 'demo',
        jiraStatus: 'connected',
      }).text
    ).toBe(LOCAL_PREVIEW_STATUS_STRIP);
    expect(
      resolveHeroStatusCopy({
        runtimeState: 'forge_live',
        mode: 'demo',
        jiraStatus: 'connected',
      }).text
    ).toBe(FORGE_DEMO_STATUS_STRIP);
    expect(
      resolveHeroStatusCopy({
        runtimeState: 'forge_live',
        mode: 'live',
        jiraStatus: 'awaiting_authorization',
      })
    ).toEqual({
      text: 'Jira Permission Missing',
      tone: 'warning',
      isJiraConnected: false,
    });
    expect(
      resolveHeroStatusCopy({
        runtimeState: 'forge_live',
        mode: 'live',
        jiraStatus: 'unavailable',
      })
    ).toEqual({
      text: 'Jira Unavailable',
      tone: 'danger',
      isJiraConnected: false,
    });

    // Demo release readiness classifications remain intact using explicit fixtures
    const v24 = runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    });
    const v23 = runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.3',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    });
    expect(v24.classification).toBe('NOT_READY');
    expect(v23.classification).toBe('READY');
  });
});
