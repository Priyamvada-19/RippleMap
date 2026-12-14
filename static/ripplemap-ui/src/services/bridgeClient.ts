import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  CreateTaskInput,
  CreateTaskResult,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  SavedWhatIfScenario,
  SettingsConfig,
  WatchSubscription,
  WatchType,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../types';

export interface ForgeContextInfo {
  inForgeRuntime: boolean;
  moduleKey?: string;
  isIssuePanel: boolean;
  contextIssueKey?: string;
  cloudId?: string;
  siteUrl?: string;
  accountId?: string;
}

export interface DashboardBootstrapPayload {
  history: AnalysisHistoryItem[];
  activity: ActivityEvent[];
  settings: SettingsConfig;
  issues: IssueSummaryItem[];
  integrations: IntegrationStatus[];
  siteBaseUrl?: string;
  contextIssueKey?: string;
  issuesError?: string;
  lastRefreshedAt?: string;
}

interface ResolverResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

type ForgeBridgeModule = typeof import('@forge/bridge');

function hasForgeBridgeHost(): boolean {
  const g = globalThis as { __bridge?: { callBridge?: unknown } };
  return Boolean(g.__bridge?.callBridge);
}

let cachedBridgePromise: Promise<ForgeBridgeModule> | null = null;

async function getForgeBridge(): Promise<ForgeBridgeModule> {
  if (!hasForgeBridgeHost()) {
    throw new Error('Atlassian Forge Custom UI host bridge is not present.');
  }
  if (!cachedBridgePromise) {
    cachedBridgePromise = import('@forge/bridge');
  }
  return cachedBridgePromise;
}

async function callResolver<T>(fnName: string, payload?: Record<string, unknown>): Promise<T> {
  const bridge = await getForgeBridge();
  const response = (await bridge.invoke(fnName, payload)) as ResolverResponse<T>;
  if (!response || response.ok !== true) {
    throw new Error(response?.error || `Resolver "${fnName}" failed.`);
  }
  return response.data as T;
}

export async function detectForgeContext(): Promise<ForgeContextInfo> {
  if (!hasForgeBridgeHost()) {
    return {
      inForgeRuntime: false,
      isIssuePanel: false,
    };
  }

  try {
    const bridge = await getForgeBridge();
    const ctx = (await Promise.race([
      bridge.view.getContext(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Forge bridge timeout')), 1500)
      ),
    ])) as {
      moduleKey?: string;
      cloudId?: string;
      siteUrl?: string;
      accountId?: string;
      extension?: {
        type?: string;
        issue?: { key?: string };
      };
    };

    const isIssuePanel =
      ctx?.extension?.type === 'jira:issuePanel' ||
      (ctx?.moduleKey || '').includes('issue-panel') ||
      Boolean(ctx?.extension?.issue?.key);

    return {
      inForgeRuntime: true,
      moduleKey: ctx?.moduleKey,
      isIssuePanel,
      contextIssueKey: ctx?.extension?.issue?.key,
      cloudId: ctx?.cloudId,
      siteUrl: ctx?.siteUrl,
      accountId: ctx?.accountId,
    };
  } catch {
    return {
      inForgeRuntime: false,
      isIssuePanel: false,
    };
  }
}

export async function fetchDashboardBootstrap(): Promise<DashboardBootstrapPayload> {
  return callResolver<DashboardBootstrapPayload>('getDashboardData');
}

export async function fetchIssues(projectKey?: string): Promise<IssueSummaryItem[]> {
  return callResolver<IssueSummaryItem[]>('listIssues', { projectKey });
}

export async function lookupLiveIssue(issueKey: string): Promise<IssueSummaryItem> {
  return callResolver<IssueSummaryItem>('lookupIssue', { issueKey });
}

export async function runLiveImpactAnalysis(
  issueKey: string,
  forceRefresh = false
): Promise<ImpactAnalysis> {
  return callResolver<ImpactAnalysis>('analyzeImpact', { issueKey, forceRefresh });
}

export async function createLiveJiraTask(input: CreateTaskInput): Promise<CreateTaskResult> {
  return callResolver<CreateTaskResult>('createRemediationTask', { ...input });
}

export async function saveLiveSettings(settings: Partial<SettingsConfig>): Promise<SettingsConfig> {
  return callResolver<SettingsConfig>('saveSettings', settings as Record<string, unknown>);
}

export async function refreshLiveIntegrationsHealth(): Promise<IntegrationStatus[]> {
  return callResolver<IntegrationStatus[]>('getIntegrationsHealth');
}

export async function clearLiveHistoryCache(): Promise<void> {
  await callResolver<{ cleared: boolean }>('clearCache');
}

export async function runLiveWhatIfSimulation(
  input: Partial<WhatIfScenarioInput>
): Promise<WhatIfSimulationResult> {
  return callResolver<WhatIfSimulationResult>('runWhatIfSimulation', input as Record<string, unknown>);
}

export async function fetchLiveSavedScenarios(): Promise<SavedWhatIfScenario[]> {
  return callResolver<SavedWhatIfScenario[]>('getSavedScenarios');
}

export async function saveLiveWhatIfScenario(
  scenario: SavedWhatIfScenario
): Promise<SavedWhatIfScenario[]> {
  return callResolver<SavedWhatIfScenario[]>(
    'saveWhatIfScenario',
    scenario as unknown as Record<string, unknown>
  );
}

export async function deleteLiveWhatIfScenario(
  scenarioId: string
): Promise<SavedWhatIfScenario[]> {
  return callResolver<SavedWhatIfScenario[]>('deleteWhatIfScenario', { scenarioId });
}

export async function fetchLiveChangeWatchData(): Promise<ChangeWatchDashboardData> {
  return callResolver<ChangeWatchDashboardData>('getChangeWatchData');
}

export async function createLiveWatch(input: {
  watchType: WatchType;
  targetKey: string;
  targetLabel?: string;
}): Promise<WatchSubscription> {
  return callResolver<WatchSubscription>('createWatch', input);
}

export async function toggleLiveWatch(watchId: string, enabled: boolean): Promise<WatchSubscription> {
  return callResolver<WatchSubscription>('toggleWatch', { watchId, enabled });
}

export async function removeLiveWatch(watchId: string): Promise<WatchSubscription[]> {
  return callResolver<WatchSubscription[]>('removeWatch', { watchId });
}

export async function markLiveWatchNotification(
  notificationId: string,
  status: 'reviewed' | 'dismissed'
): Promise<ChangeWatchNotification[]> {
  return callResolver<ChangeWatchNotification[]>('markWatchNotification', {
    notificationId,
    status,
  });
}

export async function refreshLiveWatchIssue(issueKey: string): Promise<ChangeWatchDashboardData> {
  return callResolver<ChangeWatchDashboardData>('refreshWatchIssue', { issueKey });
}

export function openAtlassianUrl(url?: string, fallbackIssueKey?: string): void {
  const target = url || (fallbackIssueKey ? `/browse/${fallbackIssueKey}` : undefined);
  if (!target) return;

  if (hasForgeBridgeHost()) {
    void getForgeBridge().then((bridge) => {
      if (target.startsWith('http')) {
        bridge.router.open(target);
      } else {
        bridge.router.navigate(target);
      }
    });
    return;
  }

  if (typeof window !== 'undefined' && target.startsWith('http')) {
    window.open(target, '_blank', 'noopener,noreferrer');
  }
}
