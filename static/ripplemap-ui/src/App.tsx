import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { ConfirmTaskModal } from './components/ConfirmTaskModal';
import { DemoBanner } from './components/DemoBanner';
import { ForgeConnectionErrorScreen } from './components/ForgeConnectionErrorScreen';
import { DEMO_WALKTHROUGH_STEPS, GuidedWalkthrough } from './components/GuidedWalkthrough';
import { NewReviewModal } from './components/NewReviewModal';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import {
  DEMO_ACTIVITY,
  DEMO_ANALYSES,
  DEMO_CHANGE_WATCH_INITIAL,
  DEMO_DEFAULT_SETTINGS,
  DEMO_HISTORY,
  DEMO_INTEGRATIONS,
  DEMO_ISSUES,
  DEMO_PASSPORTS_INITIAL,
  DEMO_RELEASE_PROJECTS,
  DEMO_RELEASE_VERSIONS,
  DEMO_SAVED_SCENARIOS,
  DEMO_WHATIF_DEFAULT_SCENARIO,
} from './demo/sampleOrg';
import { ActivityPage } from './features/activity/ActivityPage';
import { ChangeWatchPage } from './features/change-watch/ChangeWatchPage';
import { OverviewPage } from './features/dashboard/OverviewPage';
import { ImpactExplorerPage } from './features/impact-explorer/ImpactExplorerPage';
import { LandingPage } from './features/landing/LandingPage';
import { APP_ROUTE_HASH, resolveShellRoute, type ShellRoute } from './features/landing/landingRoute';
import { ChangeReviewPassportsPage } from './features/passports/ChangeReviewPassportsPage';
import { ReleaseReadinessPage } from './features/readiness/ReleaseReadinessPage';
import { RiskAnalysisPage } from './features/risk-analysis/RiskAnalysisPage';
import { WhatIfSimulatorPage } from './features/what-if/WhatIfSimulatorPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { IssuePanelView } from './pages/IssuePanelView';
import { SettingsPage } from './pages/SettingsPage';
import {
  assessLiveReleaseReadiness,
  assignLivePassportReviewerRecord,
  attachLiveWhatIfToPassportRecord,
  checkRovoEnabled,
  clearLiveHistoryCache,
  createLiveJiraTask,
  createLivePassportRecord,
  createLivePassportTaskRecord,
  createLiveWatch,
  deleteLiveWhatIfScenario,
  detectForgeContext,
  fetchDashboardBootstrap,
  fetchLiveChangeWatchData,
  fetchLiveConfluenceSpaces,
  fetchLivePassports,
  fetchLiveProjectVersions,
  fetchLiveReleaseProjects,
  fetchLiveSavedScenarios,
  markLiveWatchNotification,
  previewLiveConfluenceExport,
  publishLivePassportConfluence,
  reassessLivePassportRecord,
  recordLivePassportDecisionRecord,
  refreshLiveIntegrationsHealth,
  refreshLiveWatchIssue,
  removeLiveWatch,
  reopenLivePassportRecord,
  runLiveImpactAnalysis,
  runLiveWhatIfSimulation,
  saveLiveSettings,
  saveLiveWhatIfScenario,
  toggleLiveWatch,
  transitionLivePassportStatusRecord,
  updateLivePassportDraftRecord,
  type ForgeContextInfo,
} from './services/bridgeClient';
import {
  canSwitchToLiveMode,
  classifyForgeError,
  deriveAppRuntimeState,
  resolveWorkspaceLabel,
  type ForgeErrorCategory,
} from './services/environmentState';
import {
  applyDemoJiraEventSimulation,
  createDemoWatchSubscription,
  type DemoChangeEventPreset,
} from './services/changeWatchClient';
import {
  assignDemoPassportReviewer,
  attachDemoWhatIfToPassport,
  buildDemoPassportDashboard,
  createDemoPassport,
  DEMO_CONFLUENCE_SPACES,
  previewDemoPassportConfluence,
  reassessDemoPassport,
  recordDemoPassportDecision,
  reopenDemoPassport,
  syncDemoPassportsWithChangeWatch,
  transitionDemoPassportStatus,
  updateDemoPassportDraft,
} from './services/passportClient';
import { runDemoReleaseReadiness } from './services/releaseReadinessClient';
import { runDemoWhatIfSimulation } from './services/whatIfSimulatorClient';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ChangeReviewPassport,
  ChangeWatchDashboardData,
  CreateTaskInput,
  DashboardPage,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  ReadinessRuleConfig,
  RecommendedAction,
  ReleaseProjectOption,
  ReleaseReadinessReport,
  ReleaseScopeVersion,
  SavedWhatIfScenario,
  SettingsConfig,
  WatchType,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from './types';

interface ToastItem {
  id: string;
  text: string;
}

export const App: React.FC = () => {
  const [forgeCtx, setForgeCtx] = useState<ForgeContextInfo>({
    inForgeRuntime: false,
    runtimeState: 'local_preview',
    bridgeHostDetected: false,
    isIssuePanel: false,
  });
  const [bootstrapError, setBootstrapError] = useState<{
    category: ForgeErrorCategory;
    message: string;
  } | null>(null);
  const [isRetryingConnection, setIsRetryingConnection] = useState(false);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [mode, setMode] = useState<'live' | 'demo'>('demo');
  const [shellRoute, setShellRoute] = useState<ShellRoute>(() =>
    resolveShellRoute(typeof window !== 'undefined' ? window.location.hash : '', false)
  );
  const [activePage, setActivePage] = useState<DashboardPage>('overview');
  const [riskFilterPreset, setRiskFilterPreset] = useState<'ALL' | 'HIGH_CRIT'>('ALL');

  // Live state (strictly isolated from Demo state)
  const [liveIssues, setLiveIssues] = useState<IssueSummaryItem[]>([]);
  const [liveHistory, setLiveHistory] = useState<AnalysisHistoryItem[]>([]);
  const [liveActivity, setLiveActivity] = useState<ActivityEvent[]>([]);
  const [liveIntegrations, setLiveIntegrations] = useState<IntegrationStatus[]>([]);
  const [liveSettings, setLiveSettings] = useState<SettingsConfig>(DEMO_DEFAULT_SETTINGS);
  const [liveAnalysis, setLiveAnalysis] = useState<ImpactAnalysis | null>(null);
  const [liveSelectedKey, setLiveSelectedKey] = useState<string>('');
  const [liveSiteBaseUrl, setLiveSiteBaseUrl] = useState<string | undefined>(undefined);
  const [liveIssuesError, setLiveIssuesError] = useState<string | undefined>(undefined);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | undefined>(undefined);
  const [liveSavedScenarios, setLiveSavedScenarios] = useState<SavedWhatIfScenario[]>([]);
  const [liveSimResult, setLiveSimResult] = useState<WhatIfSimulationResult | null>(null);
  const [liveChangeWatch, setLiveChangeWatch] = useState<ChangeWatchDashboardData>({
    watches: [],
    changes: [],
    notifications: [],
    monitoringActivity: [],
    metrics: { watchedIssues: 0, watchedProjects: 0, pendingReviews: 0, recentImpactChanges: 0 },
  });
  const [cwLoading, setCwLoading] = useState(false);
  const [cwError, setCwError] = useState<string | null>(null);
  const [livePassportsData, setLivePassportsData] = useState<PassportDashboardData>({
    passports: [],
    metrics: {
      totalPassports: 0,
      draftReviews: 0,
      inReviewCount: 0,
      approvedReviews: 0,
      verifiedReviews: 0,
      changesRequestedCount: 0,
      requiringReassessment: 0,
    },
  });
  const [passportsLoading, setPassportsLoading] = useState(false);
  const [passportsError, setPassportsError] = useState<string | null>(null);
  const [rovoEnabled, setRovoEnabled] = useState(false);

  // Live Release Readiness state
  const [liveReleaseProjects, setLiveReleaseProjects] = useState<ReleaseProjectOption[]>([]);
  const [liveVersionsByProject, setLiveVersionsByProject] = useState<
    Record<string, ReleaseScopeVersion[]>
  >({});
  const [liveReleaseProjectKey, setLiveReleaseProjectKey] = useState<string>('');
  const [liveReleaseName, setLiveReleaseName] = useState<string>('');
  const [liveReleaseReport, setLiveReleaseReport] = useState<ReleaseReadinessReport | null>(null);
  const [rrLoadingProjects, setRrLoadingProjects] = useState(false);
  const [rrLoadingVersions, setRrLoadingVersions] = useState(false);
  const [rrAssessing, setRrAssessing] = useState(false);
  const [rrError, setRrError] = useState<string | null>(null);

  // Demo state (isolated in-memory simulation)
  const [demoSelectedKey, setDemoSelectedKey] = useState<string>('PAY-104');
  const [demoAnalyses, setDemoAnalyses] = useState<Record<string, ImpactAnalysis>>(DEMO_ANALYSES);
  const [demoHistory, setDemoHistory] = useState<AnalysisHistoryItem[]>(DEMO_HISTORY);
  const [demoActivity, setDemoActivity] = useState<ActivityEvent[]>(DEMO_ACTIVITY);
  const [demoSettings, setDemoSettings] = useState<SettingsConfig>(DEMO_DEFAULT_SETTINGS);
  const [demoSavedScenarios, setDemoSavedScenarios] =
    useState<SavedWhatIfScenario[]>(DEMO_SAVED_SCENARIOS);
  const [demoSimResult, setDemoSimResult] = useState<WhatIfSimulationResult>(() =>
    runDemoWhatIfSimulation(
      DEMO_ANALYSES['PAY-104'],
      DEMO_WHATIF_DEFAULT_SCENARIO,
      DEMO_DEFAULT_SETTINGS
    )
  );
  const [demoChangeWatch, setDemoChangeWatch] = useState<ChangeWatchDashboardData>(
    DEMO_CHANGE_WATCH_INITIAL
  );
  const [demoPassports, setDemoPassports] =
    useState<ChangeReviewPassport[]>(DEMO_PASSPORTS_INITIAL);
  const [demoReleaseProjectKey, setDemoReleaseProjectKey] = useState<string>('PAYMENTS');
  const [demoReleaseName, setDemoReleaseName] = useState<string>('Payment Platform v2.4');
  const [demoReleaseReport, setDemoReleaseReport] = useState<ReleaseReadinessReport>(() =>
    runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.4',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    })
  );
  const demoReferenceReadyReport = useMemo<ReleaseReadinessReport | null>(() => {
    if (mode !== 'demo' || demoReleaseName === 'Payment Platform v2.3') return null;
    return runDemoReleaseReadiness({
      projectKey: 'PAYMENTS',
      releaseName: 'Payment Platform v2.3',
      analysesByKey: DEMO_ANALYSES,
      changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
      passports: DEMO_PASSPORTS_INITIAL,
    });
  }, [mode, demoReleaseName]);
  const [selectedPassportId, setSelectedPassportId] = useState<string | null>(null);
  const [pendingPassportDraft, setPendingPassportDraft] = useState<{
    sourceOrigin: PassportSourceOrigin;
    issueKey: string;
    sourceChangeWatchId?: string;
    whatIfSimulationResult?: WhatIfSimulationResult;
    nonce: number;
  } | null>(null);
  const [simChangeWatchAnchor, setSimChangeWatchAnchor] = useState<{
    issueKey: string;
    changeSummary: string;
    observedRiskText: string;
    nonce: number;
  } | null>(null);

  // Walkthrough state (Demo Mode only)
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState(0);

  // UI operational states
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [showNewReviewModal, setShowNewReviewModal] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const [pendingTaskRec, setPendingTaskRec] = useState<RecommendedAction | null>(null);
  const [pendingTaskPassportId, setPendingTaskPassportId] = useState<string | null>(null);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = (text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  };

  const loadLiveReleaseScope = async () => {
    setRrLoadingProjects(true);
    setRrError(null);
    try {
      const res = await fetchLiveReleaseProjects();
      setLiveReleaseProjects(res.projects);
      if (res.error && res.projects.length === 0) {
        setRrError(res.error);
      }
      if (res.projects.length > 0) {
        const firstKey = liveReleaseProjectKey || res.projects[0].key;
        setLiveReleaseProjectKey(firstKey);
        setRrLoadingVersions(true);
        try {
          const vRes = await fetchLiveProjectVersions(firstKey);
          setLiveVersionsByProject((prev) => ({ ...prev, [firstKey]: vRes.versions }));
          if (vRes.versions.length > 0 && !liveReleaseName) {
            const preferred = vRes.versions.find((v) => !v.released) ?? vRes.versions[0];
            setLiveReleaseName(preferred.name);
          }
        } finally {
          setRrLoadingVersions(false);
        }
      }
    } catch (err) {
      setRrError(err instanceof Error ? err.message : 'Unable to load Jira projects.');
    } finally {
      setRrLoadingProjects(false);
    }
  };

  const loadLiveBootstrap = async (ctx: ForgeContextInfo, isInitial = false): Promise<boolean> => {
    setIsRefreshing(true);
    setAnalysisError(null);
    if (isInitial) {
      setBootstrapError(null);
    }
    try {
      const [data, savedScenarios, cwData, passportData, isRovo] = await Promise.all([
        fetchDashboardBootstrap(),
        fetchLiveSavedScenarios().catch(() => []),
        fetchLiveChangeWatchData().catch(() => null),
        fetchLivePassports().catch(() => null),
        checkRovoEnabled().catch(() => false),
      ]);
      setLiveHistory(data.history);
      setLiveActivity(data.activity);
      setLiveSettings(data.settings);
      setLiveIssues(data.issues);
      setLiveIntegrations(data.integrations);
      setLiveSiteBaseUrl(data.siteBaseUrl || ctx.siteUrl);
      setLiveIssuesError(data.issuesError);
      setLiveSavedScenarios(savedScenarios);
      setRovoEnabled(isRovo);
      if (cwData) setLiveChangeWatch(cwData);
      if (passportData) setLivePassportsData(passportData);
      setLastRefreshedAt(data.lastRefreshedAt || new Date().toISOString());
      setBootstrapError(null);

      void loadLiveReleaseScope();

      const contextKey = ctx.contextIssueKey || data.contextIssueKey;
      const initialKey = contextKey || data.history[0]?.issueKey || '';
      if (initialKey) {
        setLiveSelectedKey(initialKey);
        setIsAnalyzing(true);
        try {
          const result = await runLiveImpactAnalysis(initialKey, false);
          setLiveAnalysis(result);
        } catch (err) {
          setAnalysisError(err instanceof Error ? err.message : `Unable to review ${initialKey}`);
        } finally {
          setIsAnalyzing(false);
        }
      }
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to load workspace data from Atlassian Forge.';
      const category = classifyForgeError(err, 'bootstrap');
      if (isInitial || liveIntegrations.length === 0) {
        setBootstrapError({ category, message });
      } else {
        setAnalysisError(message);
      }
      return false;
    } finally {
      setIsRefreshing(false);
    }
  };

  const initializeEnvironment = async (isActiveCheck: () => boolean = () => true) => {
    try {
      const ctx = await detectForgeContext();
      if (!isActiveCheck()) return;
      setForgeCtx(ctx);

      if (ctx.runtimeState === 'forge_live' && ctx.inForgeRuntime) {
        setBootstrapError(null);
        setMode('live');
        await loadLiveBootstrap(ctx, true);
      } else if (ctx.runtimeState === 'forge_error') {
        setMode('live');
        setBootstrapError({
          category: ctx.errorCategory || 'bridge_init',
          message:
            ctx.errorMessage ||
            'Atlassian Forge host was detected, but bridge initialization failed.',
        });
      } else {
        setBootstrapError(null);
        setMode('demo');
        setLastRefreshedAt('2026-12-06T18:30:00Z');
      }
    } catch (err) {
      if (!isActiveCheck()) return;
      setBootstrapError({
        category: classifyForgeError(err, 'bridge'),
        message:
          err instanceof Error
            ? err.message
            : 'Unexpected error during application startup.',
      });
    } finally {
      if (isActiveCheck()) setBootstrapped(true);
    }
  };

  useEffect(() => {
    let active = true;
    void initializeEnvironment(() => active);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      setShellRoute(resolveShellRoute(window.location.hash, forgeCtx.isIssuePanel));
    };
    syncRoute();
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, [forgeCtx.isIssuePanel]);

  const handleEnterApp = () => {
    if (window.location.hash !== APP_ROUTE_HASH) {
      window.history.pushState({ view: 'app' }, '', APP_ROUTE_HASH);
    }
    setShellRoute('app');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shellRoute !== 'app' && !forgeCtx.isIssuePanel) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      } else if (!isTyping && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        setShowCommandPalette(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shellRoute, forgeCtx.isIssuePanel]);

  const handleRetryConnection = async () => {
    setIsRetryingConnection(true);
    setBootstrapError(null);
    setAnalysisError(null);
    try {
      await initializeEnvironment();
    } finally {
      setIsRetryingConnection(false);
    }
  };

  const handleExploreDemoFromError = () => {
    setBootstrapError(null);
    setAnalysisError(null);
    setMode('demo');
    setDemoSelectedKey('PAY-104');
    setLastRefreshedAt('2026-12-06T18:30:00Z');
  };

  const currentIssues = mode === 'demo' ? DEMO_ISSUES : liveIssues;
  const currentHistory = mode === 'demo' ? demoHistory : liveHistory;
  const currentActivity = mode === 'demo' ? demoActivity : liveActivity;
  const currentIntegrations = mode === 'demo' ? DEMO_INTEGRATIONS : liveIntegrations;
  const currentSettings = mode === 'demo' ? demoSettings : liveSettings;
  const currentSelectedKey = mode === 'demo' ? demoSelectedKey : liveSelectedKey;
  const currentAnalysis =
    mode === 'demo' ? demoAnalyses[demoSelectedKey] ?? DEMO_ANALYSES['PAY-104'] : liveAnalysis;
  const currentSavedScenarios = mode === 'demo' ? demoSavedScenarios : liveSavedScenarios;
  const currentSimResult = mode === 'demo' ? demoSimResult : liveSimResult;
  const currentChangeWatch = mode === 'demo' ? demoChangeWatch : liveChangeWatch;
  const currentPassportsData: PassportDashboardData =
    mode === 'demo' ? buildDemoPassportDashboard(demoPassports) : livePassportsData;
  const modalBaseAnalysis =
    activePage === 'simulator' && currentSimResult
      ? currentSimResult.baselineAnalysis
      : currentAnalysis;

  const runtimeState = deriveAppRuntimeState(forgeCtx, bootstrapError);

  const workspaceLabel = resolveWorkspaceLabel({
    runtimeState,
    mode,
    liveSiteBaseUrl,
    siteUrl: forgeCtx.siteUrl,
  });

  const userLabel =
    mode === 'demo'
      ? 'Maya Lin (Sample)'
      : currentIntegrations
          .find((i) => i.id === 'jira')
          ?.detail.replace(/^Connected as\s+/i, '') || undefined;

  const handleSelectAndAnalyze = async (
    issueKey: string,
    forceRefresh = false,
    navigateToExplorer = false
  ) => {
    setAnalysisError(null);
    if (navigateToExplorer) setActivePage('explorer');

    if (mode === 'demo') {
      setDemoSelectedKey(issueKey);
      pushToast(`Loaded sample impact review for ${issueKey}.`);
      return;
    }

    setLiveSelectedKey(issueKey);
    setIsAnalyzing(true);
    try {
      const result = await runLiveImpactAnalysis(issueKey, forceRefresh);
      setLiveAnalysis(result);
      const data = await fetchDashboardBootstrap();
      setLiveHistory(data.history);
      setLiveActivity(data.activity);
      setLastRefreshedAt(data.lastRefreshedAt || new Date().toISOString());
      pushToast(`Completed change review for ${issueKey}.`);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : `Failed to analyze ${issueKey}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleNavigate = (
    page: DashboardPage,
    opts?: { riskFilter?: 'attention' | 'all' }
  ) => {
    if (page === 'risk') {
      setRiskFilterPreset(opts?.riskFilter === 'attention' ? 'HIGH_CRIT' : 'ALL');
    }
    if (page === 'readiness' && mode === 'live' && liveReleaseProjects.length === 0) {
      void loadLiveReleaseScope();
    }
    setActivePage(page);
  };

  const handleSelectReleaseProject = async (projectKey: string) => {
    setRrError(null);
    if (mode === 'demo') {
      setDemoReleaseProjectKey(projectKey);
      const versions = DEMO_RELEASE_VERSIONS[projectKey] || [];
      const firstVer = versions[0]?.name || '';
      setDemoReleaseName(firstVer);
      if (firstVer) {
        setDemoReleaseReport(
          runDemoReleaseReadiness({
            projectKey,
            releaseName: firstVer,
            analysesByKey: demoAnalyses,
            changeWatchData: demoChangeWatch,
            passports: demoPassports,
          })
        );
      }
      return;
    }

    setLiveReleaseProjectKey(projectKey);
    if (liveVersionsByProject[projectKey]) {
      const first = liveVersionsByProject[projectKey][0]?.name || '';
      setLiveReleaseName(first);
      return;
    }
    setRrLoadingVersions(true);
    try {
      const vRes = await fetchLiveProjectVersions(projectKey);
      setLiveVersionsByProject((prev) => ({ ...prev, [projectKey]: vRes.versions }));
      const preferred = vRes.versions.find((v) => !v.released) ?? vRes.versions[0];
      setLiveReleaseName(preferred?.name || '');
      if (vRes.error) setRrError(vRes.error);
    } catch (err) {
      setRrError(err instanceof Error ? err.message : `Unable to load versions for ${projectKey}`);
    } finally {
      setRrLoadingVersions(false);
    }
  };

  const handleRunReleaseReadinessReview = async (params: {
    projectKey: string;
    releaseName: string;
    ruleConfig: Partial<ReadinessRuleConfig>;
  }) => {
    setRrError(null);
    if (mode === 'demo') {
      setDemoReleaseProjectKey(params.projectKey);
      setDemoReleaseName(params.releaseName);
      const report = runDemoReleaseReadiness({
        projectKey: params.projectKey,
        releaseName: params.releaseName,
        ruleConfig: params.ruleConfig,
        analysesByKey: demoAnalyses,
        changeWatchData: demoChangeWatch,
        passports: demoPassports,
      });
      setDemoReleaseReport(report);
      pushToast(`Release Readiness evaluated: ${report.projectKey} / ${report.releaseName} (${report.classification}).`);
      return;
    }

    setRrAssessing(true);
    try {
      const report = await assessLiveReleaseReadiness(params);
      setLiveReleaseProjectKey(params.projectKey);
      setLiveReleaseName(params.releaseName);
      setLiveReleaseReport(report);
      pushToast(`Release Readiness evaluated: ${report.projectKey} / ${report.releaseName} (${report.classification}).`);
    } catch (err) {
      setRrError(err instanceof Error ? err.message : 'Release readiness review failed.');
    } finally {
      setRrAssessing(false);
    }
  };

  const handleExploreSample = () => {
    setMode('demo');
    setDemoSelectedKey('PAY-104');
    setWalkthroughActive(true);
    setWalkthroughStep(0);
    setActivePage('overview');
    setAnalysisError(null);
  };

  const handleResetDemo = () => {
    setDemoAnalyses(DEMO_ANALYSES);
    setDemoHistory(DEMO_HISTORY);
    setDemoActivity(DEMO_ACTIVITY);
    setDemoSettings(DEMO_DEFAULT_SETTINGS);
    setDemoSavedScenarios(DEMO_SAVED_SCENARIOS);
    setDemoChangeWatch(DEMO_CHANGE_WATCH_INITIAL);
    setDemoPassports(DEMO_PASSPORTS_INITIAL);
    setDemoReleaseProjectKey('PAYMENTS');
    setDemoReleaseName('Payment Platform v2.4');
    setDemoReleaseReport(
      runDemoReleaseReadiness({
        projectKey: 'PAYMENTS',
        releaseName: 'Payment Platform v2.4',
        analysesByKey: DEMO_ANALYSES,
        changeWatchData: DEMO_CHANGE_WATCH_INITIAL,
        passports: DEMO_PASSPORTS_INITIAL,
      })
    );
    setSelectedPassportId(null);
    setPendingPassportDraft(null);
    setSimChangeWatchAnchor(null);
    setDemoSelectedKey('PAY-104');
    setDemoSimResult(
      runDemoWhatIfSimulation(
        DEMO_ANALYSES['PAY-104'],
        DEMO_WHATIF_DEFAULT_SCENARIO,
        DEMO_DEFAULT_SETTINGS
      )
    );
    setWalkthroughStep(0);
    pushToast('Demo Workspace reset to initial PAY-104 state.');
  };

  const handleWalkthroughStepChange = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(DEMO_WALKTHROUGH_STEPS.length - 1, nextIdx));
    setWalkthroughStep(clamped);
    // Synchronize UI page with the walkthrough narrative
    if (clamped === 0) {
      setDemoSelectedKey('PAY-104');
      setActivePage('overview');
    } else if (clamped >= 1 && clamped <= 3) {
      setDemoSelectedKey('PAY-104');
      setActivePage('explorer');
    } else if (clamped === 4) {
      setDemoSelectedKey('PAY-104');
      setActivePage('risk');
    } else if (clamped === 5) {
      setDemoSelectedKey('PAY-104');
      setActivePage('explorer');
    } else if (clamped === 6) {
      const rec = (demoAnalyses['PAY-104'] ?? DEMO_ANALYSES['PAY-104']).recommendations[0];
      if (rec) setPendingTaskRec(rec);
    } else if (clamped === 7) {
      setPendingTaskRec(null);
      setActivePage('integrations');
    }
  };

  const handleToggleMode = async () => {
    setAnalysisError(null);
    if (mode === 'demo') {
      if (!canSwitchToLiveMode(forgeCtx)) {
        // Mode switch is disabled in Local Preview; guard defensively without showing an error banner.
        return;
      }
      setWalkthroughActive(false);
      setBootstrapError(null);
      setMode('live');
      await loadLiveBootstrap(forgeCtx, true);
    } else {
      setBootstrapError(null);
      setMode('demo');
      setDemoSelectedKey('PAY-104');
    }
  };

  const handleConfirmCreateTask = async (input: CreateTaskInput) => {
    if (!pendingTaskRec) return;
    setIsCreatingTask(true);

    try {
      const targetRootKey = modalBaseAnalysis?.rootIssue.key || currentSelectedKey;
      if (mode === 'demo') {
        const simKey = `${input.projectKey}-SIM-${Math.floor(100 + Math.random() * 899)}`;
        const activeDemo = modalBaseAnalysis ?? currentAnalysis!;
        const updatedDemo = {
          ...activeDemo,
          recommendations: activeDemo.recommendations.map((r) =>
            r.id === pendingTaskRec.id ? { ...r, executedIssueKey: simKey } : r
          ),
        };
        setDemoAnalyses((prev) => ({ ...prev, [updatedDemo.rootIssue.key]: updatedDemo }));
        if (pendingTaskPassportId) {
          setDemoPassports((prev) =>
            prev.map((p) =>
              p.passportId === pendingTaskPassportId
                ? {
                    ...p,
                    updatedAt: new Date().toISOString(),
                    analysis: {
                      ...p.analysis,
                      recommendations: p.analysis.recommendations.map((r) =>
                        r.id === pendingTaskRec.id ? { ...r, executedIssueKey: simKey } : r
                      ),
                    },
                    auditHistory: [
                      {
                        eventId: `demo-pa-task-${Date.now()}`,
                        passportId: p.passportId,
                        action: 'task_created',
                        previousState: p.workflowStatus,
                        newState: p.workflowStatus,
                        actorAccountId: 'demo-maya-lin',
                        actorDisplayName: 'Maya Lin (Sample)',
                        timestamp: new Date().toISOString(),
                        comment: `[DEMO SIMULATION] Created remediation issue ${simKey}: ${input.summary}`,
                        analysisVersion: p.analysisVersion,
                      },
                      ...p.auditHistory,
                    ],
                  }
                : p
            )
          );
        }
        setDemoSimResult((prev) => ({
          ...prev,
          simulatedAnalysis: {
            ...prev.simulatedAnalysis,
            recommendations: prev.simulatedAnalysis.recommendations.map((r) =>
              r.id === pendingTaskRec.id ? { ...r, executedIssueKey: simKey } : r
            ),
          },
        }));
        setDemoActivity((prev) => [
          {
            id: `demo-task-${Date.now()}`,
            type: 'task_created',
            title: `[DEMO SIMULATION] Created ${simKey}`,
            detail: input.summary,
            issueKey: targetRootKey,
            createdIssueKey: simKey,
            timestamp: new Date().toISOString(),
            mode: 'demo',
          },
          ...prev,
        ]);
        pushToast(`Demo simulation recorded ${simKey} (no live Jira write performed).`);
        setPendingTaskRec(null);
        setPendingTaskPassportId(null);
        return;
      }

      if (pendingTaskPassportId) {
        const { result: res, passport: updatedPassport } = await createLivePassportTaskRecord({
          ...input,
          passportId: pendingTaskPassportId,
        });
        const freshPassports = await fetchLivePassports().catch(() => null);
        if (freshPassports) {
          setLivePassportsData(freshPassports);
        } else {
          setLivePassportsData((prev) => ({
            ...prev,
            passports: prev.passports.map((p) =>
              p.passportId === updatedPassport.passportId ? updatedPassport : p
            ),
          }));
        }
        const data = await fetchDashboardBootstrap();
        setLiveActivity(data.activity);
        pushToast(res.message);
        setPendingTaskRec(null);
        setPendingTaskPassportId(null);
        return;
      }

      const res = await createLiveJiraTask(input);
      if (!res.success || !res.issueKey) {
        setAnalysisError(res.message);
      } else {
        if (liveAnalysis) {
          setLiveAnalysis({
            ...liveAnalysis,
            recommendations: liveAnalysis.recommendations.map((r) =>
              r.id === pendingTaskRec.id
                ? { ...r, executedIssueKey: res.issueKey, executedIssueUrl: res.issueUrl }
                : r
            ),
          });
        }
        if (liveSimResult) {
          setLiveSimResult({
            ...liveSimResult,
            simulatedAnalysis: {
              ...liveSimResult.simulatedAnalysis,
              recommendations: liveSimResult.simulatedAnalysis.recommendations.map((r) =>
                r.id === pendingTaskRec.id
                  ? { ...r, executedIssueKey: res.issueKey, executedIssueUrl: res.issueUrl }
                  : r
              ),
            },
          });
        }
        const data = await fetchDashboardBootstrap();
        setLiveActivity(data.activity);
        pushToast(res.message);
        setPendingTaskRec(null);
        setPendingTaskPassportId(null);
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to create Jira task');
    } finally {
      setIsCreatingTask(false);
    }
  };

  const handleSelectSimBaselineIssue = async (issueKey: string) => {
    setSimError(null);
    if (mode === 'demo') {
      const cleanKey = issueKey.trim().toUpperCase();
      const base = demoAnalyses[cleanKey] ?? DEMO_ANALYSES['PAY-104'];
      setDemoSelectedKey(base.rootIssue.key);
      setDemoSimResult(
        runDemoWhatIfSimulation(
          base,
          {
            ...demoSimResult.scenario,
            issueKey: base.rootIssue.key,
            projectKey: base.rootIssue.projectKey,
          },
          demoSettings
        )
      );
      return;
    }

    setLiveSelectedKey(issueKey);
    setIsAnalyzing(true);
    try {
      const result = await runLiveImpactAnalysis(issueKey, false);
      setLiveAnalysis(result);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : `Unable to load baseline ${issueKey}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleRunWhatIfSimulation = async (scenario: WhatIfScenarioInput) => {
    setSimError(null);
    setIsSimulating(true);
    try {
      if (mode === 'demo') {
        const keyCandidate = scenario.issueKey?.trim().toUpperCase();
        let anchor: ImpactAnalysis | undefined = keyCandidate ? demoAnalyses[keyCandidate] : undefined;
        if (!anchor && scenario.startingPointType === 'project' && scenario.projectKey) {
          const match = DEMO_ISSUES.find((i) => i.projectKey === scenario.projectKey);
          if (match) anchor = demoAnalyses[match.key];
        }
        if (!anchor && scenario.startingPointType === 'dependency' && scenario.dependencyKey) {
          anchor = demoAnalyses[scenario.dependencyKey];
        }
        const baseline = anchor ?? currentAnalysis ?? DEMO_ANALYSES['PAY-104'];
        const res = runDemoWhatIfSimulation(baseline, scenario, demoSettings);
        setDemoSimResult(res);
        pushToast(`Simulated "${res.scenario.name}" (Demo Mode · no Jira writes).`);
        return;
      }

      const res = await runLiveWhatIfSimulation(scenario);
      setLiveSimResult(res);
      if (!liveAnalysis || liveAnalysis.rootIssue.key !== res.baselineAnalysis.rootIssue.key) {
        setLiveAnalysis(res.baselineAnalysis);
        setLiveSelectedKey(res.baselineAnalysis.rootIssue.key);
      }
      pushToast(`Simulation "${res.scenario.name}" complete (read-only).`);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : 'What-if simulation failed');
    } finally {
      setIsSimulating(false);
    }
  };

  const handleSaveWhatIfScenario = async (record: SavedWhatIfScenario) => {
    if (mode === 'demo') {
      const demoRecord: SavedWhatIfScenario = { ...record, mode: 'demo' };
      setDemoSavedScenarios((prev) => [
        demoRecord,
        ...prev.filter((s) => s.scenarioId !== demoRecord.scenarioId),
      ]);
      pushToast(`Saved demo scenario "${demoRecord.name}".`);
      return;
    }

    const updated = await saveLiveWhatIfScenario({ ...record, mode: 'live' });
    setLiveSavedScenarios(updated);
    pushToast(`Saved scenario "${record.name}" to Forge storage.`);
  };

  const handleDeleteWhatIfScenario = async (scenarioId: string) => {
    if (mode === 'demo') {
      setDemoSavedScenarios((prev) => prev.filter((s) => s.scenarioId !== scenarioId));
      pushToast('Removed scenario from Demo Workspace.');
      return;
    }
    const updated = await deleteLiveWhatIfScenario(scenarioId);
    setLiveSavedScenarios(updated);
    pushToast('Deleted saved scenario.');
  };

  const handleLoadPay104Demo = () => {
    setSimError(null);
    setDemoSelectedKey('PAY-104');
    setDemoSimResult(
      runDemoWhatIfSimulation(
        DEMO_ANALYSES['PAY-104'],
        DEMO_WHATIF_DEFAULT_SCENARIO,
        demoSettings
      )
    );
    pushToast('Loaded PAY-104 Authentication Service Replacement demo simulation.');
  };

  const handleRefresh = async () => {
    if (mode === 'demo') {
      setLastRefreshedAt(new Date().toISOString());
      pushToast('Demo Workspace refreshed.');
      return;
    }
    await loadLiveBootstrap(forgeCtx);
    pushToast('Live workspace connections and history refreshed.');
  };

  const handleRefreshHealth = async () => {
    if (mode === 'demo') return;
    setIsRefreshing(true);
    setAnalysisError(null);
    try {
      const next = await refreshLiveIntegrationsHealth();
      setLiveIntegrations(next);
      setLastRefreshedAt(new Date().toISOString());
      pushToast('Workspace connection checks updated.');
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to check connections');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSaveSettings = async (next: SettingsConfig) => {
    if (mode === 'demo') {
      setDemoSettings(next);
      return;
    }
    const saved = await saveLiveSettings(next);
    setLiveSettings(saved);
  };

  const handleClearCache = async () => {
    if (mode === 'demo') {
      handleResetDemo();
      return;
    }
    await clearLiveHistoryCache();
    setLiveHistory([]);
    setLiveActivity([]);
    setLiveAnalysis(null);
    pushToast('Live review cache cleared.');
  };

  const handleRefreshChangeWatch = async () => {
    setCwError(null);
    if (mode === 'demo') {
      pushToast('Demo Change Watch state is up to date.');
      return;
    }
    setCwLoading(true);
    try {
      const fresh = await fetchLiveChangeWatchData();
      setLiveChangeWatch(fresh);
      pushToast('Synchronized Change Watch alerts and watch subscriptions.');
    } catch (err) {
      setCwError(err instanceof Error ? err.message : 'Unable to refresh Change Watch data.');
    } finally {
      setCwLoading(false);
    }
  };

  const handleCreateWatch = async (input: {
    watchType: WatchType;
    targetKey: string;
    targetLabel?: string;
  }) => {
    setCwError(null);
    if (mode === 'demo') {
      const { watches, created } = createDemoWatchSubscription(demoChangeWatch.watches, input);
      setDemoChangeWatch((prev) => ({
        ...prev,
        watches,
        metrics: {
          ...prev.metrics,
          watchedIssues: watches.filter((w) => w.watchType === 'issue' && w.enabled).length,
          watchedProjects: watches.filter((w) => w.watchType === 'project' && w.enabled).length,
        },
      }));
      pushToast(`Demo Watch added for ${created.targetKey}.`);
      return;
    }
    const created = await createLiveWatch(input);
    const fresh = await fetchLiveChangeWatchData();
    setLiveChangeWatch(fresh);
    pushToast(`Change Watch enabled for ${created.targetKey}.`);
  };

  const handleToggleWatch = async (watchId: string, enabled: boolean) => {
    setCwError(null);
    if (mode === 'demo') {
      setDemoChangeWatch((prev) => {
        const nextWatches = prev.watches.map((w) =>
          w.watchId === watchId ? { ...w, enabled } : w
        );
        return {
          ...prev,
          watches: nextWatches,
          metrics: {
            ...prev.metrics,
            watchedIssues: nextWatches.filter((w) => w.watchType === 'issue' && w.enabled).length,
            watchedProjects: nextWatches.filter((w) => w.watchType === 'project' && w.enabled).length,
          },
        };
      });
      pushToast(enabled ? 'Demo watch resumed.' : 'Demo watch paused.');
      return;
    }
    setCwLoading(true);
    try {
      await toggleLiveWatch(watchId, enabled);
      const fresh = await fetchLiveChangeWatchData();
      setLiveChangeWatch(fresh);
      pushToast(enabled ? 'Watch resumed.' : 'Watch paused.');
    } catch (err) {
      setCwError(err instanceof Error ? err.message : 'Unable to update watch subscription.');
    } finally {
      setCwLoading(false);
    }
  };

  const handleRemoveWatch = async (watchId: string) => {
    setCwError(null);
    if (mode === 'demo') {
      setDemoChangeWatch((prev) => {
        const nextWatches = prev.watches.filter((w) => w.watchId !== watchId);
        return {
          ...prev,
          watches: nextWatches,
          metrics: {
            ...prev.metrics,
            watchedIssues: nextWatches.filter((w) => w.watchType === 'issue' && w.enabled).length,
            watchedProjects: nextWatches.filter((w) => w.watchType === 'project' && w.enabled).length,
          },
        };
      });
      pushToast('Removed watch from Demo Workspace.');
      return;
    }
    setCwLoading(true);
    try {
      await removeLiveWatch(watchId);
      const fresh = await fetchLiveChangeWatchData();
      setLiveChangeWatch(fresh);
      pushToast('Watch subscription removed.');
    } catch (err) {
      setCwError(err instanceof Error ? err.message : 'Unable to remove watch subscription.');
    } finally {
      setCwLoading(false);
    }
  };

  const handleMarkWatchNotification = async (
    notificationId: string,
    status: 'reviewed' | 'dismissed'
  ) => {
    setCwError(null);
    if (mode === 'demo') {
      setDemoChangeWatch((prev) => {
        const nextNotifs = prev.notifications.map((n) =>
          n.notificationId === notificationId
            ? { ...n, status, reviewedAt: new Date().toISOString() }
            : n
        );
        return {
          ...prev,
          notifications: nextNotifs,
          metrics: {
            ...prev.metrics,
            pendingReviews: nextNotifs.filter((n) => n.status === 'unread').length,
          },
        };
      });
      pushToast(status === 'reviewed' ? 'Notification marked as reviewed.' : 'Notification dismissed.');
      return;
    }
    setCwLoading(true);
    try {
      await markLiveWatchNotification(notificationId, status);
      const fresh = await fetchLiveChangeWatchData();
      setLiveChangeWatch(fresh);
      pushToast(status === 'reviewed' ? 'Notification marked as reviewed.' : 'Notification dismissed.');
    } catch (err) {
      setCwError(err instanceof Error ? err.message : 'Unable to update notification.');
    } finally {
      setCwLoading(false);
    }
  };

  const handleRecheckWatchIssueNow = async (issueKey: string) => {
    setCwError(null);
    if (mode === 'demo') {
      pushToast(`Demo re-check verified ${issueKey} against current sample baseline.`);
      return;
    }
    setCwLoading(true);
    try {
      const fresh = await refreshLiveWatchIssue(issueKey);
      setLiveChangeWatch(fresh);
      pushToast(`Completed manual Change Watch reassessment for ${issueKey}.`);
    } catch (err) {
      setCwError(err instanceof Error ? err.message : `Unable to re-check ${issueKey}.`);
    } finally {
      setCwLoading(false);
    }
  };

  const handleTriggerDemoWatchEvent = (preset: DemoChangeEventPreset) => {
    if (mode !== 'demo') return;
    try {
      const outcome = applyDemoJiraEventSimulation({
        currentDashboard: demoChangeWatch,
        preset,
        analysesByKey: demoAnalyses,
        settings: demoSettings,
      });
      setDemoChangeWatch(outcome.dashboard);
      if (outcome.updatedAnalysis) {
        setDemoAnalyses((prev) => ({
          ...prev,
          [outcome.updatedAnalysis!.rootIssue.key]: outcome.updatedAnalysis!,
        }));
      }
      if (outcome.latestChange) {
        const synced = syncDemoPassportsWithChangeWatch(demoPassports, outcome.latestChange);
        setDemoPassports(synced.passports);
        if (synced.reopenedIds.length > 0) {
          pushToast(
            `${synced.reopenedIds.length} approved Change Review Passport(s) reopened for reassessment.`
          );
        }
      }
      pushToast(outcome.notice);
    } catch (err) {
      setCwError(err instanceof Error ? err.message : 'Demo event simulation failed.');
    }
  };

  const handleExploreChangeInWhatIf = (ctx: {
    issueKey: string;
    changeSummary: string;
    observedRiskText: string;
  }) => {
    setSimChangeWatchAnchor({
      ...ctx,
      nonce: Date.now(),
    });
    setActivePage('simulator');
    void handleSelectSimBaselineIssue(ctx.issueKey);
  };

  const updateDemoPassportItem = (updated: ChangeReviewPassport) => {
    setDemoPassports((prev) => [
      updated,
      ...prev.filter((p) => p.passportId !== updated.passportId),
    ]);
  };

  const syncLivePassportsList = async () => {
    const fresh = await fetchLivePassports();
    setLivePassportsData(fresh);
  };

  const handleRefreshPassports = async () => {
    setPassportsError(null);
    if (mode === 'demo') {
      pushToast('Demo Change Review Passports are up to date.');
      return;
    }
    setPassportsLoading(true);
    try {
      await syncLivePassportsList();
      pushToast('Refreshed Change Review Passports.');
    } catch (err) {
      setPassportsError(err instanceof Error ? err.message : 'Unable to refresh passports.');
    } finally {
      setPassportsLoading(false);
    }
  };

  const handleCreatePassport = async (input: {
    sourceOrigin: PassportSourceOrigin;
    issueKey: string;
    title?: string;
    changeDescription?: string;
    initialStatus?: 'DRAFT' | 'IN_REVIEW';
    sourceChangeWatchId?: string;
    whatIfSimulationResult?: WhatIfSimulationResult;
  }): Promise<ChangeReviewPassport> => {
    setPassportsError(null);
    if (mode === 'demo') {
      const cleanKey = input.issueKey.trim().toUpperCase();
      const baseAnalysis =
        demoAnalyses[cleanKey] ?? currentAnalysis ?? DEMO_ANALYSES['PAY-104'];
      const matchingCw = demoChangeWatch.changes.filter(
        (c) => c.changeId === input.sourceChangeWatchId || c.issueKey === baseAnalysis.rootIssue.key
      );
      const created = createDemoPassport({
        analysis: baseAnalysis,
        sourceOrigin: input.sourceOrigin,
        sourceChangeWatchId: input.sourceChangeWatchId,
        changeWatchEvents: input.sourceOrigin === 'change_watch' ? matchingCw : [],
        attachedWhatIf: input.whatIfSimulationResult,
        title: input.title,
        changeDescription: input.changeDescription,
        initialStatus: input.initialStatus,
      });
      updateDemoPassportItem(created);
      pushToast(`Created Demo Change Review Passport for ${created.issueKey}.`);
      return created;
    }

    const created = await createLivePassportRecord(input);
    await syncLivePassportsList();
    pushToast(`Created Change Review Passport for ${created.issueKey}.`);
    return created;
  };

  const handleUpdatePassportDraft = async (input: {
    passportId: string;
    title?: string;
    changeDescription?: string;
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      updateDemoPassportItem(updateDemoPassportDraft(target, input));
      pushToast('Updated Demo passport summary.');
      return;
    }
    await updateLivePassportDraftRecord(input);
    await syncLivePassportsList();
    pushToast('Updated Change Review Passport summary.');
  };

  const handleTransitionPassportStatus = async (input: {
    passportId: string;
    nextStatus: PassportWorkflowStatus;
    comment?: string;
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      updateDemoPassportItem(transitionDemoPassportStatus(target, input.nextStatus, input.comment));
      pushToast(`Demo passport status updated to ${input.nextStatus}.`);
      return;
    }
    await transitionLivePassportStatusRecord(input);
    await syncLivePassportsList();
    pushToast(`Passport status updated to ${input.nextStatus}.`);
  };

  const handleAssignPassportReviewer = async (input: {
    passportId: string;
    accountId: string;
    displayName?: string;
    role?: string;
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      updateDemoPassportItem(assignDemoPassportReviewer(target, input));
      pushToast('Assigned sample reviewer in Demo Mode.');
      return;
    }
    await assignLivePassportReviewerRecord({
      passportId: input.passportId,
      accountId: input.accountId,
      role: input.role,
    });
    await syncLivePassportsList();
    pushToast('Assigned reviewer to Change Review Passport.');
  };

  const handleRecordPassportDecision = async (input: {
    passportId: string;
    decision: 'approved' | 'changes_requested' | 'commented';
    comment: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      updateDemoPassportItem(recordDemoPassportDecision(target, input));
      pushToast(`Recorded Demo decision (${input.decision.replace('_', ' ')}).`);
      return;
    }
    await recordLivePassportDecisionRecord(input);
    await syncLivePassportsList();
    pushToast(`Recorded decision (${input.decision.replace('_', ' ')}).`);
  };

  const handleReopenPassport = async (input: { passportId: string; reason: string }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      updateDemoPassportItem(reopenDemoPassport(target, input.reason));
      pushToast('Reopened Demo Change Review Passport.');
      return;
    }
    await reopenLivePassportRecord(input);
    await syncLivePassportsList();
    pushToast('Reopened Change Review Passport for review.');
  };

  const handleReassessPassport = async (passportId: string) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === passportId);
      if (!target) throw new Error('Passport not found.');
      const fresh = demoAnalyses[target.issueKey] ?? target.analysis;
      updateDemoPassportItem(reassessDemoPassport(target, fresh));
      pushToast(`Reassessed Demo passport to v${target.analysisVersion + 1}.`);
      return;
    }
    const updated = await reassessLivePassportRecord(passportId);
    await syncLivePassportsList();
    pushToast(`Reassessed Change Review Passport to v${updated.analysisVersion}.`);
  };

  const handleAttachWhatIfToPassport = async (input: {
    passportId: string;
    simulationResult?: WhatIfSimulationResult;
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      const sim = input.simulationResult || demoSimResult;
      updateDemoPassportItem(attachDemoWhatIfToPassport(target, sim));
      pushToast('Attached hypothetical What-if scenario to Demo passport.');
      return;
    }
    await attachLiveWhatIfToPassportRecord(input);
    await syncLivePassportsList();
    pushToast('Attached What-if simulation to Change Review Passport.');
  };

  const handleLoadConfluenceContext = async (passportId: string) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === passportId);
      if (!target) throw new Error('Passport not found.');
      return {
        preview: previewDemoPassportConfluence(target),
        spaces: DEMO_CONFLUENCE_SPACES,
      };
    }
    const [preview, spacesRes] = await Promise.all([
      previewLiveConfluenceExport(passportId),
      fetchLiveConfluenceSpaces(),
    ]);
    return {
      preview,
      spaces: spacesRes.spaces,
      spacesError: spacesRes.error,
    };
  };

  const handlePublishPassportToConfluence = async (input: {
    passportId: string;
    spaceId: string;
    spaceKey?: string;
    spaceName?: string;
    title?: string;
    confirmed: boolean;
  }) => {
    if (mode === 'demo') {
      const target = demoPassports.find((p) => p.passportId === input.passportId);
      if (!target) throw new Error('Passport not found.');
      const next: ChangeReviewPassport = {
        ...target,
        updatedAt: new Date().toISOString(),
        confluencePublication: {
          status: 'not_published',
          spaceId: input.spaceId,
          spaceKey: input.spaceKey,
          spaceName: input.spaceName,
          pageTitle: input.title,
          errorMessage:
            'DEMO DATA — Confluence publishing is simulated in Demo Mode without calling live Confluence APIs.',
          requiredManifestScopes: ['write:page:confluence', 'read:space:confluence'],
          remediationNote:
            'Switch to Live Mode to publish directly using the declared read:space:confluence and write:page:confluence scopes.',
        },
        auditHistory: [
          {
            eventId: `demo-pa-conf-${Date.now()}`,
            passportId: target.passportId,
            action: 'confluence_publish_failed',
            previousState: target.workflowStatus,
            newState: target.workflowStatus,
            actorAccountId: 'demo-maya-lin',
            actorDisplayName: 'Maya Lin (Sample)',
            timestamp: new Date().toISOString(),
            comment: 'Demo Mode Confluence export previewed (live Confluence API not called in Demo Mode).',
            analysisVersion: target.analysisVersion,
          },
          ...target.auditHistory,
        ],
      };
      updateDemoPassportItem(next);
      pushToast('Demo Confluence export preview recorded (no live page created).');
      return;
    }
    const updated = await publishLivePassportConfluence(input);
    await syncLivePassportsList();
    if (updated.confluencePublication.status === 'published') {
      pushToast('Published Change Review Passport to Confluence.');
    } else {
      pushToast(
        updated.confluencePublication.errorMessage ||
          'Confluence publish requires write:page:confluence manifest scope.'
      );
    }
  };

  const handleLaunchPassportCreation = (draft: {
    sourceOrigin: PassportSourceOrigin;
    issueKey: string;
    sourceChangeWatchId?: string;
    whatIfSimulationResult?: WhatIfSimulationResult;
  }) => {
    setSelectedPassportId(null);
    setPendingPassportDraft({ ...draft, nonce: Date.now() });
    setActivePage('passports');
  };

  if (!bootstrapped) {
    return (
      <div className="rm-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: 32 }}>
        <div style={{ width: '100%', maxWidth: 680 }}>
          <div className="rm-skeleton" style={{ height: 22, width: 220, marginBottom: 14 }} />
          <div className="rm-skeleton" style={{ height: 140, width: '100%' }} />
        </div>
      </div>
    );
  }

  if (runtimeState === 'forge_error' && mode === 'live') {
    return (
      <ForgeConnectionErrorScreen
        category={bootstrapError?.category || forgeCtx.errorCategory || 'bridge_init'}
        errorMessage={
          bootstrapError?.message ||
          forgeCtx.errorMessage ||
          'Unable to connect to the Atlassian Forge runtime.'
        }
        isRetrying={isRetryingConnection || isRefreshing}
        isIssuePanel={forgeCtx.isIssuePanel}
        onRetry={() => void handleRetryConnection()}
        onExploreDemo={handleExploreDemoFromError}
      />
    );
  }

  if (forgeCtx.isIssuePanel) {
    return (
      <>
        {mode === 'demo' && (
          <DemoBanner
            inForgeRuntime={forgeCtx.inForgeRuntime}
            runtimeState={runtimeState}
            walkthroughActive={false}
            onStartWalkthrough={handleExploreSample}
            onResetDemo={handleResetDemo}
            onSwitchToLive={handleToggleMode}
          />
        )}
        <IssuePanelView
          issueKey={currentSelectedKey}
          mode={mode}
          inForgeRuntime={canSwitchToLiveMode(forgeCtx)}
          analysis={currentAnalysis}
          isAnalyzing={isAnalyzing}
          error={analysisError}
          siteUrl={liveSiteBaseUrl || forgeCtx.siteUrl}
          onAnalyze={(force) => handleSelectAndAnalyze(currentSelectedKey, force)}
          onRequestCreateTask={(rec) => {
            setPendingTaskPassportId(null);
            setPendingTaskRec(rec);
          }}
          onCreatePassport={async (issueKey) => {
            const created = await handleCreatePassport({
              sourceOrigin: 'jira_issue',
              issueKey,
              initialStatus: 'IN_REVIEW',
            });
            pushToast(`Passport ${created.passportId} created for ${issueKey}. Open RippleMap app to manage full review.`);
          }}
          onToggleMode={handleToggleMode}
        />
        {pendingTaskRec && currentAnalysis && (
          <ConfirmTaskModal
            recommendation={pendingTaskRec}
            rootIssueKey={currentAnalysis.rootIssue.key}
            defaultProjectKey={currentAnalysis.rootIssue.projectKey}
            mode={mode}
            isSubmitting={isCreatingTask}
            onCancel={() => {
              setPendingTaskRec(null);
              setPendingTaskPassportId(null);
            }}
            onConfirm={handleConfirmCreateTask}
          />
        )}
      </>
    );
  }

  if (shellRoute === 'landing') {
    return <LandingPage onExploreApp={handleEnterApp} />;
  }

  return (
    <div className="rm-shell">
      <div className="rm-ambient-orb-secondary" aria-hidden="true" />
      <SidebarNav
        activePage={activePage}
        onSelectPage={(p) => handleNavigate(p)}
        mode={mode}
        inForgeRuntime={forgeCtx.inForgeRuntime}
        runtimeState={runtimeState}
        workspaceLabel={workspaceLabel}
        userLabel={userLabel}
        changeWatchUnreadCount={currentChangeWatch.metrics.pendingReviews}
        passportAttentionCount={
          currentPassportsData.metrics.inReviewCount +
          currentPassportsData.metrics.requiringReassessment
        }
        onToggleMode={handleToggleMode}
      />

      <div className="rm-main">
        {mode === 'demo' && (
          <DemoBanner
            inForgeRuntime={forgeCtx.inForgeRuntime}
            runtimeState={runtimeState}
            walkthroughActive={walkthroughActive}
            onStartWalkthrough={() => {
              setWalkthroughActive(true);
              handleWalkthroughStepChange(0);
            }}
            onResetDemo={handleResetDemo}
            onSwitchToLive={handleToggleMode}
          />
        )}

        <TopBar
          activePage={activePage}
          workspaceLabel={workspaceLabel}
          mode={mode}
          runtimeState={runtimeState}
          isRefreshing={isRefreshing}
          onRefresh={handleRefresh}
          onOpenCommandPalette={() => setShowCommandPalette(true)}
          onOpenNewReview={() => setShowNewReviewModal(true)}
        />

        <main className="rm-content">
          {mode === 'demo' && walkthroughActive && (
            <GuidedWalkthrough
              currentStepIndex={walkthroughStep}
              onPrev={() => handleWalkthroughStepChange(walkthroughStep - 1)}
              onNext={() => handleWalkthroughStepChange(walkthroughStep + 1)}
              onExit={() => setWalkthroughActive(false)}
            />
          )}

          {analysisError &&
            activePage !== 'explorer' &&
            activePage !== 'integrations' &&
            activePage !== 'simulator' && (
              <div className="rm-alert rm-alert-error" style={{ marginBottom: 14 }}>
                {analysisError}
              </div>
            )}

          {activePage === 'overview' && (
            <OverviewPage
              mode={mode}
              runtimeState={runtimeState}
              workspaceLabel={workspaceLabel}
              lastRefreshedAt={lastRefreshedAt}
              integrations={currentIntegrations}
              issues={currentIssues}
              issuesError={liveIssuesError}
              history={currentHistory}
              activity={currentActivity}
              currentAnalysis={currentAnalysis}
              releaseReport={mode === 'demo' ? demoReleaseReport : liveReleaseReport}
              passports={currentPassportsData.passports}
              pendingWatchAlerts={currentChangeWatch.metrics.pendingReviews}
              isLoading={isAnalyzing || isRefreshing}
              onStartReview={(key) => handleSelectAndAnalyze(key, false, true)}
              onExploreSample={handleExploreSample}
              onNavigate={handleNavigate}
            />
          )}

          {activePage === 'explorer' && (
            <ImpactExplorerPage
              mode={mode}
              issues={currentIssues}
              selectedIssueKey={currentSelectedKey}
              analysis={currentAnalysis}
              isAnalyzing={isAnalyzing}
              error={analysisError}
              onSelectAndAnalyze={(key, force) => handleSelectAndAnalyze(key, force)}
              onRequestCreateTask={(rec) => {
                setPendingTaskPassportId(null);
                setPendingTaskRec(rec);
              }}
              onOpenNewReview={() => setShowNewReviewModal(true)}
              onCreatePassportFromIssue={(issueKey) =>
                handleLaunchPassportCreation({
                  sourceOrigin: 'impact_analysis',
                  issueKey,
                })
              }
            />
          )}

          {activePage === 'readiness' && (
            <ReleaseReadinessPage
              mode={mode}
              projects={mode === 'demo' ? DEMO_RELEASE_PROJECTS : liveReleaseProjects}
              versionsByProject={
                mode === 'demo' ? DEMO_RELEASE_VERSIONS : liveVersionsByProject
              }
              selectedProjectKey={
                mode === 'demo' ? demoReleaseProjectKey : liveReleaseProjectKey
              }
              selectedReleaseName={
                mode === 'demo' ? demoReleaseName : liveReleaseName
              }
              report={mode === 'demo' ? demoReleaseReport : liveReleaseReport}
              referenceAfterReport={mode === 'demo' ? demoReferenceReadyReport : null}
              completedTaskCount={currentActivity.filter((a) => a.type === 'task_created').length}
              isLoadingProjects={mode === 'live' && rrLoadingProjects}
              isLoadingVersions={mode === 'live' && rrLoadingVersions}
              isAssessing={mode === 'live' && rrAssessing}
              error={rrError}
              rovoEnabled={rovoEnabled}
              onSelectProject={(pk) => void handleSelectReleaseProject(pk)}
              onSelectRelease={(rel) => {
                if (mode === 'demo') setDemoReleaseName(rel);
                else setLiveReleaseName(rel);
              }}
              onRunReview={(params) => void handleRunReleaseReadinessReview(params)}
              onInspectIssue={(key) => void handleSelectAndAnalyze(key, false, true)}
              onRequestCreateTask={(rec) => {
                setPendingTaskPassportId(null);
                setPendingTaskRec(rec);
              }}
              onOpenPassports={() => handleNavigate('passports')}
              onOpenChangeWatch={() => handleNavigate('change-watch')}
            />
          )}

          {activePage === 'passports' && (
            <ChangeReviewPassportsPage
              mode={mode}
              data={currentPassportsData}
              issues={currentIssues}
              currentAnalysis={currentAnalysis}
              changeWatchData={currentChangeWatch}
              currentSimResult={currentSimResult}
              savedScenarios={currentSavedScenarios}
              selectedPassportId={selectedPassportId}
              isLoading={passportsLoading}
              error={passportsError}
              pendingCreateDraft={pendingPassportDraft}
              onClearPendingCreateDraft={() => setPendingPassportDraft(null)}
              onSelectPassport={setSelectedPassportId}
              onRefresh={handleRefreshPassports}
              onCreatePassport={handleCreatePassport}
              onUpdateDraft={handleUpdatePassportDraft}
              onTransitionStatus={handleTransitionPassportStatus}
              onAssignReviewer={handleAssignPassportReviewer}
              onRecordDecision={handleRecordPassportDecision}
              onReopenPassport={handleReopenPassport}
              onReassessPassport={handleReassessPassport}
              onAttachWhatIf={handleAttachWhatIfToPassport}
              onRequestCreateTask={(rec, passportId) => {
                setPendingTaskPassportId(passportId);
                setPendingTaskRec(rec);
              }}
              onLoadConfluenceContext={handleLoadConfluenceContext}
              onPublishToConfluence={handlePublishPassportToConfluence}
              onSimulateDemoChangeWatchOnPassport={(issueKey) => {
                const preset = DEMO_CHANGE_WATCH_INITIAL.changes.length
                  ? {
                      id: 'demo-passport-cw-sim',
                      label: `Simulate Priority & Dependency Shift (${issueKey})`,
                      description: `Simulates a Change Watch priority escalation on ${issueKey}.`,
                      targetIssueKey: issueKey,
                      eventPayload: {
                        eventType: 'avi:jira:updated:issue',
                        issue: {
                          id: `demo-${issueKey}`,
                          key: issueKey,
                          fields: {
                            summary:
                              demoAnalyses[issueKey]?.rootIssue.summary || `Change on ${issueKey}`,
                            project: {
                              id: 'proj-payments',
                              key: demoAnalyses[issueKey]?.rootIssue.projectKey || 'PAYMENTS',
                              name:
                                demoAnalyses[issueKey]?.rootIssue.projectName || 'Payments Core',
                            },
                            priority: { name: 'Blocker' },
                            status: { name: 'In Progress' },
                            duedate: '2026-12-08',
                          },
                        },
                        changelog: {
                          id: `demo-cl-passport-${Date.now()}`,
                          items: [
                            {
                              field: 'priority',
                              fieldId: 'priority',
                              fromString: 'Highest',
                              toString: 'Blocker',
                            },
                            {
                              field: 'duedate',
                              fieldId: 'duedate',
                              fromString: '2026-12-10',
                              toString: '2026-12-08',
                            },
                          ],
                        },
                      },
                    }
                  : null;
                if (preset) handleTriggerDemoWatchEvent(preset);
              }}
            />
          )}

          {activePage === 'simulator' && (
            <WhatIfSimulatorPage
              mode={mode}
              issues={currentIssues}
              baselineAnalysis={currentAnalysis}
              settings={currentSettings}
              simResult={currentSimResult}
              savedScenarios={currentSavedScenarios}
              isSimulating={isSimulating}
              isLoadingBaseline={isAnalyzing}
              error={simError}
              changeWatchAnchor={simChangeWatchAnchor}
              onClearChangeWatchAnchor={() => setSimChangeWatchAnchor(null)}
              onSelectBaselineIssue={handleSelectSimBaselineIssue}
              onRunSimulation={handleRunWhatIfSimulation}
              onSaveScenario={handleSaveWhatIfScenario}
              onDeleteScenario={handleDeleteWhatIfScenario}
              onRequestCreateTask={(rec) => {
                setPendingTaskPassportId(null);
                setPendingTaskRec(rec);
              }}
              onCreatePassportFromSimulation={(simResult) =>
                handleLaunchPassportCreation({
                  sourceOrigin: 'what_if_simulation',
                  issueKey: simResult.baselineAnalysis.rootIssue.key,
                  whatIfSimulationResult: simResult,
                })
              }
              onLoadPay104Demo={handleLoadPay104Demo}
            />
          )}

          {activePage === 'change-watch' && (
            <ChangeWatchPage
              mode={mode}
              data={currentChangeWatch}
              issues={currentIssues}
              isLoading={cwLoading}
              error={cwError}
              onRefresh={handleRefreshChangeWatch}
              onCreateWatch={handleCreateWatch}
              onToggleWatch={handleToggleWatch}
              onRemoveWatch={handleRemoveWatch}
              onMarkNotification={handleMarkWatchNotification}
              onRecheckIssueNow={handleRecheckWatchIssueNow}
              onOpenImpactAnalysis={(key) => void handleSelectAndAnalyze(key, false, true)}
              onExploreInWhatIf={handleExploreChangeInWhatIf}
              onCreatePassportFromChangeWatch={(change) =>
                handleLaunchPassportCreation({
                  sourceOrigin: 'change_watch',
                  issueKey: change.issueKey,
                  sourceChangeWatchId: change.changeId,
                })
              }
              onTriggerDemoEvent={handleTriggerDemoWatchEvent}
            />
          )}

          {activePage === 'risk' && (
            <RiskAnalysisPage
              analysis={currentAnalysis}
              history={currentHistory}
              settings={currentSettings}
              initialSeverityFilter={riskFilterPreset}
              onInspectIssue={(key) => handleSelectAndAnalyze(key, false)}
              onRequestCreateTask={(rec) => {
                setPendingTaskPassportId(null);
                setPendingTaskRec(rec);
              }}
            />
          )}

          {activePage === 'activity' && (
            <ActivityPage
              activity={currentActivity}
              history={currentHistory}
              onInspectIssue={(key) => handleSelectAndAnalyze(key, false, true)}
            />
          )}

          {activePage === 'integrations' && (
            <IntegrationsPage
              mode={mode}
              runtimeState={runtimeState}
              integrations={currentIntegrations}
              isRefreshing={isRefreshing}
              error={analysisError}
              onRefreshHealth={handleRefreshHealth}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              mode={mode}
              inForgeRuntime={forgeCtx.inForgeRuntime}
              runtimeState={runtimeState}
              settings={currentSettings}
              onToggleMode={handleToggleMode}
              onSaveSettings={handleSaveSettings}
              onClearCache={handleClearCache}
              onNavigate={handleNavigate}
            />
          )}
        </main>
      </div>

      {showCommandPalette && (
        <CommandPalette
          open={showCommandPalette}
          issues={currentIssues}
          history={currentHistory}
          mode={mode}
          onClose={() => setShowCommandPalette(false)}
          onNavigate={(p) => handleNavigate(p)}
          onSelectIssue={(key) => void handleSelectAndAnalyze(key, false, true)}
          onNewAnalysis={() => setShowNewReviewModal(true)}
          onRefresh={() => void handleRefresh()}
        />
      )}

      {showNewReviewModal && (
        <NewReviewModal
          mode={mode}
          issues={currentIssues}
          onClose={() => setShowNewReviewModal(false)}
          onStartReview={(key) => handleSelectAndAnalyze(key, false, true)}
          onExploreSample={handleExploreSample}
        />
      )}

      {pendingTaskRec && modalBaseAnalysis && (
        <ConfirmTaskModal
          recommendation={pendingTaskRec}
          rootIssueKey={modalBaseAnalysis.rootIssue.key}
          defaultProjectKey={modalBaseAnalysis.rootIssue.projectKey}
          mode={mode}
          isSubmitting={isCreatingTask}
          onCancel={() => {
            setPendingTaskRec(null);
            setPendingTaskPassportId(null);
          }}
          onConfirm={handleConfirmCreateTask}
        />
      )}

      {toasts.length > 0 && (
        <div className="rm-toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="rm-toast">
              <span>{t.text}</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'var(--rm-dark-muted)', cursor: 'pointer', padding: 0 }}
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
