import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  FlaskConical,
  GitCompare,
  Info,
  Play,
  PlusCircle,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { NodeDetailsDrawer } from '../../components/NodeDetailsDrawer';
import { RippleMark } from '../../components/RippleMark';
import { RiskMeter } from '../../components/RiskMeter';
import {
  ConfidenceBadge,
  RiskBadge,
  SourceBadge,
  TierBadge,
} from '../../components/StatusBadge';
import { DEMO_WHATIF_DEFAULT_SCENARIO } from '../../demo/sampleOrg';
import { openAtlassianUrl } from '../../services/bridgeClient';
import {
  buildSavedScenarioRecord,
  normalizeWhatIfScenario,
  runDemoWhatIfSimulation,
} from '../../services/whatIfSimulatorClient';
import type {
  ImpactAnalysis,
  ImpactNode,
  IssueSummaryItem,
  RecommendedAction,
  RiskLevel,
  SavedWhatIfScenario,
  SettingsConfig,
  WhatIfChangeScope,
  WhatIfChangeType,
  WhatIfEntityImpact,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
  WhatIfStartingPointType,
} from '../../types';
import { DependencyGraph } from '../impact-explorer/DependencyGraph';

interface WhatIfSimulatorPageProps {
  mode: 'live' | 'demo';
  issues: IssueSummaryItem[];
  baselineAnalysis: ImpactAnalysis | null;
  settings: SettingsConfig;
  simResult: WhatIfSimulationResult | null;
  savedScenarios: SavedWhatIfScenario[];
  isSimulating: boolean;
  isLoadingBaseline: boolean;
  error: string | null;
  changeWatchAnchor?: {
    issueKey: string;
    changeSummary: string;
    observedRiskText: string;
    nonce: number;
  } | null;
  onClearChangeWatchAnchor?: () => void;
  onSelectBaselineIssue: (issueKey: string) => Promise<void>;
  onRunSimulation: (scenario: WhatIfScenarioInput) => Promise<void>;
  onSaveScenario: (record: SavedWhatIfScenario) => Promise<void>;
  onDeleteScenario: (scenarioId: string) => Promise<void>;
  onRequestCreateTask: (rec: RecommendedAction) => void;
  onCreatePassportFromSimulation?: (simResult: WhatIfSimulationResult) => void;
  onLoadPay104Demo: () => void;
}

const CHANGE_TYPE_OPTIONS: { value: WhatIfChangeType; label: string }[] = [
  { value: 'authentication_change', label: 'Authentication change' },
  { value: 'api_modification', label: 'API modification' },
  { value: 'database_schema_change', label: 'Database schema change' },
  { value: 'service_replacement', label: 'Service replacement' },
  { value: 'dependency_upgrade', label: 'Dependency upgrade' },
  { value: 'configuration_change', label: 'Configuration change' },
];

const CHANGE_SCOPE_OPTIONS: { value: WhatIfChangeScope; label: string }[] = [
  { value: 'isolated', label: 'Isolated (local component/project)' },
  { value: 'cross_component', label: 'Cross-component (shared components)' },
  { value: 'cross_project', label: 'Cross-project (multi-team dependencies)' },
  { value: 'org_wide', label: 'Org-wide (all teams, docs & goals)' },
];

const SEVERITY_OPTIONS: RiskLevel[] = ['Low', 'Medium', 'High', 'Critical'];

function classificationBadge(cls: 'verified' | 'inferred' | 'hypothetical') {
  if (cls === 'verified') {
    return <span className="rm-badge rm-badge-primary">Verified</span>;
  }
  if (cls === 'inferred') {
    return <span className="rm-badge rm-badge-medium">Inferred</span>;
  }
  return <span className="rm-badge rm-badge-hypothetical">Hypothetical assumption</span>;
}

function formatSignedDelta(value: number, suffix = ''): string {
  if (value > 0) return `+${value}${suffix}`;
  return `${value}${suffix}`;
}

export const WhatIfSimulatorPage: React.FC<WhatIfSimulatorPageProps> = ({
  mode,
  issues,
  baselineAnalysis,
  settings,
  simResult,
  savedScenarios,
  isSimulating,
  isLoadingBaseline,
  error,
  changeWatchAnchor,
  onClearChangeWatchAnchor,
  onSelectBaselineIssue,
  onRunSimulation,
  onSaveScenario,
  onDeleteScenario,
  onRequestCreateTask,
  onCreatePassportFromSimulation,
  onLoadPay104Demo,
}) => {
  const effectiveBaseline = simResult?.baselineAnalysis ?? baselineAnalysis;

  const [draft, setDraft] = useState<WhatIfScenarioInput>(() =>
    mode === 'demo'
      ? DEMO_WHATIF_DEFAULT_SCENARIO
      : normalizeWhatIfScenario({}, effectiveBaseline ?? ({
          rootIssue: {
            key: issues[0]?.key || '',
            projectKey: issues[0]?.projectKey || '',
            components: [],
            fixVersions: [],
          },
          risk: { riskLevel: 'Medium' },
        } as unknown as ImpactAnalysis))
  );

  const [manualIssueInput, setManualIssueInput] = useState<string>(
    mode === 'demo' ? 'PAY-104' : effectiveBaseline?.rootIssue.key || issues[0]?.key || ''
  );
  const [rightTab, setRightTab] = useState<'comparison' | 'compare_saved' | 'evidence' | 'actions'>('comparison');
  const [selectedNode, setSelectedNode] = useState<ImpactNode | null>(null);
  const [drawerNode, setDrawerNode] = useState<ImpactNode | null>(null);
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Scenario-to-scenario comparison state
  const [compareLeftId, setCompareLeftId] = useState<string>('CURRENT');
  const [compareRightId, setCompareRightId] = useState<string>(
    savedScenarios[1]?.scenarioId || savedScenarios[0]?.scenarioId || ''
  );

  // Keep draft issue key synced when baseline issue changes in Demo Mode or initial Live load
  useEffect(() => {
    if (mode === 'demo') {
      if (effectiveBaseline?.rootIssue.key === 'PAY-104' && !draft.issueKey) {
        setDraft(DEMO_WHATIF_DEFAULT_SCENARIO);
        setManualIssueInput('PAY-104');
      } else if (effectiveBaseline && effectiveBaseline.rootIssue.key !== draft.issueKey) {
        setManualIssueInput(effectiveBaseline.rootIssue.key);
        setDraft((prev) => ({
          ...prev,
          issueKey: effectiveBaseline.rootIssue.key,
          projectKey: effectiveBaseline.rootIssue.projectKey,
          componentName: effectiveBaseline.rootIssue.components[0] || prev.componentName,
        }));
      }
      return;
    }

    if (effectiveBaseline && !draft.issueKey) {
      setManualIssueInput(effectiveBaseline.rootIssue.key);
      setDraft((prev) => ({
        ...prev,
        issueKey: effectiveBaseline.rootIssue.key,
        projectKey: effectiveBaseline.rootIssue.projectKey,
        componentName: effectiveBaseline.rootIssue.components[0] || prev.componentName,
        affectedComponent: prev.affectedComponent || effectiveBaseline.rootIssue.components[0] || '',
        proposedRelease: prev.proposedRelease || effectiveBaseline.rootIssue.fixVersions[0] || '',
      }));
    }
  }, [mode, effectiveBaseline?.rootIssue.key]);

  // Ensure compareRightId points to a valid saved scenario when available
  useEffect(() => {
    if (savedScenarios.length > 0 && !savedScenarios.some((s) => s.scenarioId === compareRightId)) {
      const alt = savedScenarios.find((s) => s.scenarioId !== compareLeftId) || savedScenarios[0];
      setCompareRightId(alt.scenarioId);
    }
  }, [savedScenarios, compareLeftId, compareRightId]);

  useEffect(() => {
    if (!changeWatchAnchor) return;
    setManualIssueInput(changeWatchAnchor.issueKey);
    setDraft((prev) => ({
      ...prev,
      startingPointType: 'issue',
      issueKey: changeWatchAnchor.issueKey,
      changeDescription:
        prev.changeDescription ||
        `Explore follow-on impact after observed Jira change: ${changeWatchAnchor.changeSummary}`,
    }));
  }, [changeWatchAnchor?.nonce]);

  const availableProjects = useMemo(() => {
    const keys = new Set<string>(issues.map((i) => i.projectKey));
    if (effectiveBaseline) {
      keys.add(effectiveBaseline.rootIssue.projectKey);
      for (const n of effectiveBaseline.nodes) {
        if (n.projectKey) keys.add(n.projectKey);
      }
    }
    return Array.from(keys).filter(Boolean).sort();
  }, [issues, effectiveBaseline]);

  const availableComponents = useMemo(() => {
    const comps = new Set<string>(effectiveBaseline?.rootIssue.components ?? []);
    if (effectiveBaseline) {
      for (const n of effectiveBaseline.nodes) {
        if (n.entityType === 'component' || n.entityType === 'service') {
          comps.add(n.key);
        }
      }
    }
    return Array.from(comps).filter(Boolean);
  }, [effectiveBaseline]);

  const availableDependencies = useMemo(() => {
    if (!effectiveBaseline) return [];
    const rootId = `issue:${effectiveBaseline.rootIssue.key}`;
    return effectiveBaseline.nodes.filter(
      (n) =>
        n.id !== rootId &&
        ['issue', 'component', 'service', 'confluence_page'].includes(n.entityType)
    );
  }, [effectiveBaseline]);

  const availableReleases = useMemo(() => {
    return Array.from(new Set(effectiveBaseline?.rootIssue.fixVersions ?? [])).filter(Boolean);
  }, [effectiveBaseline]);

  const activeInspectionNode = useMemo(() => {
    const analysis = simResult?.simulatedAnalysis;
    if (!analysis) return null;
    if (selectedNode && analysis.nodes.some((n) => n.id === selectedNode.id)) {
      return selectedNode;
    }
    return analysis.nodes.find((n) => n.id === `issue:${analysis.rootIssue.key}`) ?? null;
  }, [simResult, selectedNode]);

  const matchedEvidenceForActive = useMemo(() => {
    if (!simResult || !activeInspectionNode) return [];
    return simResult.simulatedAnalysis.evidence.filter((ev) =>
      activeInspectionNode.evidenceIds.includes(ev.id)
    );
  }, [simResult, activeInspectionNode]);

  const groupedEvidence = useMemo(() => {
    const evs = simResult?.simulatedAnalysis.evidence ?? [];
    return {
      verified: evs.filter((e) => e.verified && !e.isHypothetical),
      inferred: evs.filter((e) => !e.verified && !e.isHypothetical),
      hypothetical: evs.filter((e) => Boolean(e.isHypothetical)),
    };
  }, [simResult]);

  const blastRadiusBreakdown = useMemo(() => {
    if (!simResult) return null;
    const rootId = `issue:${simResult.simulatedAnalysis.rootIssue.key}`;
    const nodes = simResult.simulatedAnalysis.nodes.filter((n) => n.id !== rootId);
    const directIssues = nodes.filter((n) => n.entityType === 'issue' && n.tier === 'direct').length;
    const projects = new Set(
      nodes.map((n) => n.projectKey).filter((p): p is string => Boolean(p))
    );
    projects.delete(simResult.simulatedAnalysis.rootIssue.projectKey);
    const componentsOrServices = nodes.filter(
      (n) => n.entityType === 'component' || n.entityType === 'service'
    ).length;
    return {
      directIssues,
      indirectProjects: projects.size,
      componentsOrServices,
      teams: simResult.simulatedAnalysis.stats.affectedTeamsCount,
      docs: simResult.simulatedAnalysis.stats.documentationCount,
      pullRequests: simResult.simulatedAnalysis.stats.pullRequestCount,
    };
  }, [simResult]);

  // Compute comparison records for "Compare scenarios" tab
  const currentAsRecord: SavedWhatIfScenario | null = useMemo(() => {
    if (!simResult) return null;
    return {
      ...buildSavedScenarioRecord(simResult, simResult.scenario.name || 'Current Simulation'),
      scenarioId: 'CURRENT',
      name: `Current: ${simResult.scenario.name}`,
    };
  }, [simResult]);

  const resolveCompareSummary = (id: string): SavedWhatIfScenario | null => {
    if (id === 'CURRENT') return currentAsRecord;
    return savedScenarios.find((s) => s.scenarioId === id) ?? null;
  };

  const leftCompare = resolveCompareSummary(compareLeftId);
  const rightCompare = resolveCompareSummary(compareRightId);

  const handleLoadBaselineClick = async () => {
    setLocalError(null);
    const key = manualIssueInput.trim().toUpperCase();
    if (!key) {
      setLocalError('Enter a Jira issue key (e.g., PAY-104) to inspect its live baseline.');
      return;
    }
    try {
      await onSelectBaselineIssue(key);
      setDraft((prev) => ({
        ...prev,
        startingPointType: 'issue',
        issueKey: key,
      }));
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : `Unable to load ${key}`);
    }
  };

  const handleRunClick = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLocalError(null);

    const payload: WhatIfScenarioInput = {
      ...draft,
      issueKey:
        draft.startingPointType === 'issue'
          ? (manualIssueInput.trim().toUpperCase() || draft.issueKey)
          : draft.issueKey,
      name:
        draft.name.trim() ||
        `${manualIssueInput.trim().toUpperCase() || draft.projectKey || 'Scenario'} · ${
          CHANGE_TYPE_OPTIONS.find((c) => c.value === draft.changeType)?.label || 'Simulation'
        }`,
    };

    if (
      mode === 'live' &&
      !payload.issueKey &&
      !(payload.startingPointType === 'project' && payload.projectKey) &&
      !(payload.startingPointType === 'component' && payload.componentName) &&
      !(payload.startingPointType === 'dependency' && payload.dependencyKey)
    ) {
      setLocalError('Select an existing Jira issue, project, component, or dependency to simulate.');
      return;
    }

    try {
      await onRunSimulation(payload);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Simulation failed.');
    }
  };

  const handleResetScenario = () => {
    setLocalError(null);
    if (mode === 'demo') {
      setDraft(DEMO_WHATIF_DEFAULT_SCENARIO);
      setManualIssueInput('PAY-104');
      onLoadPay104Demo();
      return;
    }
    const base = effectiveBaseline;
    const resetDraft: WhatIfScenarioInput = {
      name: base ? `${base.rootIssue.key} · What-if Scenario` : 'New What-if Scenario',
      startingPointType: 'issue',
      issueKey: base?.rootIssue.key || issues[0]?.key || '',
      projectKey: base?.rootIssue.projectKey || issues[0]?.projectKey || '',
      componentName: base?.rootIssue.components[0] || '',
      dependencyKey: '',
      changeDescription: '',
      affectedComponent: base?.rootIssue.components[0] || '',
      changeType: 'authentication_change',
      changeScope: 'cross_project',
      estimatedSeverity: base?.risk.riskLevel || 'Medium',
      proposedRelease: base?.rootIssue.fixVersions[0] || '',
    };
    setDraft(resetDraft);
    setManualIssueInput(resetDraft.issueKey);
  };

  const handleSaveCurrentScenario = async () => {
    if (!simResult) {
      setLocalError('Run a simulation before saving the scenario.');
      return;
    }
    setLocalError(null);
    setIsSaving(true);
    try {
      const record = buildSavedScenarioRecord(
        simResult,
        draft.name.trim() || simResult.scenario.name
      );
      await onSaveScenario(record);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save scenario.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadSavedIntoEditor = async (saved: SavedWhatIfScenario) => {
    setLocalError(null);
    setDraft({ ...saved.scenario });
    setManualIssueInput(saved.scenario.issueKey);
    await onRunSimulation(saved.scenario);
    setRightTab('comparison');
  };

  const displayError = localError || error;

  return (
    <div className="rm-list-stack" style={{ gap: 12 }}>
      {/* Top Simulation Safety & Mode Strip */}
      <div
        className={`rm-alert ${mode === 'demo' ? 'rm-alert-info' : 'rm-alert-warn'}`}
        style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
      >
        <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
          <FlaskConical size={16} />
          <div>
            <strong>
              {mode === 'demo'
                ? 'What-if Simulator (Demo Mode — PAY-104 Sample Org)'
                : 'What-if Simulator (Read-Only Live Workspace Mode)'}
            </strong>
            <div style={{ fontSize: 12 }}>
              {simResult?.notice ||
                'Hypothetical changes are evaluated against RippleMap’s dependency graph and risk engine without creating or modifying Jira issues.'}
            </div>
          </div>
        </div>
        <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
          <span className="rm-badge rm-badge-hypothetical">Simulation Only · No Jira Writes</span>
          {mode === 'demo' && (
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={() => {
                setDraft(DEMO_WHATIF_DEFAULT_SCENARIO);
                setManualIssueInput('PAY-104');
                onLoadPay104Demo();
              }}
            >
              Load PAY-104 Auth Replacement Demo
            </button>
          )}
        </div>
      </div>

      {changeWatchAnchor && (
        <div
          className="rm-alert rm-alert-info"
          style={{ justifyContent: 'space-between', alignItems: 'center' }}
        >
          <div>
            <strong>Anchored from Change Watch ({changeWatchAnchor.issueKey}):</strong>{' '}
            <span>Observed Jira change — {changeWatchAnchor.changeSummary}.</span>{' '}
            <span className="rm-muted">
              ({changeWatchAnchor.observedRiskText}. Hypothetical simulations below do not modify Change Watch alerts or history.)
            </span>
          </div>
          {onClearChangeWatchAnchor && (
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={onClearChangeWatchAnchor}
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {displayError && (
        <div className="rm-alert rm-alert-error" role="alert">
          <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{displayError}</span>
        </div>
      )}

      {/* THREE-PANEL WORKSPACE */}
      <div className="rm-simulator-layout">
        {/* LEFT PANEL — Scenario Configuration (Steps 1 & 2) */}
        <section className="rm-card rm-panel-scroll" aria-label="Scenario configuration">
          <form onSubmit={handleRunClick} className="rm-list-stack" style={{ gap: 12 }}>
            <div className="rm-card-header" style={{ marginBottom: 0 }}>
              <h2 className="rm-card-title">1. Starting Point</h2>
              {mode === 'demo' && <span className="rm-demo-pill">SAMPLE</span>}
            </div>

            <div>
              <label
                htmlFor="sim-starting-type"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Anchor entity type
              </label>
              <select
                id="sim-starting-type"
                className="rm-select"
                value={draft.startingPointType}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    startingPointType: e.target.value as WhatIfStartingPointType,
                  }))
                }
              >
                <option value="issue">Existing Jira issue</option>
                <option value="project">Project</option>
                <option value="component">Software component</option>
                <option value="dependency">Existing dependency / service</option>
              </select>
            </div>

            {/* Issue picker / lookup */}
            {draft.startingPointType === 'issue' && (
              <div className="rm-list-stack" style={{ gap: 6 }}>
                <label
                  htmlFor="sim-issue-input"
                  style={{ fontSize: 11.5, fontWeight: 650 }}
                >
                  Jira issue key
                </label>
                <div className="rm-flex-center" style={{ gap: 6 }}>
                  <input
                    id="sim-issue-input"
                    className="rm-input rm-mono"
                    placeholder="e.g. PAY-104"
                    value={manualIssueInput}
                    onChange={(e) => {
                      const next = e.target.value.toUpperCase();
                      setManualIssueInput(next);
                      setDraft((prev) => ({ ...prev, issueKey: next }));
                    }}
                  />
                  <button
                    type="button"
                    className="rm-btn rm-btn-sm"
                    disabled={isLoadingBaseline || isSimulating}
                    onClick={handleLoadBaselineClick}
                    title="Retrieve baseline issue details"
                  >
                    <Search size={12} />
                    {isLoadingBaseline ? '...' : 'Load'}
                  </button>
                </div>
                {issues.length > 0 && (
                  <select
                    aria-label="Choose workspace issue"
                    className="rm-select"
                    value={issues.some((i) => i.key === manualIssueInput) ? manualIssueInput : ''}
                    onChange={(e) => {
                      const k = e.target.value;
                      if (!k) return;
                      setManualIssueInput(k);
                      setDraft((prev) => ({ ...prev, issueKey: k }));
                      void onSelectBaselineIssue(k);
                    }}
                  >
                    <option value="">Quick-pick from workspace issues...</option>
                    {issues.map((iss) => (
                      <option key={iss.key} value={iss.key}>
                        {iss.key} — {iss.summary.slice(0, 44)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Project picker */}
            {draft.startingPointType === 'project' && (
              <div>
                <label
                  htmlFor="sim-project-select"
                  style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
                >
                  Project key
                </label>
                {availableProjects.length > 0 ? (
                  <select
                    id="sim-project-select"
                    className="rm-select rm-mono"
                    value={draft.projectKey || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, projectKey: e.target.value.toUpperCase() }))
                    }
                  >
                    {availableProjects.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="sim-project-select"
                    className="rm-input rm-mono"
                    placeholder="e.g. PAYMENTS"
                    value={draft.projectKey || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, projectKey: e.target.value.toUpperCase() }))
                    }
                  />
                )}
              </div>
            )}

            {/* Component picker */}
            {draft.startingPointType === 'component' && (
              <div>
                <label
                  htmlFor="sim-component-select"
                  style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
                >
                  Software component
                </label>
                <input
                  id="sim-component-select"
                  className="rm-input"
                  placeholder="e.g. payment-auth-gateway"
                  value={draft.componentName || ''}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      componentName: e.target.value,
                      affectedComponent: prev.affectedComponent || e.target.value,
                    }))
                  }
                />
                {availableComponents.length > 0 && (
                  <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                    {availableComponents.map((comp) => (
                      <button
                        key={comp}
                        type="button"
                        className="rm-btn rm-btn-sm"
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            componentName: comp,
                            affectedComponent: comp,
                          }))
                        }
                      >
                        {comp}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Dependency / Service picker */}
            {draft.startingPointType === 'dependency' && (
              <div>
                <label
                  htmlFor="sim-dep-select"
                  style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
                >
                  Connected dependency or service
                </label>
                {availableDependencies.length > 0 ? (
                  <select
                    id="sim-dep-select"
                    className="rm-select"
                    value={draft.dependencyKey || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, dependencyKey: e.target.value }))
                    }
                  >
                    <option value="">Select connected entity...</option>
                    {availableDependencies.map((d) => (
                      <option key={d.id} value={d.key}>
                        {d.key} ({d.entityType.replace('_', ' ')})
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="sim-dep-select"
                    className="rm-input rm-mono"
                    placeholder="e.g. AUTH-42"
                    value={draft.dependencyKey || ''}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, dependencyKey: e.target.value.toUpperCase() }))
                    }
                  />
                )}
              </div>
            )}

            {/* Active Baseline Snapshot */}
            {effectiveBaseline && (
              <div
                className="rm-card-compact"
                style={{ background: 'var(--rm-surface-subtle)', fontSize: 12 }}
              >
                <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                  <span className="rm-mono" style={{ fontWeight: 700 }}>
                    Baseline: {effectiveBaseline.rootIssue.key}
                  </span>
                  <RiskBadge
                    level={effectiveBaseline.risk.riskLevel}
                    score={effectiveBaseline.risk.overallScore}
                  />
                </div>
                <div style={{ fontWeight: 600, marginBottom: 3 }}>
                  {effectiveBaseline.rootIssue.summary}
                </div>
                <div className="rm-muted" style={{ fontSize: 11 }}>
                  Project: {effectiveBaseline.rootIssue.projectKey} · Links:{' '}
                  {effectiveBaseline.nodes.length - 1} · Teams:{' '}
                  {effectiveBaseline.stats.affectedTeamsCount}
                </div>
              </div>
            )}

            <hr style={{ border: 'none', borderTop: '1px solid var(--rm-border)', margin: '2px 0' }} />

            <div className="rm-card-header" style={{ marginBottom: 0 }}>
              <h2 className="rm-card-title">2. Hypothetical Change</h2>
            </div>

            <div>
              <label
                htmlFor="sim-scenario-name"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Scenario name
              </label>
              <input
                id="sim-scenario-name"
                className="rm-input"
                placeholder="e.g. Auth service replacement"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>

            <div>
              <label
                htmlFor="sim-change-type"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Change type
              </label>
              <select
                id="sim-change-type"
                className="rm-select"
                value={draft.changeType}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    changeType: e.target.value as WhatIfChangeType,
                  }))
                }
              >
                {CHANGE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="sim-change-desc"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Change description
              </label>
              <textarea
                id="sim-change-desc"
                className="rm-textarea"
                rows={3}
                placeholder="Describe the proposed technical change..."
                value={draft.changeDescription}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, changeDescription: e.target.value }))
                }
              />
            </div>

            <div>
              <label
                htmlFor="sim-affected-comp"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Affected component / service
              </label>
              <input
                id="sim-affected-comp"
                className="rm-input"
                placeholder="e.g. payment-auth-gateway"
                value={draft.affectedComponent}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, affectedComponent: e.target.value }))
                }
              />
              {availableComponents.length > 0 && (
                <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                  {availableComponents.map((comp) => (
                    <button
                      key={comp}
                      type="button"
                      className="rm-btn rm-btn-sm"
                      style={{ padding: '2px 7px', fontSize: 11 }}
                      onClick={() => setDraft((prev) => ({ ...prev, affectedComponent: comp }))}
                    >
                      {comp}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="sim-change-scope"
                style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
              >
                Expected change scope
              </label>
              <select
                id="sim-change-scope"
                className="rm-select"
                value={draft.changeScope}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    changeScope: e.target.value as WhatIfChangeScope,
                  }))
                }
              >
                {CHANGE_SCOPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="rm-grid-2" style={{ gap: 8 }}>
              <div>
                <label
                  htmlFor="sim-severity"
                  style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
                >
                  Estimated severity
                </label>
                <select
                  id="sim-severity"
                  className="rm-select"
                  value={draft.estimatedSeverity}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      estimatedSeverity: e.target.value as RiskLevel,
                    }))
                  }
                >
                  {SEVERITY_OPTIONS.map((sev) => (
                    <option key={sev} value={sev}>
                      {sev}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="sim-release"
                  style={{ display: 'block', fontSize: 11.5, fontWeight: 650, marginBottom: 4 }}
                >
                  Proposed release
                </label>
                <input
                  id="sim-release"
                  className="rm-input"
                  placeholder="e.g. 2026.12-Release-1"
                  value={draft.proposedRelease}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, proposedRelease: e.target.value }))
                  }
                />
              </div>
            </div>
            {availableReleases.length > 0 && (
              <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 4 }}>
                <span className="rm-muted" style={{ fontSize: 11 }}>
                  Known releases:
                </span>
                {availableReleases.map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    className="rm-btn rm-btn-sm"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={() => setDraft((prev) => ({ ...prev, proposedRelease: rel }))}
                  >
                    {rel}
                  </button>
                ))}
              </div>
            )}

            {/* Action Buttons */}
            <div className="rm-list-stack" style={{ gap: 7, marginTop: 4 }}>
              <button
                type="submit"
                className="rm-btn rm-btn-primary"
                disabled={isSimulating || isLoadingBaseline}
              >
                <Play size={14} />
                {isSimulating ? 'Calculating blast radius...' : 'Run simulation'}
              </button>
              <div className="rm-grid-2" style={{ gap: 7 }}>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  disabled={isSimulating}
                  onClick={handleResetScenario}
                >
                  <RotateCcw size={12} />
                  Reset scenario
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  disabled={!simResult || isSaving || isSimulating}
                  onClick={handleSaveCurrentScenario}
                >
                  <Save size={12} />
                  {isSaving ? 'Saving...' : 'Save scenario'}
                </button>
              </div>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => setRightTab('compare_saved')}
              >
                <GitCompare size={12} />
                Compare scenarios ({savedScenarios.length})
              </button>
              {onCreatePassportFromSimulation && simResult && (
                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  onClick={() => onCreatePassportFromSimulation(simResult)}
                >
                  <FileCheck2 size={12} />
                  Create Change Review Passport
                </button>
              )}
            </div>
          </form>
        </section>

        {/* CENTER PANEL — Interactive Simulated Dependency Graph */}
        <section aria-label="Simulated blast radius graph" className="rm-list-stack" style={{ gap: 10 }}>
          {/* Compact Blast Radius Strip */}
          {blastRadiusBreakdown && (
            <div
              className="rm-card-compact"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
                gap: 6,
                textAlign: 'center',
              }}
            >
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.directIssues}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Direct issues</div>
              </div>
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.indirectProjects}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Other projects</div>
              </div>
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.componentsOrServices}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Components</div>
              </div>
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.teams}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Teams</div>
              </div>
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.docs}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Docs</div>
              </div>
              <div>
                <div className="rm-serif" style={{ fontWeight: 600, fontSize: 23, lineHeight: 1.05 }}>{blastRadiusBreakdown.pullRequests}</div>
                <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>Pull reqs</div>
              </div>
            </div>
          )}

          {isSimulating ? (
            <div className="rm-card" style={{ minHeight: 560, padding: 24 }}>
              <div className="rm-skeleton" style={{ height: 22, width: 280, marginBottom: 14 }} />
              <div className="rm-skeleton" style={{ height: 470, width: '100%' }} />
            </div>
          ) : !simResult ? (
            <div
              className="rm-card"
              style={{
                minHeight: 560,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 28,
              }}
            >
              <div style={{ maxWidth: 440, textAlign: 'center' }}>
                <FlaskConical size={28} color="var(--rm-primary)" style={{ marginBottom: 10 }} />
                <h3 className="rm-editorial-heading" style={{ marginBottom: 8 }}>Run a What-if Simulation</h3>
                <p className="rm-muted" style={{ marginBottom: 16 }}>
                  Choose a Jira starting point and define the hypothetical change on the left, then click <strong>Run simulation</strong> to model its blast radius and risk delta without modifying Jira.
                </p>
                <button
                  type="button"
                  className="rm-btn rm-btn-primary"
                  onClick={() => void handleRunClick()}
                >
                  <Play size={14} />
                  Run simulation
                </button>
              </div>
            </div>
          ) : (
            <DependencyGraph
              analysis={simResult.simulatedAnalysis}
              selectedNodeId={activeInspectionNode?.id ?? null}
              onSelectNode={(node) => {
                setSelectedNode(node);
                setRightTab('evidence');
              }}
            />
          )}
        </section>

        {/* RIGHT PANEL — Potential Impact & Risk Comparison (Steps 3, 4 & 5) */}
        <section className="rm-card rm-panel-scroll" aria-label="Simulation comparison and actions">
          {!simResult ? (
            <div className="rm-list-stack" style={{ gap: 10 }}>
              <div className="rm-card-header" style={{ marginBottom: 0 }}>
                <h2 className="rm-card-title">Impact & Risk Comparison</h2>
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0 4px' }}>
                <RippleMark size={40} animated variant="light" />
              </div>
              <div className="rm-muted" style={{ fontSize: 12.5, textAlign: 'center' }}>
                Run a simulation to inspect baseline vs. proposed risk scores, factor deltas, newly exposed dependencies, and recommended pre-change actions.
              </div>
              {savedScenarios.length > 0 && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 650, marginBottom: 6 }}>
                    Saved scenarios ({savedScenarios.length})
                  </div>
                  <div className="rm-list-stack" style={{ gap: 6 }}>
                    {savedScenarios.map((sc) => (
                      <div key={sc.scenarioId} className="rm-card-compact">
                        <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                          <strong style={{ fontSize: 12 }}>{sc.name}</strong>
                          <RiskBadge level={sc.summary.simulatedRiskLevel} score={sc.summary.simulatedScore} />
                        </div>
                        <button
                          type="button"
                          className="rm-btn rm-btn-sm"
                          onClick={() => void handleLoadSavedIntoEditor(sc)}
                        >
                          Load & run
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rm-list-stack" style={{ gap: 12 }}>
              {/* Baseline vs Proposed Headline Card */}
              <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
                <div className="rm-flex-between" style={{ marginBottom: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>Baseline vs. Proposed Risk</strong>
                  <span
                    className={`rm-badge ${
                      simResult.comparison.riskDelta > 0
                        ? 'rm-badge-critical'
                        : simResult.comparison.riskDelta < 0
                          ? 'rm-badge-low'
                          : 'rm-badge-neutral'
                    }`}
                  >
                    Delta {formatSignedDelta(simResult.comparison.riskDelta)} pts
                  </span>
                </div>

                <div className="rm-grid-2" style={{ gap: 8, marginBottom: 8 }}>
                  <div className="rm-card-compact">
                    <div className="rm-muted" style={{ fontSize: 12 }}>Existing Baseline</div>
                    <div className="rm-flex-center" style={{ marginTop: 4 }}>
                      <strong className="rm-serif" style={{ fontSize: 28, fontWeight: 600, lineHeight: 0.95 }}>
                        {simResult.comparison.baselineScore}
                      </strong>
                      <RiskBadge level={simResult.comparison.baselineRiskLevel} />
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <ConfidenceBadge
                        level={simResult.comparison.baselineConfidenceLevel}
                        score={simResult.comparison.baselineConfidenceScore}
                      />
                    </div>
                  </div>
                  <div className="rm-card-compact" style={{ borderColor: 'var(--rm-hypothetical-border)' }}>
                    <div className="rm-muted" style={{ fontSize: 12 }}>Proposed Scenario</div>
                    <div className="rm-flex-center" style={{ marginTop: 4 }}>
                      <strong className="rm-serif" style={{ fontSize: 28, fontWeight: 600, lineHeight: 0.95 }}>
                        {simResult.comparison.simulatedScore}
                      </strong>
                      <RiskBadge level={simResult.comparison.simulatedRiskLevel} />
                    </div>
                    <div style={{ marginTop: 6 }}>
                      <ConfidenceBadge
                        level={simResult.comparison.simulatedConfidenceLevel}
                        score={simResult.comparison.simulatedConfidenceScore}
                      />
                    </div>
                  </div>
                </div>

                <RiskMeter risk={simResult.simulatedAnalysis.risk} compact />
              </div>

              {/* Right Panel Tabs */}
              <div className="rm-flex-center" style={{ gap: 5, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`rm-btn rm-btn-sm ${rightTab === 'comparison' ? 'rm-btn-primary' : ''}`}
                  onClick={() => setRightTab('comparison')}
                >
                  Comparison
                </button>
                <button
                  type="button"
                  className={`rm-btn rm-btn-sm ${rightTab === 'compare_saved' ? 'rm-btn-primary' : ''}`}
                  onClick={() => setRightTab('compare_saved')}
                >
                  Compare ({savedScenarios.length})
                </button>
                <button
                  type="button"
                  className={`rm-btn rm-btn-sm ${rightTab === 'evidence' ? 'rm-btn-primary' : ''}`}
                  onClick={() => setRightTab('evidence')}
                >
                  Evidence ({simResult.simulatedAnalysis.evidence.length})
                </button>
                <button
                  type="button"
                  className={`rm-btn rm-btn-sm ${rightTab === 'actions' ? 'rm-btn-primary' : ''}`}
                  onClick={() => setRightTab('actions')}
                >
                  Actions ({simResult.simulatedAnalysis.recommendations.length})
                </button>
              </div>

              {/* TAB 1: Risk Factor Deltas, Entities, Teams, Missing Info */}
              {rightTab === 'comparison' && (
                <div className="rm-list-stack" style={{ gap: 12 }}>
                  {/* Risk Factor Comparison */}
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                      Risk Factor Breakdown & Why Scores Changed
                    </div>
                    <div className="rm-list-stack" style={{ gap: 6 }}>
                      {simResult.comparison.factorDeltas.map((f) => (
                        <div key={f.factorId} className="rm-card-compact">
                          <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                            <strong style={{ fontSize: 12 }}>
                              {f.factorName} <span className="rm-muted">({f.weight}%)</span>
                            </strong>
                            <span
                              className={`rm-badge ${
                                f.weightedDelta > 0
                                  ? 'rm-badge-high'
                                  : f.weightedDelta < 0
                                    ? 'rm-badge-low'
                                    : 'rm-badge-neutral'
                              }`}
                            >
                              {f.baselineWeighted} <ArrowRight size={10} /> {f.simulatedWeighted} (
                              {formatSignedDelta(f.weightedDelta)})
                            </span>
                          </div>
                          <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 3 }}>
                            Raw score: {f.baselineRawScore} → {f.simulatedRawScore} (
                            {formatSignedDelta(f.rawDelta)})
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--rm-text-secondary)' }}>
                            {f.reason}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Newly Affected & Hypothetical Entities */}
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                      Newly Affected / Hypothetical Entities (
                      {simResult.comparison.newlyAffectedEntities.length})
                    </div>
                    {simResult.comparison.newlyAffectedEntities.length === 0 ? (
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        No new issues or hypothetical target nodes were introduced beyond existing baseline dependencies.
                      </div>
                    ) : (
                      <div className="rm-list-stack" style={{ gap: 6 }}>
                        {simResult.comparison.newlyAffectedEntities.map((ent: WhatIfEntityImpact) => (
                          <div key={ent.nodeId} className="rm-card-compact">
                            <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                              <strong className="rm-mono" style={{ fontSize: 12 }}>{ent.key}</strong>
                              {classificationBadge(ent.classification)}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                              {ent.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Dependencies Requiring Review */}
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                      Dependencies Requiring Review (
                      {simResult.comparison.dependenciesRequiringReview.length})
                    </div>
                    {simResult.comparison.dependenciesRequiringReview.length === 0 ? (
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        No elevated dependencies flagged in the current scope.
                      </div>
                    ) : (
                      <div className="rm-list-stack" style={{ gap: 6 }}>
                        {simResult.comparison.dependenciesRequiringReview.slice(0, 6).map((ent) => (
                          <div
                            key={ent.nodeId}
                            className="rm-issue-row"
                            onClick={() => {
                              const found = simResult.simulatedAnalysis.nodes.find(
                                (n) => n.id === ent.nodeId
                              );
                              if (found) {
                                setSelectedNode(found);
                                setDrawerNode(found);
                              }
                            }}
                          >
                            <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                              <strong className="rm-mono" style={{ fontSize: 12 }}>{ent.key}</strong>
                              <div className="rm-flex-center" style={{ gap: 4 }}>
                                {classificationBadge(ent.classification)}
                                <RiskBadge level={ent.riskLevel} score={ent.simulatedRiskScore} />
                              </div>
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--rm-text-secondary)' }}>
                              {ent.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Potentially Affected Teams */}
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                      Potentially Affected Teams ({simResult.simulatedAnalysis.teams.length})
                    </div>
                    {simResult.simulatedAnalysis.teams.length === 0 ? (
                      <div className="rm-muted" style={{ fontSize: 12 }}>
                        No team links returned by Teamwork Graph in current scope.
                      </div>
                    ) : (
                      <div className="rm-list-stack" style={{ gap: 6 }}>
                        {simResult.simulatedAnalysis.teams.map((t) => (
                          <div key={t.id} className="rm-card-compact">
                            <div className="rm-flex-between" style={{ marginBottom: 3 }}>
                              <strong style={{ fontSize: 12 }}>{t.name}</strong>
                              <div className="rm-flex-center" style={{ gap: 4 }}>
                                {classificationBadge(t.verified ? 'verified' : 'inferred')}
                                <RiskBadge level={t.highestRisk} />
                              </div>
                            </div>
                            <div className="rm-muted" style={{ fontSize: 11.5 }}>
                              Lead: {t.leadName || 'Unknown'} · {t.reason}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Missing Information & Hypothetical Assumptions */}
                  <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Hypothetical Assumptions
                    </div>
                    <ul style={{ margin: '0 0 8px', paddingLeft: 18, fontSize: 11.5 }}>
                      {simResult.comparison.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                    <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Missing Information & Confidence Gaps
                    </div>
                    {simResult.comparison.missingInformation.length === 0 ? (
                      <div className="rm-muted" style={{ fontSize: 11.5 }}>
                        All configured evidence sources responded for this simulation.
                      </div>
                    ) : (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11.5, color: 'var(--rm-text-secondary)' }}>
                        {simResult.comparison.missingInformation.map((m, idx) => (
                          <li key={idx}>{m}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 2: Side-by-Side Scenario Comparison */}
              {rightTab === 'compare_saved' && (
                <div className="rm-list-stack" style={{ gap: 10 }}>
                  <div className="rm-alert rm-alert-info" style={{ fontSize: 12 }}>
                    <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      Compare the active simulation against saved scenarios, or load any saved scenario back into the workspace.
                    </span>
                  </div>

                  <div className="rm-grid-2" style={{ gap: 8 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 650, marginBottom: 3 }}>
                        Scenario A
                      </label>
                      <select
                        className="rm-select"
                        value={compareLeftId}
                        onChange={(e) => setCompareLeftId(e.target.value)}
                      >
                        <option value="CURRENT">Current Active Simulation</option>
                        {savedScenarios.map((s) => (
                          <option key={s.scenarioId} value={s.scenarioId}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 650, marginBottom: 3 }}>
                        Scenario B
                      </label>
                      <select
                        className="rm-select"
                        value={compareRightId}
                        onChange={(e) => setCompareRightId(e.target.value)}
                      >
                        {savedScenarios.length === 0 && <option value="">No saved scenarios</option>}
                        <option value="CURRENT">Current Active Simulation</option>
                        {savedScenarios.map((s) => (
                          <option key={s.scenarioId} value={s.scenarioId}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {leftCompare && rightCompare && (
                    <table className="rm-table">
                      <thead>
                        <tr>
                          <th>Metric</th>
                          <th>A</th>
                          <th>B</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>Baseline score</td>
                          <td>{leftCompare.summary.baselineScore}/100</td>
                          <td>{rightCompare.summary.baselineScore}/100</td>
                        </tr>
                        <tr>
                          <td>Simulated score</td>
                          <td>
                            <strong>{leftCompare.summary.simulatedScore}</strong> ({leftCompare.summary.simulatedRiskLevel})
                          </td>
                          <td>
                            <strong>{rightCompare.summary.simulatedScore}</strong> ({rightCompare.summary.simulatedRiskLevel})
                          </td>
                        </tr>
                        <tr>
                          <td>Risk delta</td>
                          <td>{formatSignedDelta(leftCompare.summary.riskDelta)} pts</td>
                          <td>{formatSignedDelta(rightCompare.summary.riskDelta)} pts</td>
                        </tr>
                        <tr>
                          <td>Confidence</td>
                          <td>{leftCompare.summary.confidenceLevel}</td>
                          <td>{rightCompare.summary.confidenceLevel}</td>
                        </tr>
                        <tr>
                          <td>Affected teams</td>
                          <td>{leftCompare.summary.affectedTeamsCount}</td>
                          <td>{rightCompare.summary.affectedTeamsCount}</td>
                        </tr>
                        <tr>
                          <td>Newly affected</td>
                          <td>{leftCompare.summary.newlyAffectedCount}</td>
                          <td>{rightCompare.summary.newlyAffectedCount}</td>
                        </tr>
                      </tbody>
                    </table>
                  )}

                  <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>
                    Saved Scenarios ({savedScenarios.length})
                  </div>
                  {savedScenarios.length === 0 ? (
                    <div className="rm-muted" style={{ fontSize: 12 }}>
                      No saved scenarios yet. Click <strong>Save scenario</strong> on the left to bookmark one for comparison.
                    </div>
                  ) : (
                    <div className="rm-list-stack" style={{ gap: 7 }}>
                      {savedScenarios.map((sc) => (
                        <div key={sc.scenarioId} className="rm-card-compact">
                          <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                            <strong style={{ fontSize: 12 }}>{sc.name}</strong>
                            <RiskBadge
                              level={sc.summary.simulatedRiskLevel}
                              score={sc.summary.simulatedScore}
                            />
                          </div>
                          <div className="rm-muted" style={{ fontSize: 11.5, marginBottom: 7 }}>
                            Anchor: <span className="rm-mono">{sc.summary.issueKey}</span> · Delta{' '}
                            {formatSignedDelta(sc.summary.riskDelta)} pts · {sc.summary.affectedTeamsCount} teams
                          </div>
                          <div className="rm-flex-between">
                            <button
                              type="button"
                              className="rm-btn rm-btn-sm"
                              onClick={() => void handleLoadSavedIntoEditor(sc)}
                            >
                              Load into simulator
                            </button>
                            <button
                              type="button"
                              className="rm-btn rm-btn-ghost rm-btn-sm"
                              aria-label={`Delete scenario ${sc.name}`}
                              onClick={() => void onDeleteScenario(sc.scenarioId)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Inspect Evidence (Verified vs Inferred vs Hypothetical) */}
              {rightTab === 'evidence' && (
                <div className="rm-list-stack" style={{ gap: 10 }}>
                  {activeInspectionNode && (
                    <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
                      <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                        <span className="rm-muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>
                          Selected node · {activeInspectionNode.entityType.replace('_', ' ')}
                        </span>
                        <button
                          type="button"
                          className="rm-btn rm-btn-ghost rm-btn-sm"
                          onClick={() => setDrawerNode(activeInspectionNode)}
                        >
                          Expand drawer
                        </button>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 5 }}>
                        {activeInspectionNode.label}
                      </div>
                      <div className="rm-flex-center" style={{ flexWrap: 'wrap', marginBottom: 6 }}>
                        <RiskBadge
                          level={activeInspectionNode.riskLevel}
                          score={activeInspectionNode.riskScore}
                        />
                        {activeInspectionNode.simulationStatus === 'hypothetical' ? (
                          <span className="rm-badge rm-badge-hypothetical">Hypothetical assumption</span>
                        ) : (
                          <TierBadge
                            tier={activeInspectionNode.tier}
                            verified={activeInspectionNode.verified}
                          />
                        )}
                        <SourceBadge source={activeInspectionNode.sourceSystem} />
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)' }}>
                        {activeInspectionNode.impactExplanation}
                      </div>
                      {matchedEvidenceForActive.length > 0 && (
                        <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 6 }}>
                          Linked evidence items: {matchedEvidenceForActive.length}
                        </div>
                      )}
                    </div>
                  )}

                  {[
                    {
                      title: 'Hypothetical Simulation Assumptions',
                      items: groupedEvidence.hypothetical,
                      cls: 'hypothetical' as const,
                    },
                    {
                      title: 'Verified Organizational Evidence',
                      items: groupedEvidence.verified,
                      cls: 'verified' as const,
                    },
                    {
                      title: 'Inferred Signals (Unverified)',
                      items: groupedEvidence.inferred,
                      cls: 'inferred' as const,
                    },
                  ].map((group) => (
                    <div key={group.title}>
                      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                        {group.title} ({group.items.length})
                      </div>
                      {group.items.length === 0 ? (
                        <div className="rm-muted" style={{ fontSize: 11.5 }}>
                          None in this group.
                        </div>
                      ) : (
                        <div className="rm-list-stack" style={{ gap: 6 }}>
                          {group.items.map((ev) => {
                            const isOpen = expandedEvidenceId === ev.id;
                            return (
                              <div key={ev.id} className="rm-card-compact">
                                <button
                                  type="button"
                                  className="rm-flex-between"
                                  style={{
                                    width: '100%',
                                    background: 'none',
                                    border: 'none',
                                    padding: 0,
                                    cursor: 'pointer',
                                    textAlign: 'left',
                                  }}
                                  onClick={() => setExpandedEvidenceId(isOpen ? null : ev.id)}
                                >
                                  <div className="rm-flex-center">
                                    {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                    <strong style={{ fontSize: 12 }}>{ev.title}</strong>
                                  </div>
                                  {classificationBadge(group.cls)}
                                </button>
                                {isOpen && (
                                  <div
                                    style={{
                                      marginTop: 7,
                                      paddingTop: 7,
                                      borderTop: '1px solid var(--rm-border)',
                                      fontSize: 12,
                                    }}
                                  >
                                    <div>
                                      <strong>Source:</strong> {ev.sourceType} ({ev.sourceSystem})
                                    </div>
                                    <div style={{ marginTop: 4, color: 'var(--rm-text-secondary)' }}>
                                      {ev.summary}
                                    </div>
                                    {ev.url && (
                                      <button
                                        type="button"
                                        className="rm-btn rm-btn-sm"
                                        style={{ marginTop: 6 }}
                                        onClick={() => openAtlassianUrl(ev.url)}
                                      >
                                        <ExternalLink size={12} /> Open in Atlassian
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* TAB 4: Proposed Actions & Confirmation-Gated Jira Task Conversion */}
              {rightTab === 'actions' && (
                <div className="rm-list-stack" style={{ gap: 9 }}>
                  <div className="rm-alert rm-alert-warn" style={{ fontSize: 12 }}>
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      Simulation does not write to Jira. Converting a recommendation opens an explicit confirmation dialog before any Jira issue is created.
                    </span>
                  </div>

                  {simResult.simulatedAnalysis.recommendations.length === 0 ? (
                    <div className="rm-muted" style={{ fontSize: 12 }}>
                      No remediation actions flagged under this simulated configuration.
                    </div>
                  ) : (
                    simResult.simulatedAnalysis.recommendations.map((rec) => (
                      <div key={rec.id} className="rm-card-compact">
                        <div className="rm-flex-between" style={{ marginBottom: 4 }}>
                          <span className="rm-badge rm-badge-primary">{rec.priority}</span>
                          <span className="rm-muted" style={{ fontSize: 11 }}>
                            {rec.targetOwnerOrTeam || 'Team'}
                          </span>
                        </div>
                        <div style={{ fontWeight: 650, fontSize: 12.5, marginBottom: 4 }}>
                          {rec.title}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--rm-text-secondary)', marginBottom: 7 }}>
                          {rec.explanation}
                        </div>
                        {rec.executedIssueKey ? (
                          <div className="rm-alert rm-alert-success" style={{ padding: '6px 9px', fontSize: 12 }}>
                            <CheckCircle2 size={13} />
                            <span>
                              Created Jira task <strong>{rec.executedIssueKey}</strong>
                            </span>
                          </div>
                        ) : rec.canCreateJiraTask ? (
                          <button
                            type="button"
                            className="rm-btn rm-btn-primary rm-btn-sm"
                            onClick={() => onRequestCreateTask(rec)}
                          >
                            <PlusCircle size={13} />
                            Convert to Jira Task
                          </button>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <NodeDetailsDrawer
        node={drawerNode}
        evidenceList={simResult?.simulatedAnalysis.evidence ?? []}
        confidenceLevel={simResult?.simulatedAnalysis.risk.confidenceLevel ?? 'Medium'}
        confidenceScore={simResult?.simulatedAnalysis.risk.confidenceScore ?? 50}
        mode={mode}
        onClose={() => setDrawerNode(null)}
        onAnalyzeIssue={(key) => {
          setDrawerNode(null);
          setManualIssueInput(key);
          setDraft((prev) => ({ ...prev, startingPointType: 'issue', issueKey: key }));
          void onSelectBaselineIssue(key);
        }}
      />
    </div>
  );
};
