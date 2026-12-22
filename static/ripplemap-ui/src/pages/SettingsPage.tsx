import React, { useEffect, useState } from 'react';
import { ArrowRight, Save, Trash2 } from 'lucide-react';
import type { DashboardPage, SettingsConfig } from '../types';
import {
  LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP,
  type AppRuntimeState,
} from '../services/environmentState';

interface SettingsPageProps {
  mode: 'live' | 'demo';
  inForgeRuntime: boolean;
  runtimeState?: AppRuntimeState;
  settings: SettingsConfig;
  onToggleMode: () => void;
  onSaveSettings: (next: SettingsConfig) => Promise<void>;
  onClearCache: () => Promise<void>;
  onNavigate: (page: DashboardPage) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  mode,
  inForgeRuntime,
  runtimeState,
  settings,
  onToggleMode,
  onSaveSettings,
  onClearCache,
  onNavigate,
}) => {
  const canSwitchToLive = inForgeRuntime && runtimeState !== 'forge_error';
  const liveToggleDisabled = mode === 'demo' && !canSwitchToLive;
  const [draft, setDraft] = useState<SettingsConfig>(settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const weightTotal =
    draft.weights.directDependencyImpact +
    draft.weights.crossTeamImpact +
    draft.weights.priorityAndSeverity +
    draft.weights.releaseAndDeadlineProximity +
    draft.weights.documentationAndReviewGaps +
    draft.weights.dependencyStaleness;

  const updateWeight = (key: keyof SettingsConfig['weights'], val: number) => {
    setDraft((prev) => ({
      ...prev,
      weights: {
        ...prev.weights,
        [key]: Math.max(0, Math.min(100, Number.isNaN(val) ? 0 : val)),
      },
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(null);
    try {
      await onSaveSettings(draft);
      setSavedNotice('Scoring weights and thresholds saved (weights normalized to 100%).');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rm-list-stack" style={{ gap: 16 }}>
      <section className="rm-card">
        <div className="rm-card-header">
          <h2 className="rm-editorial-heading">Workspace Operating Mode</h2>
          <span className={`rm-badge ${mode === 'demo' ? 'rm-badge-cobalt' : 'rm-badge-low'}`}>
            {runtimeState === 'local_preview'
              ? 'LOCAL PREVIEW — SAMPLE DATA'
              : mode === 'demo'
                ? 'DEMO WORKSPACE — SAMPLE DATA'
                : 'LIVE ATLASSIAN WORKSPACE'}
          </span>
        </div>
        <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div style={{ maxWidth: 680 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>
              Atlassian Forge Bridge:{' '}
              <strong>
                {runtimeState === 'forge_error'
                  ? 'Host detected — connection error'
                  : inForgeRuntime
                    ? 'Active (inside Jira Cloud)'
                    : 'Not detected (local preview)'}
              </strong>
            </div>
            <div className="rm-muted" style={{ fontSize: 12.5 }}>
              {liveToggleDisabled
                ? 'Local Preview uses isolated sample engineering data (PAY-104). Open RippleMap inside an installed Jira Forge app to switch to Live Mode.'
                : 'Demo Mode uses a deterministic sample organization (PAY-104) and is strictly isolated from Live Mode storage and Jira APIs.'}
            </div>
          </div>
          <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="rm-btn" onClick={() => onNavigate('integrations')}>
              View Integrations <ArrowRight size={13} />
            </button>
            <span title={liveToggleDisabled ? LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP : undefined}>
              <button
                type="button"
                className="rm-btn"
                disabled={liveToggleDisabled}
                title={liveToggleDisabled ? LOCAL_PREVIEW_LIVE_DISABLED_TOOLTIP : undefined}
                onClick={() => {
                  if (!liveToggleDisabled) onToggleMode();
                }}
              >
                {mode === 'demo'
                  ? liveToggleDisabled
                    ? 'Live Mode (Jira only)'
                    : 'Switch to Live Mode'
                  : 'Open Demo Workspace'}
              </button>
            </span>
            <button type="button" className="rm-btn" onClick={onClearCache}>
              <Trash2 size={14} /> Clear Review Cache
            </button>
          </div>
        </div>
      </section>

      <section className="rm-card">
        <div className="rm-card-header">
          <h2 className="rm-editorial-heading">Risk Scoring Configuration</h2>
          <span className="rm-badge rm-badge-neutral">Weight Total: {weightTotal}%</span>
        </div>

        {savedNotice && (
          <div className="rm-alert rm-alert-success" style={{ marginBottom: 12 }}>
            {savedNotice}
          </div>
        )}

        <form onSubmit={handleSave} className="rm-list-stack" style={{ gap: 14 }}>
          <div className="rm-grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Direct dependency impact (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.directDependencyImpact}
                onChange={(e) => updateWeight('directDependencyImpact', Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Cross-team impact (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.crossTeamImpact}
                onChange={(e) => updateWeight('crossTeamImpact', Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Priority & severity (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.priorityAndSeverity}
                onChange={(e) => updateWeight('priorityAndSeverity', Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Release & deadline proximity (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.releaseAndDeadlineProximity}
                onChange={(e) => updateWeight('releaseAndDeadlineProximity', Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Documentation & review gaps (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.documentationAndReviewGaps}
                onChange={(e) => updateWeight('documentationAndReviewGaps', Number(e.target.value))}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Dependency staleness (%)
              </label>
              <input
                type="number"
                className="rm-input"
                value={draft.weights.dependencyStaleness}
                onChange={(e) => updateWeight('dependencyStaleness', Number(e.target.value))}
              />
            </div>
          </div>

          <div className="rm-grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Stale dependency threshold (days)
              </label>
              <input
                type="number"
                className="rm-input"
                min={1}
                max={180}
                value={draft.staleDependencyDays}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, staleDependencyDays: Number(e.target.value) }))
                }
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Max graph traversal depth (hops)
              </label>
              <select
                className="rm-select"
                value={draft.maxGraphDepth}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, maxGraphDepth: Number(e.target.value) }))
                }
              >
                <option value={1}>1 hop (Direct only)</option>
                <option value={2}>2 hops (Direct + Indirect)</option>
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 22 }}>
              <input
                id="rm-inferred-toggle"
                type="checkbox"
                checked={draft.includeInferredSignals}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, includeInferredSignals: e.target.checked }))
                }
              />
              <label htmlFor="rm-inferred-toggle" style={{ fontSize: 12.5, fontWeight: 500 }}>
                Include inferred component/release signals
              </label>
            </div>
          </div>

          <div>
            <button type="submit" className="rm-btn rm-btn-primary" disabled={saving}>
              <Save size={14} />
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
