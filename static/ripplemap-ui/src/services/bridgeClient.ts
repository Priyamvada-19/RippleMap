import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeReviewPassport,
  ChangeWatchDashboardData,
  ChangeWatchNotification,
  ConfluencePublishPreview,
  ConfluencePublishReadiness,
  ConfluenceSpaceOption,
  CreateTaskInput,
  CreateTaskResult,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  ReadinessRuleConfig,
  ReleaseProjectOption,
  ReleaseReadinessReport,
  ReleaseScopeVersion,
  SavedWhatIfScenario,
  SettingsConfig,
  WatchSubscription,
  WatchType,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../types';

import {
  classifyForgeError,
  type AppRuntimeState,
  type ForgeErrorCategory,
} from './environmentState';

export interface ForgeContextInfo {
  inForgeRuntime: boolean;
  runtimeState: AppRuntimeState;
  bridgeHostDetected: boolean;
  moduleKey?: string;
  isIssuePanel: boolean;
  contextIssueKey?: string;
  cloudId?: string;
  siteUrl?: string;
  accountId?: string;
  errorCategory?: ForgeErrorCategory;
  errorMessage?: string;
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

export function resetForgeBridgeCache(): void {
  cachedBridgePromise = null;
}

async function getForgeBridge(): Promise<ForgeBridgeModule> {
  if (!hasForgeBridgeHost()) {
    throw new Error('Atlassian Forge Custom UI host bridge is not present.');
  }
  if (!cachedBridgePromise) {
    cachedBridgePromise = import('@forge/bridge').catch((err) => {
      // Do not permanently cache failed imports so Retry Connection can recover.
      cachedBridgePromise = null;
      throw err;
    });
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

export async function detectForgeContext(timeoutMs = 4000): Promise<ForgeContextInfo> {
  if (!hasForgeBridgeHost()) {
    return {
      inForgeRuntime: false,
      runtimeState: 'local_preview',
      bridgeHostDetected: false,
      isIssuePanel: false,
    };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const bridge = await getForgeBridge();
    const ctx = (await Promise.race([
      bridge.view.getContext(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Forge bridge timeout while retrieving Jira context.')),
          timeoutMs
        );
      }),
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
      runtimeState: 'forge_live',
      bridgeHostDetected: true,
      moduleKey: ctx?.moduleKey,
      isIssuePanel,
      contextIssueKey: ctx?.extension?.issue?.key,
      cloudId: ctx?.cloudId,
      siteUrl: ctx?.siteUrl,
      accountId: ctx?.accountId,
    };
  } catch (err) {
    const errorMessage =
      err instanceof Error
        ? err.message
        : 'Unable to initialize the Atlassian Forge Custom UI bridge.';
    return {
      inForgeRuntime: false,
      runtimeState: 'forge_error',
      bridgeHostDetected: true,
      isIssuePanel: false,
      errorCategory: classifyForgeError(err, 'bridge'),
      errorMessage,
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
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

export async function fetchLivePassports(): Promise<PassportDashboardData> {
  return callResolver<PassportDashboardData>('listPassports');
}

export async function fetchLivePassport(passportId: string): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('getPassport', { passportId });
}

export async function createLivePassportRecord(input: {
  sourceOrigin: PassportSourceOrigin;
  issueKey: string;
  title?: string;
  changeDescription?: string;
  initialStatus?: 'DRAFT' | 'IN_REVIEW';
  forceRefresh?: boolean;
  sourceChangeWatchId?: string;
  whatIfScenario?: Partial<WhatIfScenarioInput>;
  whatIfSimulationResult?: WhatIfSimulationResult;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('createPassport', input as Record<string, unknown>);
}

export async function updateLivePassportDraftRecord(input: {
  passportId: string;
  title?: string;
  changeDescription?: string;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('updatePassportDraft', input);
}

export async function transitionLivePassportStatusRecord(input: {
  passportId: string;
  nextStatus: PassportWorkflowStatus;
  comment?: string;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('transitionPassportStatus', input);
}

export async function assignLivePassportReviewerRecord(input: {
  passportId: string;
  accountId: string;
  role?: string;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('assignPassportReviewer', input);
}

export async function recordLivePassportDecisionRecord(input: {
  passportId: string;
  reviewerAccountId?: string;
  decision: 'approved' | 'changes_requested' | 'commented';
  comment: string;
  evidenceRefs?: string[];
  outstandingConcerns?: string[];
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('recordPassportDecision', input);
}

export async function reopenLivePassportRecord(input: {
  passportId: string;
  reason: string;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('reopenPassport', input);
}

export async function reassessLivePassportRecord(passportId: string): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('reassessPassport', { passportId });
}

export async function attachLiveWhatIfToPassportRecord(input: {
  passportId: string;
  scenario?: Partial<WhatIfScenarioInput>;
  simulationResult?: WhatIfSimulationResult;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>(
    'attachWhatIfToPassport',
    input as Record<string, unknown>
  );
}

export async function createLivePassportTaskRecord(
  input: CreateTaskInput & { passportId: string }
): Promise<{ result: CreateTaskResult; passport: ChangeReviewPassport }> {
  return callResolver<{ result: CreateTaskResult; passport: ChangeReviewPassport }>(
    'createPassportJiraTask',
    input as unknown as Record<string, unknown>
  );
}

export async function fetchLiveConfluenceSpaces(): Promise<{
  spaces: ConfluenceSpaceOption[];
  readiness: ConfluencePublishReadiness;
  error?: string;
}> {
  return callResolver('listConfluenceSpaces');
}

export async function previewLiveConfluenceExport(
  passportId: string
): Promise<ConfluencePublishPreview> {
  return callResolver<ConfluencePublishPreview>('previewPassportConfluence', { passportId });
}

export async function publishLivePassportConfluence(input: {
  passportId: string;
  spaceId: string;
  spaceKey?: string;
  spaceName?: string;
  title?: string;
  confirmed: boolean;
}): Promise<ChangeReviewPassport> {
  return callResolver<ChangeReviewPassport>('publishPassportToConfluence', input);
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

  const hostWindow = globalThis as {
    open?: (url: string, target?: string, features?: string) => unknown;
  };
  if (typeof hostWindow.open === 'function' && target.startsWith('http')) {
    hostWindow.open(target, '_blank', 'noopener,noreferrer');
  }
}

export async function fetchLiveReleaseProjects(): Promise<{
  projects: ReleaseProjectOption[];
  error?: string;
}> {
  return callResolver<{ projects: ReleaseProjectOption[]; error?: string }>('listReleaseProjects');
}

export async function fetchLiveProjectVersions(projectKey: string): Promise<{
  versions: ReleaseScopeVersion[];
  projectName?: string;
  error?: string;
}> {
  return callResolver<{
    versions: ReleaseScopeVersion[];
    projectName?: string;
    error?: string;
  }>('listProjectVersions', { projectKey });
}

export async function assessLiveReleaseReadiness(input: {
  projectKey: string;
  releaseName: string;
  ruleConfig?: Partial<ReadinessRuleConfig>;
}): Promise<ReleaseReadinessReport> {
  return callResolver<ReleaseReadinessReport>('assessReleaseReadiness', input as Record<string, unknown>);
}

export async function checkRovoEnabled(): Promise<boolean> {
  if (!hasForgeBridgeHost()) return false;
  try {
    const bridge = await getForgeBridge();
    const rovoApi = bridge.rovo as
      | {
          isEnabled?: () => Promise<boolean>;
        }
      | undefined;
    if (typeof rovoApi?.isEnabled === 'function') {
      return Boolean(await rovoApi.isEnabled());
    }
    return false;
  } catch {
    return false;
  }
}

export async function openRovoReleaseReadinessChat(params: {
  projectKey: string;
  releaseName: string;
  prompt?: string;
}): Promise<{ opened: boolean; promptUsed: string; reason?: string }> {
  const promptUsed =
    params.prompt ||
    `Assess release readiness for project ${params.projectKey} release "${params.releaseName}". Identify critical blockers, Change Review Passport gaps, Change Watch alerts, and recommended next steps.`;

  if (!hasForgeBridgeHost()) {
    return {
      opened: false,
      promptUsed,
      reason:
        'Rovo Agent chat only opens inside an Atlassian Cloud Jira site with Rovo enabled. Copy the generated prompt below to run this check inside Rovo.',
    };
  }

  try {
    const bridge = await getForgeBridge();
    const rovoApi = bridge.rovo as
      | {
          isEnabled?: () => Promise<boolean>;
          open?: (options: {
            type: 'forge';
            agentKey: string;
            agentName: string;
            prompt?: string;
          }) => Promise<void>;
        }
      | undefined;

    if (typeof rovoApi?.isEnabled === 'function') {
      const enabled = await rovoApi.isEnabled();
      if (!enabled) {
        return {
          opened: false,
          promptUsed,
          reason:
            'Rovo is not currently enabled on this Atlassian site. Copy the prompt below once Rovo is activated.',
        };
      }
    }

    if (typeof rovoApi?.open !== 'function') {
      return {
        opened: false,
        promptUsed,
        reason: 'Forge bridge rovo.open() is unavailable in this host version.',
      };
    }

    await rovoApi.open({
      type: 'forge',
      agentKey: 'ripplemap-impact-agent',
      agentName: 'RippleMap Impact Agent',
      prompt: promptUsed,
    });
    return { opened: true, promptUsed };
  } catch (err) {
    return {
      opened: false,
      promptUsed,
      reason:
        err instanceof Error
          ? err.message
          : 'Unable to open Rovo chat from this context.',
    };
  }
}

