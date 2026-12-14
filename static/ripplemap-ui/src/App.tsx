import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ConfirmTaskModal } from './components/ConfirmTaskModal';
import { DemoBanner } from './components/DemoBanner';
import { DEMO_WALKTHROUGH_STEPS, GuidedWalkthrough } from './components/GuidedWalkthrough';
import { NewReviewModal } from './components/NewReviewModal';
import { SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import {
  DEMO_ACTIVITY,
  DEMO_ANALYSES,
  DEMO_DEFAULT_SETTINGS,
  DEMO_HISTORY,
  DEMO_INTEGRATIONS,
  DEMO_ISSUES,
} from './demo/sampleOrg';
import { ActivityPage } from './features/activity/ActivityPage';
import { OverviewPage } from './features/dashboard/OverviewPage';
import { ImpactExplorerPage } from './features/impact-explorer/ImpactExplorerPage';
import { RiskAnalysisPage } from './features/risk-analysis/RiskAnalysisPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { IssuePanelView } from './pages/IssuePanelView';
import { SettingsPage } from './pages/SettingsPage';
import {
  clearLiveHistoryCache,
  createLiveJiraTask,
  detectForgeContext,
  fetchDashboardBootstrap,
  refreshLiveIntegrationsHealth,
  runLiveImpactAnalysis,
  saveLiveSettings,
  type ForgeContextInfo,
} from './services/bridgeClient';
import type {
  ActivityEvent,
  AnalysisHistoryItem,
  CreateTaskInput,
  DashboardPage,
  ImpactAnalysis,
  IntegrationStatus,
  IssueSummaryItem,
  RecommendedAction,
  SettingsConfig,
} from './types';

interface ToastItem {
  id: string;
  text: string;
}

export const App: React.FC = () => {
  const [forgeCtx, setForgeCtx] = useState<ForgeContextInfo>({
    inForgeRuntime: false,
    isIssuePanel: false,
  });
  const [bootstrapped, setBootstrapped] = useState(false);
  const [mode, setMode] = useState<'live' | 'demo'>('demo');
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

  // Demo state (isolated in-memory simulation)
  const [demoSelectedKey, setDemoSelectedKey] = useState<string>('PAY-104');
  const [demoAnalyses, setDemoAnalyses] = useState<Record<string, ImpactAnalysis>>(DEMO_ANALYSES);
  const [demoHistory, setDemoHistory] = useState<AnalysisHistoryItem[]>(DEMO_HISTORY);
  const [demoActivity, setDemoActivity] = useState<ActivityEvent[]>(DEMO_ACTIVITY);
  const [demoSettings, setDemoSettings] = useState<SettingsConfig>(DEMO_DEFAULT_SETTINGS);

  // Walkthrough state (Demo Mode only)
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState(0);

  // UI operational states
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [showNewReviewModal, setShowNewReviewModal] = useState(false);
  const [pendingTaskRec, setPendingTaskRec] = useState<RecommendedAction | null>(null);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = (text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  };

  const loadLiveBootstrap = async (ctx: ForgeContextInfo) => {
    setIsRefreshing(true);
    try {
      const data = await fetchDashboardBootstrap();
      setLiveHistory(data.history);
      setLiveActivity(data.activity);
      setLiveSettings(data.settings);
      setLiveIssues(data.issues);
      setLiveIntegrations(data.integrations);
      setLiveSiteBaseUrl(data.siteBaseUrl || ctx.siteUrl);
      setLiveIssuesError(data.issuesError);
      setLastRefreshedAt(data.lastRefreshedAt || new Date().toISOString());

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
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to load workspace data');
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const ctx = await detectForgeContext();
      if (!active) return;
      setForgeCtx(ctx);
      if (ctx.inForgeRuntime) {
        setMode('live');
        await loadLiveBootstrap(ctx);
      } else {
        setMode('demo');
        setLastRefreshedAt('2026-12-06T18:30:00Z');
      }
      if (active) setBootstrapped(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const currentIssues = mode === 'demo' ? DEMO_ISSUES : liveIssues;
  const currentHistory = mode === 'demo' ? demoHistory : liveHistory;
  const currentActivity = mode === 'demo' ? demoActivity : liveActivity;
  const currentIntegrations = mode === 'demo' ? DEMO_INTEGRATIONS : liveIntegrations;
  const currentSettings = mode === 'demo' ? demoSettings : liveSettings;
  const currentSelectedKey = mode === 'demo' ? demoSelectedKey : liveSelectedKey;
  const currentAnalysis =
    mode === 'demo' ? demoAnalyses[demoSelectedKey] ?? DEMO_ANALYSES['PAY-104'] : liveAnalysis;

  const workspaceLabel = (() => {
    if (mode === 'demo') return 'Sample Org (Demo)';
    const rawUrl = liveSiteBaseUrl || forgeCtx.siteUrl;
    if (!rawUrl) return 'Atlassian Cloud';
    try {
      return new URL(rawUrl).hostname;
    } catch {
      return rawUrl;
    }
  })();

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
    setActivePage(page);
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
    setDemoSelectedKey('PAY-104');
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
      if (!forgeCtx.inForgeRuntime) {
        setAnalysisError(
          'Live Mode requires running inside Atlassian Jira via Forge. Remaining in Demo Mode in local browser preview.'
        );
        return;
      }
      setWalkthroughActive(false);
      setMode('live');
      if (liveIntegrations.length === 0) {
        await loadLiveBootstrap(forgeCtx);
      }
    } else {
      setMode('demo');
      setDemoSelectedKey('PAY-104');
    }
  };

  const handleConfirmCreateTask = async (input: CreateTaskInput) => {
    if (!pendingTaskRec) return;
    setIsCreatingTask(true);

    try {
      if (mode === 'demo') {
        const simKey = `${input.projectKey}-SIM-${Math.floor(100 + Math.random() * 899)}`;
        const activeDemo = currentAnalysis!;
        const updatedDemo = {
          ...activeDemo,
          recommendations: activeDemo.recommendations.map((r) =>
            r.id === pendingTaskRec.id ? { ...r, executedIssueKey: simKey } : r
          ),
        };
        setDemoAnalyses((prev) => ({ ...prev, [updatedDemo.rootIssue.key]: updatedDemo }));
        setDemoActivity((prev) => [
          {
            id: `demo-task-${Date.now()}`,
            type: 'task_created',
            title: `[DEMO SIMULATION] Created ${simKey}`,
            detail: input.summary,
            issueKey: updatedDemo.rootIssue.key,
            createdIssueKey: simKey,
            timestamp: new Date().toISOString(),
            mode: 'demo',
          },
          ...prev,
        ]);
        pushToast(`Demo simulation recorded ${simKey} (no live Jira write performed).`);
        setPendingTaskRec(null);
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
        const data = await fetchDashboardBootstrap();
        setLiveActivity(data.activity);
        pushToast(res.message);
        setPendingTaskRec(null);
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Failed to create Jira task');
    } finally {
      setIsCreatingTask(false);
    }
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

  if (!bootstrapped) {
    return (
      <div style={{ padding: 32, maxWidth: 960, margin: '0 auto' }}>
        <div className="rm-skeleton" style={{ height: 24, width: 220, marginBottom: 14 }} />
        <div className="rm-skeleton" style={{ height: 140, width: '100%' }} />
      </div>
    );
  }

  if (forgeCtx.isIssuePanel) {
    return (
      <>
        {mode === 'demo' && (
          <DemoBanner
            inForgeRuntime={forgeCtx.inForgeRuntime}
            walkthroughActive={false}
            onStartWalkthrough={handleExploreSample}
            onResetDemo={handleResetDemo}
            onSwitchToLive={handleToggleMode}
          />
        )}
        <IssuePanelView
          issueKey={currentSelectedKey}
          mode={mode}
          analysis={currentAnalysis}
          isAnalyzing={isAnalyzing}
          error={analysisError}
          siteUrl={liveSiteBaseUrl || forgeCtx.siteUrl}
          onAnalyze={(force) => handleSelectAndAnalyze(currentSelectedKey, force)}
          onRequestCreateTask={(rec) => setPendingTaskRec(rec)}
          onToggleMode={handleToggleMode}
        />
        {pendingTaskRec && currentAnalysis && (
          <ConfirmTaskModal
            recommendation={pendingTaskRec}
            rootIssueKey={currentAnalysis.rootIssue.key}
            defaultProjectKey={currentAnalysis.rootIssue.projectKey}
            mode={mode}
            isSubmitting={isCreatingTask}
            onCancel={() => setPendingTaskRec(null)}
            onConfirm={handleConfirmCreateTask}
          />
        )}
      </>
    );
  }

  return (
    <div className="rm-shell">
      <SidebarNav
        activePage={activePage}
        onSelectPage={(p) => handleNavigate(p)}
        mode={mode}
        workspaceLabel={workspaceLabel}
        userLabel={userLabel}
        onToggleMode={handleToggleMode}
      />

      <div className="rm-main">
        {mode === 'demo' && (
          <DemoBanner
            inForgeRuntime={forgeCtx.inForgeRuntime}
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
          isRefreshing={isRefreshing}
          onRefresh={handleRefresh}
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

          {analysisError && activePage !== 'explorer' && activePage !== 'integrations' && (
            <div className="rm-alert rm-alert-error" style={{ marginBottom: 14 }}>
              {analysisError}
            </div>
          )}

          {activePage === 'overview' && (
            <OverviewPage
              mode={mode}
              workspaceLabel={workspaceLabel}
              lastRefreshedAt={lastRefreshedAt}
              integrations={currentIntegrations}
              issues={currentIssues}
              issuesError={liveIssuesError}
              history={currentHistory}
              activity={currentActivity}
              currentAnalysis={currentAnalysis}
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
              onRequestCreateTask={(rec) => setPendingTaskRec(rec)}
              onOpenNewReview={() => setShowNewReviewModal(true)}
            />
          )}

          {activePage === 'risk' && (
            <RiskAnalysisPage
              analysis={currentAnalysis}
              history={currentHistory}
              settings={currentSettings}
              initialSeverityFilter={riskFilterPreset}
              onInspectIssue={(key) => handleSelectAndAnalyze(key, false)}
              onRequestCreateTask={(rec) => setPendingTaskRec(rec)}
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
              settings={currentSettings}
              onToggleMode={handleToggleMode}
              onSaveSettings={handleSaveSettings}
              onClearCache={handleClearCache}
              onNavigate={handleNavigate}
            />
          )}
        </main>
      </div>

      {showNewReviewModal && (
        <NewReviewModal
          mode={mode}
          issues={currentIssues}
          onClose={() => setShowNewReviewModal(false)}
          onStartReview={(key) => handleSelectAndAnalyze(key, false, true)}
          onExploreSample={handleExploreSample}
        />
      )}

      {pendingTaskRec && currentAnalysis && (
        <ConfirmTaskModal
          recommendation={pendingTaskRec}
          rootIssueKey={currentAnalysis.rootIssue.key}
          defaultProjectKey={currentAnalysis.rootIssue.projectKey}
          mode={mode}
          isSubmitting={isCreatingTask}
          onCancel={() => setPendingTaskRec(null)}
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
                style={{ background: 'none', border: 'none', color: '#9FADBC', cursor: 'pointer', padding: 0 }}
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
