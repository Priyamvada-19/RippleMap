import React from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface WalkthroughStep {
  step: number;
  title: string;
  description: string;
  actionLabel?: string;
}

export const DEMO_WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    step: 1,
    title: 'Select PAY-104 (Payment authentication change)',
    description:
      'Start from Overview with PAY-104 selected in PAYMENTS: replacing static bearer tokens with short-lived OAuth2 rotation.',
  },
  {
    step: 2,
    title: 'Run change-impact analysis',
    description:
      'RippleMap traverses Jira issue links, components, Confluence specs, and Teamwork Graph relationships across PAYMENTS, AUTH, CHECKOUT, and PLATFORM.',
  },
  {
    step: 3,
    title: 'Explore the connected dependency graph',
    description:
      'Inspect solid verified links (AUTH-42, CHK-218, PLAT-89) vs dashed inferred coupling (PAY-119) on the Impact Explorer canvas.',
  },
  {
    step: 4,
    title: 'Inspect an affected team or document & source evidence',
    description:
      'Click "Payment Auth Gateway API v3 Spec" or Security Engineering to verify why it is affected and review exact source evidence.',
  },
  {
    step: 5,
    title: 'Review explainable risk factors',
    description:
      'Examine the deterministic 6-factor scoring breakdown (82/100 Critical) alongside separate Evidence Confidence (89% High).',
  },
  {
    step: 6,
    title: 'Review suggested next steps',
    description:
      'Inspect concrete remediation recommendations: Security Review in AUTH, escalate stale CHK-218, add QA regression coverage, and update Confluence docs.',
  },
  {
    step: 7,
    title: 'Preview explicit-confirmation Jira task creation',
    description:
      'Open the confirmation dialog for a suggested task to verify project key, summary, rationale, and Relates link before any write.',
  },
  {
    step: 8,
    title: 'Live-mode execution boundary',
    description:
      'Demo Mode logs a clearly labeled simulation only. In an installed Live Atlassian workspace, confirming creates the real Jira task via api.asUser().',
  },
];

interface GuidedWalkthroughProps {
  currentStepIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onExit: () => void;
}

export const GuidedWalkthrough: React.FC<GuidedWalkthroughProps> = ({
  currentStepIndex,
  onPrev,
  onNext,
  onExit,
}) => {
  const step = DEMO_WALKTHROUGH_STEPS[currentStepIndex] ?? DEMO_WALKTHROUGH_STEPS[0];
  const total = DEMO_WALKTHROUGH_STEPS.length;
  const pct = Math.round(((currentStepIndex + 1) / total) * 100);

  return (
    <section className="rm-walkthrough" aria-label="Guided demo walkthrough">
      <div className="rm-flex-between" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
        <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
          <span className="rm-section-kicker" style={{ color: '#89C4AE' }}>
            Step {step.step} of {total}
          </span>
          <span className="rm-muted">·</span>
          <strong className="rm-serif" style={{ fontSize: 19, fontWeight: 600, lineHeight: 1.2, color: '#F2F1E9' }}>
            {step.title}
          </strong>
        </div>
        <div className="rm-flex-center">
          <button
            type="button"
            className="rm-btn rm-btn-sm"
            onClick={onPrev}
            disabled={currentStepIndex === 0}
          >
            <ChevronLeft size={13} />
            <span>Previous</span>
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-primary rm-btn-sm"
            onClick={currentStepIndex >= total - 1 ? onExit : onNext}
          >
            <span>{currentStepIndex >= total - 1 ? 'Finish' : 'Next step'}</span>
            {currentStepIndex < total - 1 && <ChevronRight size={13} />}
          </button>
          <button
            type="button"
            className="rm-btn rm-btn-ghost rm-btn-sm"
            style={{ color: '#B8C9BE', background: 'transparent', borderColor: 'transparent' }}
            onClick={onExit}
            aria-label="Exit walkthrough"
          >
            <X size={14} />
            <span>Exit</span>
          </button>
        </div>
      </div>

      <div style={{ fontSize: 14, lineHeight: 1.54, color: '#D4DFD8', maxWidth: '68ch', marginBottom: 11 }}>
        {step.description}
      </div>

      <div className="rm-meter-track" style={{ height: 3, background: 'rgba(184, 201, 190, 0.2)', borderColor: 'transparent' }}>
        <div className="rm-meter-fill" style={{ width: `${pct}%`, background: '#72A894' }} />
      </div>
    </section>
  );
};
