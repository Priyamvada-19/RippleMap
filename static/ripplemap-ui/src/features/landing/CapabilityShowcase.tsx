import React, { useState } from 'react';
import { ArrowRight, Check, GitBranch, MessageSquareText, ShieldCheck } from 'lucide-react';

export const CapabilityShowcase: React.FC = () => {
  const [simBranch, setSimBranch] = useState<'baseline' | 'hypothetical'>('hypothetical');

  return (
    <div className="rm-land-cap-stack">
      {/* 01. Impact Explorer — Asymmetric dark visual left, copy right */}
      <article className="rm-land-cap-row rm-land-cap-split" data-reveal>
        <div className="rm-land-cap-media rm-land-cap-dark" aria-label="Illustrative Impact Explorer graph showing observed and inferred relationships">
          <div className="rm-land-cap-media-top">
            <span className="rm-mono rm-land-cap-media-label">PAY-104 impact graph</span>
            <span className="rm-land-cap-media-note">Sample data</span>
          </div>
          <svg viewBox="0 0 480 240" className="rm-land-mini-svg" role="img" aria-label="Graph distinguishing solid observed links from dashed inferred links">
            <line x1="240" y1="120" x2="96" y2="66" stroke="#72A894" strokeWidth="2" />
            <line x1="240" y1="120" x2="108" y2="180" stroke="#72A894" strokeWidth="2" />
            <line x1="240" y1="120" x2="386" y2="64" stroke="#72A894" strokeWidth="2" />
            <line x1="240" y1="120" x2="394" y2="178" stroke="#729BBA" strokeWidth="1.8" strokeDasharray="5 5" />
            <line x1="386" y1="64" x2="394" y2="178" stroke="#729BBA" strokeWidth="1.4" strokeDasharray="4 4" />

            <g transform="translate(96, 66)">
              <rect x="-46" y="-18" width="92" height="36" rx="8" fill="#263832" stroke="#D6A968" strokeWidth="1.2" />
              <text textAnchor="middle" y="-2" className="rm-land-mini-key">AUTH-42</text>
              <text textAnchor="middle" y="11" className="rm-land-mini-sub">Observed</text>
            </g>
            <g transform="translate(108, 180)">
              <rect x="-48" y="-18" width="96" height="36" rx="8" fill="#263832" stroke="#C77968" strokeWidth="1.2" />
              <text textAnchor="middle" y="-2" className="rm-land-mini-key">CHK-218</text>
              <text textAnchor="middle" y="11" className="rm-land-mini-sub">Observed</text>
            </g>
            <g transform="translate(386, 64)">
              <rect x="-50" y="-18" width="100" height="36" rx="8" fill="#263832" stroke="#76A8A0" strokeWidth="1.2" />
              <text textAnchor="middle" y="-2" className="rm-land-mini-key">API Spec</text>
              <text textAnchor="middle" y="11" className="rm-land-mini-sub">Confluence</text>
            </g>
            <g transform="translate(394, 178)">
              <rect x="-50" y="-18" width="100" height="36" rx="8" fill="#263832" stroke="#729BBA" strokeWidth="1.2" strokeDasharray="4 3" />
              <text textAnchor="middle" y="-2" className="rm-land-mini-key">Platform</text>
              <text textAnchor="middle" y="11" className="rm-land-mini-sub">Inferred</text>
            </g>
            <g transform="translate(240, 120)">
              <circle r="30" fill="#1C2B28" stroke="#B9D6A7" strokeWidth="2" />
              <text textAnchor="middle" y="4" className="rm-land-mini-center">PAY-104</text>
            </g>
          </svg>
          <div className="rm-land-legend-row">
            <span className="rm-land-legend-item">
              <span className="rm-land-line-sample rm-line-solid" aria-hidden="true" />
              Observed link
            </span>
            <span className="rm-land-legend-item">
              <span className="rm-land-line-sample rm-line-dashed" aria-hidden="true" />
              Inferred signal
            </span>
          </div>
        </div>

        <div className="rm-land-cap-copy">
          <div className="rm-land-cap-index">01 · Impact Explorer</div>
          <h3>Trace every link from one origin issue.</h3>
          <p>
            Follow direct blockers, second-hop Jira dependencies, Confluence specs, and
            cross-team signals in a single interactive map. Observed relationships stay
            visually distinct from inferred signals so reviewers always know what is verified.
          </p>
          <ul className="rm-land-cap-list">
            <li>Direct and indirect Jira issue links</li>
            <li>Linked Confluence runbooks and specifications</li>
            <li>Teamwork Graph ownership context</li>
          </ul>
        </div>
      </article>

      {/* 02. Release Readiness — Copy left, circular gauge right */}
      <article className="rm-land-cap-row rm-land-cap-split rm-land-cap-reverse" data-reveal>
        <div className="rm-land-cap-copy">
          <div className="rm-land-cap-index">02 · Release Readiness</div>
          <h3>Know when a release is ready — and when evidence is missing.</h3>
          <p>
            RippleMap evaluates release scope across issues, unresolved dependencies,
            documentation coverage, and Change Review Passports, producing one explicit
            classification rather than hiding gaps behind a rosy percentage.
          </p>
          <div className="rm-land-state-strip" aria-label="Supported release readiness classifications">
            <span className="rm-land-state-item rm-state-ready">READY</span>
            <span aria-hidden="true" className="rm-land-sep">·</span>
            <span className="rm-land-state-item rm-state-risk">AT_RISK</span>
            <span aria-hidden="true" className="rm-land-sep">·</span>
            <span className="rm-land-state-item rm-state-not">NOT_READY</span>
            <span aria-hidden="true" className="rm-land-sep">·</span>
            <span className="rm-land-state-item rm-state-insuff">INSUFFICIENT_DATA</span>
          </div>
        </div>

        <div className="rm-land-cap-media rm-land-cap-ivory">
          <div className="rm-land-cap-media-top rm-top-light">
            <span className="rm-mono rm-land-cap-media-label">Payment Platform v2.4</span>
            <span className="rm-land-cap-media-note">Illustrative</span>
          </div>
          <div className="rm-land-gauge-layout">
            <div className="rm-land-gauge-wrap">
              <svg viewBox="0 0 140 140" className="rm-land-gauge-svg" role="img" aria-label="Illustrative release readiness ring showing AT_RISK at 64 percent evidence checks cleared">
                <circle cx="70" cy="70" r="54" fill="none" stroke="#DCE5DE" strokeWidth="10" />
                <circle
                  cx="70"
                  cy="70"
                  r="54"
                  fill="none"
                  stroke="#D6A968"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray="339.29"
                  strokeDashoffset="122"
                  transform="rotate(-90 70 70)"
                />
                <text x="70" y="65" textAnchor="middle" className="rm-land-gauge-value">AT_RISK</text>
                <text x="70" y="84" textAnchor="middle" className="rm-land-gauge-sub">Sample state</text>
              </svg>
            </div>
            <div className="rm-land-gauge-details">
              <div className="rm-land-check-row">
                <span className="rm-land-check-label">Blocking links</span>
                <span className="rm-mono rm-land-check-val rm-tone-coral-ink">1 open</span>
              </div>
              <div className="rm-land-check-row">
                <span className="rm-land-check-label">Passport sign-off</span>
                <span className="rm-mono rm-land-check-val rm-tone-amber-ink">In review</span>
              </div>
              <div className="rm-land-check-row">
                <span className="rm-land-check-label">Documentation</span>
                <span className="rm-mono rm-land-check-val rm-tone-emerald-ink">2 linked</span>
              </div>
              <div className="rm-land-check-row">
                <span className="rm-land-check-label">Watch alerts</span>
                <span className="rm-mono rm-land-check-val">2 pending</span>
              </div>
            </div>
          </div>
        </div>
      </article>

      {/* 03 & 04. Paired Staggered Panels: Change Watch + Change Review Passports */}
      <div className="rm-land-cap-paired" data-reveal>
        <article className="rm-land-cap-panel rm-land-cap-dark">
          <div className="rm-land-cap-index rm-index-dark">03 · Change Watch</div>
          <h3>Catch scope drift after the first review.</h3>
          <p className="rm-land-panel-desc">
            Subscribe to critical Jira issues or projects. When priorities shift, links
            change, or deadlines move, Change Watch surfaces the exact delta for reassessment.
          </p>
          <ol className="rm-land-timeline" aria-label="Illustrative Change Watch alert timeline">
            <li>
              <span className="rm-mono rm-land-time">16:40</span>
              <div>
                <strong>Priority escalated on PAY-104</strong>
                <span>Highest → Blocker · Reassessment recommended</span>
              </div>
            </li>
            <li>
              <span className="rm-mono rm-land-time">14:15</span>
              <div>
                <strong>New blocking dependency detected</strong>
                <span>AUTH-42 linked to token introspection task</span>
              </div>
            </li>
            <li>
              <span className="rm-mono rm-land-time">11:02</span>
              <div>
                <strong>Confluence spec marked stale</strong>
                <span>OAuth2 rotation runbook last edited 21 days ago</span>
              </div>
            </li>
          </ol>
          <div className="rm-land-panel-footnote">Illustrative sample alert timeline</div>
        </article>

        <article className="rm-land-cap-panel rm-land-cap-ivory rm-land-panel-offset">
          <div className="rm-land-cap-index">04 · Change Review Passports</div>
          <h3>Carry an auditable evidence trail to approval.</h3>
          <p className="rm-land-panel-desc">
            Package impact snapshots, reviewer notes, What-if deltas, and formal decisions
            into a single passport that can be reviewed and published to Confluence.
          </p>
          <div className="rm-land-passport-preview" aria-label="Illustrative Change Review Passport lifecycle">
            <div className="rm-land-passport-head">
              <div>
                <div className="rm-mono rm-land-passport-id">CRP-PAY-104</div>
                <div className="rm-land-passport-title">OAuth2 Token Rotation Review</div>
              </div>
              <ShieldCheck size={18} strokeWidth={1.7} aria-hidden="true" className="rm-land-passport-icon" />
            </div>
            <div className="rm-land-stage-track">
              <div className="rm-land-stage done">
                <Check size={12} aria-hidden="true" />
                <span>Draft</span>
              </div>
              <ArrowRight size={12} aria-hidden="true" className="rm-land-stage-arrow" />
              <div className="rm-land-stage current">
                <span>In Review</span>
              </div>
              <ArrowRight size={12} aria-hidden="true" className="rm-land-stage-arrow" />
              <div className="rm-land-stage">
                <span>Approved</span>
              </div>
              <ArrowRight size={12} aria-hidden="true" className="rm-land-stage-arrow" />
              <div className="rm-land-stage">
                <span>Verified</span>
              </div>
            </div>
            <div className="rm-land-passport-meta">
              <span>Evidence attached: 4 links</span>
              <span aria-hidden="true">·</span>
              <span>Reviewer assigned</span>
              <span aria-hidden="true">·</span>
              <span>Confluence ready</span>
            </div>
          </div>
          <div className="rm-land-panel-footnote rm-footnote-light">Illustrative passport record</div>
        </article>
      </div>

      {/* 05. What-if Simulator — Interactive hypothetical branch toggle */}
      <article className="rm-land-cap-row rm-land-cap-split" data-reveal>
        <div className="rm-land-cap-media rm-land-cap-dark">
          <div className="rm-land-cap-media-top">
            <span className="rm-mono rm-land-cap-media-label">
              <GitBranch size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 6 }} />
              {simBranch === 'hypothetical' ? 'Hypothetical scope' : 'Current baseline'}
            </span>
            <div className="rm-land-sim-toggle" role="group" aria-label="Toggle What-if Simulator illustration">
              <button
                type="button"
                className={`rm-land-sim-btn ${simBranch === 'baseline' ? 'active' : ''}`}
                onClick={() => setSimBranch('baseline')}
              >
                Baseline
              </button>
              <button
                type="button"
                className={`rm-land-sim-btn ${simBranch === 'hypothetical' ? 'active' : ''}`}
                onClick={() => setSimBranch('hypothetical')}
              >
                What-if
              </button>
            </div>
          </div>

          <svg viewBox="0 0 480 210" className="rm-land-mini-svg" role="img" aria-label="Illustrative What-if Simulator branch comparison">
            <line x1="88" y1="105" x2="218" y2="105" stroke="#72A894" strokeWidth="2" />
            <line x1="218" y1="105" x2="364" y2="54" stroke="#72A894" strokeWidth="1.8" />
            <line
              x1="218"
              y1="105"
              x2="364"
              y2="156"
              stroke={simBranch === 'hypothetical' ? '#729BBA' : '#41544A'}
              strokeWidth={simBranch === 'hypothetical' ? 2.4 : 1.3}
              strokeDasharray="6 4"
            />
            <g transform="translate(88, 105)">
              <rect x="-46" y="-20" width="92" height="40" rx="8" fill="#263832" stroke="#B9D6A7" strokeWidth="1.4" />
              <text textAnchor="middle" y="4" className="rm-land-mini-key">PAY-104</text>
            </g>
            <g transform="translate(218, 105)">
              <circle r="22" fill="#263832" stroke="#72A894" strokeWidth="1.6" />
              <text textAnchor="middle" y="4" className="rm-land-mini-sub">AUTH</text>
            </g>
            <g transform="translate(364, 54)">
              <rect x="-54" y="-18" width="108" height="36" rx="8" fill="#263832" stroke="#72A894" strokeWidth="1.2" />
              <text textAnchor="middle" y="4" className="rm-land-mini-key">v2.4 Scope</text>
            </g>
            <g
              transform="translate(364, 156)"
              opacity={simBranch === 'hypothetical' ? 1 : 0.36}
            >
              <rect
                x="-62"
                y="-19"
                width="124"
                height="38"
                rx="8"
                fill={simBranch === 'hypothetical' ? '#243642' : '#1E2D29'}
                stroke="#729BBA"
                strokeWidth={simBranch === 'hypothetical' ? 1.8 : 1.1}
                strokeDasharray="4 3"
              />
              <text textAnchor="middle" y="-2" className="rm-land-mini-key">+Mobile SDK</text>
              <text textAnchor="middle" y="11" className="rm-land-mini-sub">Hypothetical</text>
            </g>
          </svg>

          <div className="rm-land-sim-readout">
            <span>
              {simBranch === 'hypothetical'
                ? 'Simulated delta: +1 downstream team · review required before merge'
                : 'Baseline: observed scope only — no hypothetical branches active'}
            </span>
          </div>
        </div>

        <div className="rm-land-cap-copy">
          <div className="rm-land-cap-index">05 · What-if Simulator</div>
          <h3>Rehearse a scope change before touching Jira.</h3>
          <p>
            Model deadline shifts, added dependencies, or priority escalations in an isolated
            hypothetical branch. RippleMap compares simulated factor weights against your
            current baseline without mutating live issues.
          </p>
        </div>
      </article>

      {/* 06. Rovo + MCP — Floating dark assistant panel */}
      <article className="rm-land-rovo-showcase" data-reveal>
        <div className="rm-land-rovo-copy">
          <div className="rm-land-cap-index rm-index-dark">06 · Rovo + MCP</div>
          <h3>Ask inside Atlassian. Keep humans in control.</h3>
          <p>
            RippleMap declares 12 Rovo agent actions and 12 MCP tools so engineers can query
            blast radius, risk drivers, and release readiness conversationally. Queries are
            read-only by default; creating follow-up Jira tasks always waits for explicit confirmation.
          </p>
          <div className="rm-land-rovo-meta">
            <span>Read-only by default</span>
            <span aria-hidden="true">·</span>
            <span>Explicit confirmation for writes</span>
            <span aria-hidden="true">·</span>
            <span>Illustrative example</span>
          </div>
        </div>

        <div className="rm-land-rovo-card" aria-label="Illustrative Rovo assistant query and read-only response">
          <div className="rm-land-rovo-prompt">
            <MessageSquareText size={15} strokeWidth={1.7} aria-hidden="true" />
            <span>&ldquo;What could be affected by PAY-104?&rdquo;</span>
          </div>
          <div className="rm-land-rovo-reply">
            <div className="rm-land-rovo-reply-head">
              <span className="rm-mono">RippleMap · Read-only summary</span>
              <span className="rm-land-cap-media-note">Illustrative</span>
            </div>
            <p>
              <strong>PAY-104</strong> has <strong>2 directly observed dependencies</strong> (
              <span className="rm-mono">AUTH-42</span>, <span className="rm-mono">CHK-218</span>),
              1 linked Confluence spec, and an inferred platform runbook impact. Release{' '}
              <span className="rm-mono">v2.4</span> currently evaluates as <strong>AT_RISK</strong>.
            </p>
            <div className="rm-land-rovo-actions-note">
              No Jira issues modified. Creating remediation tasks requires explicit user confirmation.
            </div>
          </div>
        </div>
      </article>
    </div>
  );
};
