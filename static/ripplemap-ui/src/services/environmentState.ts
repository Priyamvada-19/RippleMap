import type { IntegrationHealthState, IntegrationStatus } from '../types';

export type AppRuntimeState = 'local_preview' | 'forge_live' | 'forge_error';

export type ForgeErrorCategory =
  | 'bridge_init'
  | 'authorization'
  | 'backend_load'
  | 'timeout'
  | 'unknown';

export interface ForgeRuntimeContextLike {
  inForgeRuntime: boolean;
  runtimeState: AppRuntimeState;
  bridgeHostDetected: boolean;
  siteUrl?: string;
}

export const LOCAL_PREVIEW_BANNER_TEXT =
  "LOCAL PREVIEW — You're exploring RippleMap with sample engineering data. Open the installed Jira app to connect your workspace.";

export const LOCAL_PREVIEW_STATUS_STRIP =
  'LOCAL PREVIEW · SAMPLE DATA · FORGE NOT CONNECTED';

export const FORGE_DEMO_STATUS_STRIP =
  'SAMPLE ORG (DEMO) · SAMPLE DATA · LIVE JIRA NOT QUERIED';

export const LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP =
  'Live Mode is available inside the installed Jira Forge app.';

export function classifyForgeError(
  err: unknown,
  phase: 'bridge' | 'bootstrap' = 'bootstrap'
): ForgeErrorCategory {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const lower = message.toLowerCase();

  if (
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort')
  ) {
    return 'timeout';
  }

  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauthorized') ||
    lower.includes('forbidden') ||
    lower.includes('permission') ||
    lower.includes('consent') ||
    lower.includes('scope') ||
    lower.includes('auth')
  ) {
    return 'authorization';
  }

  if (
    phase === 'bridge' ||
    lower.includes('bridge') ||
    lower.includes('getcontext') ||
    lower.includes('host')
  ) {
    return 'bridge_init';
  }

  if (
    phase === 'bootstrap' ||
    lower.includes('resolver') ||
    lower.includes('fetch') ||
    lower.includes('network') ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('503')
  ) {
    return 'backend_load';
  }

  return 'unknown';
}

export function getForgeErrorExplanation(category: ForgeErrorCategory): {
  title: string;
  label: string;
  guidance: string;
} {
  switch (category) {
    case 'bridge_init':
      return {
        title: 'Forge Bridge Initialization Failed',
        label: 'BRIDGE INITIALIZATION',
        guidance:
          'RippleMap detected the Jira Forge host, but the Custom UI bridge could not initialize context. Refresh Jira or verify the app version is properly deployed.',
      };
    case 'authorization':
      return {
        title: 'Workspace Authorization Required',
        label: 'AUTHORIZATION',
        guidance:
          'Your Atlassian session or app permissions do not currently allow RippleMap to read workspace data. Confirm app consent, Browse Projects permission, and deployed manifest scopes.',
      };
    case 'timeout':
      return {
        title: 'Forge Host Timed Out',
        label: 'TIMEOUT',
        guidance:
          'The Atlassian Forge runtime or backend resolver did not respond in time. Retry the connection to re-establish your workspace session.',
      };
    case 'backend_load':
      return {
        title: 'Unable to Load Workspace Data',
        label: 'BACKEND LOADING',
        guidance:
          'RippleMap connected to the Forge host, but the initial backend resolver request failed. No demo data was substituted. Retry the connection or check Forge app logs.',
      };
    default:
      return {
        title: 'Forge Connection Error',
        label: 'CONNECTION ERROR',
        guidance:
          'An unexpected error prevented RippleMap from completing its Live Mode startup inside Jira.',
      };
  }
}

export function canSwitchToLiveMode(ctx: ForgeRuntimeContextLike): boolean {
  return ctx.inForgeRuntime && ctx.runtimeState === 'forge_live';
}

export function getLiveModeDisabledTooltip(ctx: ForgeRuntimeContextLike): string | undefined {
  if (canSwitchToLiveMode(ctx)) return undefined;
  if (ctx.runtimeState === 'forge_error') {
    return 'Forge connection failed. Use Retry Connection to reconnect to Live Mode.';
  }
  return LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP;
}

export function deriveAppRuntimeState(
  ctx: ForgeRuntimeContextLike,
  bootstrapError: { category: ForgeErrorCategory; message: string } | null
): AppRuntimeState {
  if (bootstrapError && (ctx.bridgeHostDetected || ctx.inForgeRuntime)) {
    return 'forge_error';
  }
  if (ctx.runtimeState === 'forge_error') {
    return 'forge_error';
  }
  if (ctx.inForgeRuntime && ctx.runtimeState === 'forge_live') {
    return 'forge_live';
  }
  return 'local_preview';
}

export function resolveWorkspaceLabel(params: {
  runtimeState: AppRuntimeState;
  mode: 'live' | 'demo';
  liveSiteBaseUrl?: string;
  siteUrl?: string;
}): string {
  if (params.runtimeState === 'local_preview') {
    return 'Local Preview';
  }
  if (params.runtimeState === 'forge_error') {
    return 'Forge Error';
  }
  if (params.mode === 'demo') {
    return 'Sample Org (Demo)';
  }
  const rawUrl = params.liveSiteBaseUrl || params.siteUrl;
  if (!rawUrl) return 'Atlassian Cloud';
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return rawUrl;
  }
}

export function resolveHeroStatusCopy(params: {
  runtimeState: AppRuntimeState;
  mode: 'live' | 'demo';
  jiraStatus?: IntegrationHealthState;
}): {
  text: string;
  tone: 'neutral' | 'connected' | 'warning' | 'danger';
  isJiraConnected: boolean;
} {
  if (params.runtimeState === 'local_preview') {
    return {
      text: LOCAL_PREVIEW_STATUS_STRIP,
      tone: 'neutral',
      isJiraConnected: false,
    };
  }
  if (params.runtimeState === 'forge_error') {
    return {
      text: 'FORGE CONNECTION ERROR · NOT CONNECTED',
      tone: 'danger',
      isJiraConnected: false,
    };
  }
  if (params.mode === 'demo') {
    return {
      text: FORGE_DEMO_STATUS_STRIP,
      tone: 'neutral',
      isJiraConnected: false,
    };
  }
  if (params.jiraStatus === 'connected') {
    return {
      text: 'Jira Connected',
      tone: 'connected',
      isJiraConnected: true,
    };
  }
  if (params.jiraStatus === 'awaiting_authorization') {
    return {
      text: 'Jira Permission Missing',
      tone: 'warning',
      isJiraConnected: false,
    };
  }
  if (params.jiraStatus === 'partial') {
    return {
      text: 'Jira Partial',
      tone: 'warning',
      isJiraConnected: false,
    };
  }
  return {
    text: 'Jira Unavailable',
    tone: 'danger',
    isJiraConnected: false,
  };
}

export function sanitizeDemoIntegrations(
  integrations: IntegrationStatus[]
): IntegrationStatus[] {
  return integrations.map((item) => {
    if (item.id === 'rovo_agent' || item.id === 'rovo_mcp') {
      return {
        ...item,
        status: 'manifest_configured',
      };
    }
    return {
      ...item,
      status: 'not_connected',
    };
  });
}

export function getModeIndicatorLabel(
  runtimeState: AppRuntimeState,
  mode: 'live' | 'demo'
): { label: string; className: 'live' | 'demo' | 'preview' | 'error' } {
  if (runtimeState === 'local_preview') {
    return { label: 'LOCAL PREVIEW', className: 'preview' };
  }
  if (runtimeState === 'forge_error') {
    return { label: 'FORGE ERROR', className: 'error' };
  }
  if (mode === 'live') {
    return { label: 'LIVE', className: 'live' };
  }
  return { label: 'DEMO DATA', className: 'demo' };
}
