import React, { useState } from 'react';

interface NetworkNode {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  r: number;
  tone: 'emerald' | 'teal' | 'amber' | 'coral' | 'blue';
  path: string;
  edgeKind: 'observed' | 'inferred';
  detail: string;
}

const CENTER_X = 320;
const CENTER_Y = 230;

const NETWORK_NODES: NetworkNode[] = [
  {
    id: 'auth',
    label: 'AUTH',
    sub: 'AUTH-42',
    x: 128,
    y: 112,
    r: 22,
    tone: 'amber',
    path: `M ${CENTER_X} ${CENTER_Y} Q 218 190 128 112`,
    edgeKind: 'observed',
    detail: 'Signing key rotation linked directly to token lifecycle',
  },
  {
    id: 'checkout',
    label: 'CHECKOUT',
    sub: 'CHK-218',
    x: 512,
    y: 118,
    r: 24,
    tone: 'coral',
    path: `M ${CENTER_X} ${CENTER_Y} Q 422 192 512 118`,
    edgeKind: 'observed',
    detail: 'Checkout session handoff requires updated auth flow',
  },
  {
    id: 'api',
    label: 'API',
    sub: 'Gateway',
    x: 108,
    y: 318,
    r: 20,
    tone: 'teal',
    path: `M ${CENTER_X} ${CENTER_Y} Q 216 286 108 318`,
    edgeKind: 'observed',
    detail: 'Introspection middleware validates rotated OAuth2 tokens',
  },
  {
    id: 'platform',
    label: 'PLATFORM',
    sub: 'Runbook',
    x: 526,
    y: 320,
    r: 21,
    tone: 'blue',
    path: `M ${CENTER_X} ${CENTER_Y} Q 426 284 526 320`,
    edgeKind: 'inferred',
    detail: 'Inferred runbook & telemetry update across platform team',
  },
  {
    id: 'release',
    label: 'RELEASE',
    sub: 'v2.4 Gate',
    x: 320,
    y: 392,
    r: 23,
    tone: 'amber',
    path: `M ${CENTER_X} ${CENTER_Y} Q 348 318 320 392`,
    edgeKind: 'observed',
    detail: 'Release readiness review awaits sign-off on auth changes',
  },
];

const SECONDARY_LINKS: Array<{ id: string; d: string; inferred?: boolean }> = [
  { id: 'auth-api', d: 'M 128 112 Q 86 214 108 318', inferred: true },
  { id: 'checkout-platform', d: 'M 512 118 Q 554 220 526 320', inferred: true },
  { id: 'api-release', d: 'M 108 318 Q 204 388 320 392', inferred: true },
  { id: 'platform-release', d: 'M 526 320 Q 434 386 320 392', inferred: true },
  { id: 'auth-checkout', d: 'M 128 112 Q 320 44 512 118', inferred: true },
];

const TONE_FILL: Record<NetworkNode['tone'], string> = {
  emerald: '#72A894',
  teal: '#76A8A0',
  amber: '#D6A968',
  coral: '#C77968',
  blue: '#729BBA',
};

export const HeroRippleNetwork: React.FC = () => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hoveredNode = NETWORK_NODES.find((n) => n.id === hoveredId) ?? null;

  return (
    <div className="rm-land-hero-visual" aria-label="Illustrative dependency ripple diagram centered on PAY-104">
      <div className="rm-land-network-stage">
        <svg
          className="rm-land-network-svg"
          viewBox="0 0 640 460"
          role="img"
          aria-labelledby="rm-hero-net-title"
        >
          <title id="rm-hero-net-title">
            Illustrative ripple network centered on PAY-104 connecting AUTH, CHECKOUT, API, PLATFORM, and RELEASE
          </title>
          <defs>
            <radialGradient id="rm-center-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#72A894" stopOpacity="0.34" />
              <stop offset="55%" stopColor="#72A894" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#72A894" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="rm-core-fill" cx="35%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#3B564D" />
              <stop offset="100%" stopColor="#1A2825" />
            </radialGradient>
            <filter id="rm-soft-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle ambient radial halo behind PAY-104 */}
          <circle cx={CENTER_X} cy={CENTER_Y} r="175" fill="url(#rm-center-glow)" />

          {/* Static calibration rings */}
          <circle cx={CENTER_X} cy={CENTER_Y} r="76" className="rm-land-ring-static" />
          <circle cx={CENTER_X} cy={CENTER_Y} r="136" className="rm-land-ring-static rm-land-ring-dashed" />
          <circle cx={CENTER_X} cy={CENTER_Y} r="198" className="rm-land-ring-static rm-land-ring-faint" />

          {/* Expanding animated ripple waves (CSS transform/opacity only) */}
          <circle cx={CENTER_X} cy={CENTER_Y} r="56" className="rm-land-ripple rm-land-ripple-1" />
          <circle cx={CENTER_X} cy={CENTER_Y} r="56" className="rm-land-ripple rm-land-ripple-2" />
          <circle cx={CENTER_X} cy={CENTER_Y} r="56" className="rm-land-ripple rm-land-ripple-3" />

          {/* Secondary outer connections */}
          {SECONDARY_LINKS.map((link) => (
            <path
              key={link.id}
              d={link.d}
              fill="none"
              className="rm-land-edge-secondary"
            />
          ))}

          {/* Primary radial dependency paths + traveling signal particles */}
          {NETWORK_NODES.map((node, idx) => {
            const isActive = hoveredId === node.id;
            const strokeColor = node.edgeKind === 'inferred' ? '#729BBA' : '#72A894';
            return (
              <g key={node.id}>
                <path
                  id={`rm-path-${node.id}`}
                  d={node.path}
                  fill="none"
                  stroke={isActive ? TONE_FILL[node.tone] : strokeColor}
                  strokeOpacity={isActive ? 0.9 : node.edgeKind === 'inferred' ? 0.44 : 0.62}
                  strokeWidth={isActive ? 2.2 : 1.45}
                  strokeDasharray={node.edgeKind === 'inferred' ? '5 5' : undefined}
                  className="rm-land-edge-primary"
                />
                <circle
                  r={isActive ? 3.5 : 2.6}
                  fill={TONE_FILL[node.tone]}
                  className="rm-land-particle"
                  filter="url(#rm-soft-glow)"
                >
                  <animateMotion
                    dur={`${3.6 + idx * 0.45}s`}
                    repeatCount="indefinite"
                    begin={`${idx * 0.6}s`}
                    path={node.path}
                  />
                </circle>
              </g>
            );
          })}

          {/* Connected peripheral nodes */}
          {NETWORK_NODES.map((node) => {
            const isActive = hoveredId === node.id;
            const color = TONE_FILL[node.tone];
            return (
              <g
                key={node.id}
                className="rm-land-node"
                transform={`translate(${node.x}, ${node.y})`}
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId(null)}
                onFocus={() => setHoveredId(node.id)}
                onBlur={() => setHoveredId(null)}
                tabIndex={0}
                role="button"
                aria-label={`${node.label} (${node.sub}): ${node.detail}`}
              >
                <circle
                  r={node.r + 7}
                  fill={color}
                  fillOpacity={isActive ? 0.22 : 0.08}
                  className="rm-land-node-halo"
                />
                <circle
                  r={node.r}
                  fill="#23352F"
                  stroke={color}
                  strokeOpacity={isActive ? 1 : 0.72}
                  strokeWidth={isActive ? 2 : 1.3}
                />
                <circle r="3.6" fill={color} />
                <text
                  y={node.r + 16}
                  textAnchor="middle"
                  className="rm-land-node-label"
                >
                  {node.label}
                </text>
                <text
                  y={node.r + 30}
                  textAnchor="middle"
                  className="rm-land-node-sub"
                >
                  {node.sub}
                </text>
              </g>
            );
          })}

          {/* Central PAY-104 origin node */}
          <g transform={`translate(${CENTER_X}, ${CENTER_Y})`} className="rm-land-center-node">
            <circle r="48" fill="none" stroke="#72A894" strokeOpacity="0.34" strokeWidth="1" />
            <circle
              r="38"
              fill="url(#rm-core-fill)"
              stroke="#B9D6A7"
              strokeOpacity="0.88"
              strokeWidth="1.8"
              filter="url(#rm-soft-glow)"
            />
            <text y="-3" textAnchor="middle" className="rm-land-center-key">
              PAY-104
            </text>
            <text y="13" textAnchor="middle" className="rm-land-center-sub">
              Origin change
            </text>
          </g>
        </svg>

        {/* Subtle interactive caption shown when inspecting a node */}
        {hoveredNode && (
          <div className="rm-land-node-readout" role="status" aria-live="polite">
            <span className="rm-mono rm-land-readout-key">{hoveredNode.sub}</span>
            <span aria-hidden="true">·</span>
            <span>{hoveredNode.detail}</span>
          </div>
        )}
      </div>

      {/* 4 illustrative floating glass insights (repositioned cleanly on tablet/mobile) */}
      <div className="rm-land-hero-panels" aria-label="Illustrative sample metrics for PAY-104">
        <div className="rm-land-float-card rm-land-float-1">
          <div className="rm-land-float-kicker">Downstream</div>
          <div className="rm-land-float-val">3 services</div>
          <div className="rm-land-float-note">Auth · Checkout · API</div>
        </div>

        <div className="rm-land-float-card rm-land-float-2">
          <div className="rm-land-float-kicker">Change exposure</div>
          <div className="rm-land-float-val rm-tone-amber">Elevated</div>
          <div className="rm-land-float-note">Observed links weighted</div>
        </div>

        <div className="rm-land-float-card rm-land-float-3">
          <div className="rm-land-float-kicker">Release readiness</div>
          <div className="rm-land-float-val rm-tone-coral">At risk</div>
          <div className="rm-land-float-note">v2.4 sample review</div>
        </div>

        <div className="rm-land-float-card rm-land-float-4">
          <div className="rm-land-float-kicker">Dependency network</div>
          <div className="rm-land-float-val">12 entities</div>
          <div className="rm-land-float-note">Issues · docs · teams</div>
        </div>
      </div>

      <p className="rm-land-visual-caption">
        Illustrative sample scenario modeled on <span className="rm-mono">PAY-104</span> — not live workspace data.
      </p>
    </div>
  );
};
