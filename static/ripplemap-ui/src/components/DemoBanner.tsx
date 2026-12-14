import React from 'react';
import { ArrowLeftRight, Play, RotateCcw } from 'lucide-react';

interface DemoBannerProps {
  inForgeRuntime: boolean;
  walkthroughActive: boolean;
  onStartWalkthrough: () => void;
  onResetDemo: () => void;
  onSwitchToLive: () => void;
}

export const DemoBanner: React.FC<DemoBannerProps> = ({
  inForgeRuntime,
  walkthroughActive,
  onStartWalkthrough,
  onResetDemo,
  onSwitchToLive,
}) => {
  return (
    <div className="rm-demo-bar" role="status">
      <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
        <span className="rm-demo-pill">DEMO WORKSPACE — SAMPLE DATA</span>
        <span>
          Deterministic sample organization (PAYMENTS, AUTH, CHECKOUT, PLATFORM). Strictly isolated from live Jira data.
        </span>
      </div>
      <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
        {!walkthroughActive && (
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            style={{ background: '#1868DB', borderColor: '#1868DB', color: '#FFFFFF' }}
            onClick={onStartWalkthrough}
          >
            <Play size={12} />
            Start walkthrough
          </button>
        )}
        <button
          type="button"
          className="rm-btn rm-btn-sm"
          style={{ background: 'rgba(255,255,255,0.1)', borderColor: 'rgba(255,255,255,0.2)', color: '#FFFFFF' }}
          onClick={onResetDemo}
        >
          <RotateCcw size={12} />
          Reset demo
        </button>
        {inForgeRuntime && (
          <button type="button" className="rm-btn rm-btn-sm" onClick={onSwitchToLive}>
            <ArrowLeftRight size={12} />
            Switch to Live Mode
          </button>
        )}
      </div>
    </div>
  );
};
