import React from 'react';
import { ArrowLeftRight, Info, Play, RotateCcw } from 'lucide-react';
import {
  LOCAL_PREVIEW_BANNER_TEXT,
  type AppRuntimeState,
} from '../services/environmentState';

interface DemoBannerProps {
  inForgeRuntime: boolean;
  runtimeState?: AppRuntimeState;
  walkthroughActive: boolean;
  onStartWalkthrough: () => void;
  onResetDemo: () => void;
  onSwitchToLive: () => void;
}

export const DemoBanner: React.FC<DemoBannerProps> = ({
  inForgeRuntime,
  runtimeState,
  walkthroughActive,
  onStartWalkthrough,
  onResetDemo,
  onSwitchToLive,
}) => {
  const isLocalPreview =
    runtimeState === 'local_preview' || (!inForgeRuntime && runtimeState !== 'forge_error');

  if (isLocalPreview) {
    return (
      <div className="rm-preview-bar" role="status">
        <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 10 }}>
          <span className="rm-preview-pill">
            <Info size={11} aria-hidden="true" />
            <span>LOCAL PREVIEW</span>
          </span>
          <span style={{ color: 'var(--rm-text-secondary)' }}>
            {LOCAL_PREVIEW_BANNER_TEXT.replace(/^LOCAL PREVIEW — /, '')}
          </span>
        </div>
        <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
          {!walkthroughActive && (
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={onStartWalkthrough}
            >
              <Play size={12} />
              <span>Guided walkthrough</span>
            </button>
          )}
          <button
            type="button"
            className="rm-btn rm-btn-sm rm-btn-dark"
            onClick={onResetDemo}
          >
            <RotateCcw size={12} />
            <span>Reset sample</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rm-demo-bar" role="status">
      <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 10 }}>
        <span className="rm-demo-pill">DEMO MODE · SAMPLE DATA</span>
        <span style={{ color: 'var(--rm-text-secondary)' }}>
          Isolated sample organization (PAYMENTS, AUTH, CHECKOUT, PLATFORM). No live Jira data is modified.
        </span>
      </div>
      <div className="rm-flex-center" style={{ flexWrap: 'wrap', gap: 6 }}>
        {!walkthroughActive && (
          <button
            type="button"
            className="rm-btn rm-btn-sm rm-btn-persimmon"
            onClick={onStartWalkthrough}
          >
            <Play size={12} />
            <span>Guided walkthrough</span>
          </button>
        )}
        <button
          type="button"
          className="rm-btn rm-btn-sm rm-btn-dark"
          onClick={onResetDemo}
        >
          <RotateCcw size={12} />
          <span>Reset demo</span>
        </button>
        {inForgeRuntime && (
          <button type="button" className="rm-btn rm-btn-sm rm-btn-dark" onClick={onSwitchToLive}>
            <ArrowLeftRight size={12} />
            <span>Switch to Live</span>
          </button>
        )}
      </div>
    </div>
  );
};
