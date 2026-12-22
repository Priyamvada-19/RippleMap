import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Menu,
  X,
} from 'lucide-react';
import { RippleMark } from '../../components/RippleMark';
import { CapabilityShowcase } from './CapabilityShowcase';
import { HeroRippleNetwork } from './HeroRippleNetwork';
import './landing.css';

interface LandingPageProps {
  onExploreApp: () => void;
}

interface RiskFactorSpec {
  id: string;
  label: string;
  weight: number;
  color: string;
  description: string;
}

// Mirrors default weights in src/services/risk-engine/riskEngine.ts
const RISK_FACTORS: RiskFactorSpec[] = [
  {
    id: 'direct',
    label: 'Direct dependency impact',
    weight: 30,
    color: '#B9D6A7',
    description: 'Counts directly linked Jira issues, verified blocking edges, and second-hop dependencies around the origin issue.',
  },
  {
    id: 'cross-team',
    label: 'Cross-team impact',
    weight: 20,
    color: '#72A894',
    description: 'Measures how many distinct Jira projects and teams appear across the connected impact neighborhood.',
  },
  {
    id: 'priority',
    label: 'Priority and severity',
    weight: 15,
    color: '#76A8A0',
    description: 'Weighs the origin issue priority together with sensitive domain keywords such as auth, payment, security, or schema.',
  },
  {
    id: 'release',
    label: 'Release and deadline proximity',
    weight: 15,
    color: '#D6A968',
    description: 'Evaluates due date urgency and attached fixVersions without penalizing issues that lack release metadata.',
  },
  {
    id: 'docs',
    label: 'Documentation and review gaps',
    weight: 10,
    color: '#C77968',
    description: 'Checks Confluence specifications, runbooks, and QA or security review alignment when Confluence access is available.',
  },
  {
    id: 'staleness',
    label: 'Dependency staleness',
    weight: 10,
    color: '#729BBA',
    description: 'Flags open dependent Jira issues that have gone untouched beyond the configured staleness threshold (default 14 days).',
  },
];

const ECOSYSTEM_NODES = [
  {
    name: 'Atlassian Forge',
    x: 90,
    y: 120,
    detail: 'Host runtime, Forge storage, resolvers, privacy registry, and scheduled Change Watch triggers.',
  },
  {
    name: 'Jira Cloud',
    x: 270,
    y: 148,
    detail: 'Reads issues, links, projects, and versions; writes follow-up tasks only after explicit user confirmation.',
  },
  {
    name: 'Confluence Cloud',
    x: 450,
    y: 156,
    detail: 'Finds specifications and runbooks tied to changes, and supports Change Review Passport publication.',
  },
  {
    name: 'Teamwork Graph',
    x: 630,
    y: 148,
    detail: 'Surfaces connected teams, goals, projects, documents, and external pull requests around work items.',
  },
  {
    name: 'Rovo + MCP',
    x: 810,
    y: 120,
    detail: 'Declares 12 Rovo agent actions and 12 MCP tools for read-only exploration and confirmed task actions.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onExploreApp }) => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeFactorId, setActiveFactorId] = useState<string>(RISK_FACTORS[0].id);
  const heroRef = useRef<HTMLElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const activeFactor = RISK_FACTORS.find((f) => f.id === activeFactorId) ?? RISK_FACTORS[0];

  // Transition sticky navigation glass opacity smoothly on scroll
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Scroll-reveal observer with immediate reduced-motion support
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    if (targets.length === 0) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      targets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Restrained cursor parallax on hero visual (desktop fine pointer only)
  const handleHeroPointerMove = (e: React.MouseEvent<HTMLElement>) => {
    const el = heroRef.current;
    if (!el) return;
    if (
      window.innerWidth < 1081 ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.setProperty('--px', `${(nx * -14).toFixed(1)}px`);
    el.style.setProperty('--py', `${(ny * -10).toFixed(1)}px`);
  };

  const handleHeroPointerLeave = () => {
    const el = heroRef.current;
    if (!el) return;
    el.style.setProperty('--px', '0px');
    el.style.setProperty('--py', '0px');
  };

  const scrollToSection = (id: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const handleExploreClick = () => {
    setMobileMenuOpen(false);
    onExploreApp();
  };

  return (
    <div className="rm-land" ref={rootRef}>
      {/* A. Minimal floating sticky top navigation bar */}
      <header className={`rm-land-nav ${scrolled ? 'scrolled' : ''}`}>
        <div className="rm-land-nav-inner">
          <a
            href="#overview"
            onClick={scrollToSection('overview')}
            className="rm-land-brand"
            aria-label="RippleMap home"
          >
            <RippleMark size={24} variant="dark" />
            <span className="rm-land-brand-name">RippleMap</span>
          </a>

          <nav className="rm-land-nav-links" aria-label="Landing page sections">
            <a href="#overview" onClick={scrollToSection('overview')}>
              Overview
            </a>
            <a href="#capabilities" onClick={scrollToSection('capabilities')}>
              Capabilities
            </a>
            <a href="#how-it-thinks" onClick={scrollToSection('how-it-thinks')}>
              How it thinks
            </a>
            <a href="#ecosystem" onClick={scrollToSection('ecosystem')}>
              Ecosystem
            </a>
          </nav>

          <div className="rm-land-nav-actions">
            <button
              type="button"
              className="rm-land-btn-primary rm-land-btn-nav"
              onClick={handleExploreClick}
            >
              <span>Explore RippleMap</span>
              <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="rm-land-menu-btn"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        <div className={`rm-land-mobile-drawer ${mobileMenuOpen ? 'open' : ''}`}>
          <a href="#overview" onClick={scrollToSection('overview')}>
            Overview
          </a>
          <a href="#capabilities" onClick={scrollToSection('capabilities')}>
            Capabilities
          </a>
          <a href="#how-it-thinks" onClick={scrollToSection('how-it-thinks')}>
            How it thinks
          </a>
          <a href="#ecosystem" onClick={scrollToSection('ecosystem')}>
            Ecosystem
          </a>
          <button
            type="button"
            className="rm-land-btn-primary"
            onClick={handleExploreClick}
            style={{ width: '100%', minHeight: 44 }}
          >
            <span>Explore RippleMap</span>
            <ArrowUpRight size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main>
        {/* B. Hero — The First Ripple */}
        <section
          id="overview"
          ref={heroRef}
          className="rm-land-hero"
          onMouseMove={handleHeroPointerMove}
          onMouseLeave={handleHeroPointerLeave}
        >
          <div className="rm-land-hero-backdrop" aria-hidden="true" />
          <div className="rm-land-container rm-land-hero-grid">
            <div className="rm-land-hero-copy">
              <div className="rm-land-eyebrow">
                Engineering Observatory · Change intelligence
              </div>
              <h1 className="rm-land-hero-title">
                <span>One change.</span>
                <span className="rm-land-hero-accent">A thousand ripples.</span>
                <span>See where they travel.</span>
              </h1>
              <p className="rm-land-hero-sub">
                Understand dependencies. Expose hidden risks. Ship with confidence.
                RippleMap traces how a single Jira change propagates across services,
                documentation, teams, and releases.
              </p>

              <div className="rm-land-hero-ctas">
                <button
                  type="button"
                  className="rm-land-btn-primary"
                  onClick={handleExploreClick}
                >
                  <span>Explore RippleMap</span>
                  <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
                </button>
                <a
                  href="#problem"
                  onClick={scrollToSection('problem')}
                  className="rm-land-btn-secondary"
                >
                  <span>Discover how it works</span>
                  <ArrowDown size={15} strokeWidth={1.9} aria-hidden="true" />
                </a>
              </div>

              <div className="rm-land-credibility">
                <span>Built on Atlassian Forge</span>
                <span aria-hidden="true">·</span>
                <span>Connected engineering intelligence</span>
              </div>
            </div>

            <HeroRippleNetwork />
          </div>
        </section>

        {/* C. The Problem */}
        <section id="problem" className="rm-land-problem">
          <div className="rm-land-container">
            <div className="rm-land-section-head" data-reveal>
              <div className="rm-land-section-kicker">The hidden cost of isolated tickets</div>
              <h2 className="rm-land-section-title">
                A ticket gets closed. The ripple doesn&rsquo;t.
              </h2>
              <p className="rm-land-section-lead">
                Engineering changes rarely stop at the issue key where work began. Without
                connected context, teams discover downstream breakages during release week.
              </p>
            </div>

            <div className="rm-land-compare" data-reveal>
              <div className="rm-land-compare-card rm-land-compare-before">
                <div className="rm-land-compare-label">Without RippleMap</div>
                <div className="rm-land-isolated-ticket">
                  <div className="rm-mono rm-land-isolated-key">PAY-104 · In Progress</div>
                  <div className="rm-land-isolated-title">API authentication update</div>
                </div>
                <ul className="rm-land-question-list">
                  <li>
                    <AlertCircle size={16} color="#9B4331" aria-hidden="true" />
                    <span>Which downstream services depend on this contract?</span>
                  </li>
                  <li>
                    <AlertCircle size={16} color="#9B4331" aria-hidden="true" />
                    <span>Is an upcoming release gate quietly at risk?</span>
                  </li>
                  <li>
                    <AlertCircle size={16} color="#9B4331" aria-hidden="true" />
                    <span>Are runbooks and specs still accurate after this edit?</span>
                  </li>
                </ul>
              </div>

              <div className="rm-land-compare-bridge" aria-hidden="true">
                <span className="rm-land-bridge-ring">
                  <ArrowRight size={18} strokeWidth={2} />
                </span>
              </div>

              <div className="rm-land-compare-card rm-land-compare-after">
                <div className="rm-land-compare-label on-dark">With RippleMap</div>
                <svg
                  viewBox="0 0 420 154"
                  className="rm-land-compare-svg"
                  role="img"
                  aria-label="Connected network linking PAY-104 to AUTH-42, CHK-218, API Spec, and Release v2.4"
                >
                  <line x1="88" y1="77" x2="210" y2="34" stroke="#72A894" strokeWidth="1.6" />
                  <line x1="88" y1="77" x2="210" y2="77" stroke="#72A894" strokeWidth="1.6" />
                  <line x1="88" y1="77" x2="210" y2="122" stroke="#729BBA" strokeWidth="1.5" strokeDasharray="4 4" />
                  <line x1="210" y1="34" x2="338" y2="77" stroke="#D6A968" strokeWidth="1.4" />
                  <line x1="210" y1="77" x2="338" y2="77" stroke="#D6A968" strokeWidth="1.4" />

                  <g transform="translate(64, 77)">
                    <rect x="-46" y="-20" width="92" height="40" rx="8" fill="#263832" stroke="#B9D6A7" strokeWidth="1.5" />
                    <text textAnchor="middle" y="4" className="rm-land-mini-key">PAY-104</text>
                  </g>
                  <g transform="translate(210, 34)">
                    <rect x="-48" y="-14" width="96" height="28" rx="7" fill="#263832" stroke="#72A894" strokeWidth="1.2" />
                    <text textAnchor="middle" y="4" className="rm-land-mini-key">AUTH-42</text>
                  </g>
                  <g transform="translate(210, 77)">
                    <rect x="-48" y="-14" width="96" height="28" rx="7" fill="#263832" stroke="#C77968" strokeWidth="1.2" />
                    <text textAnchor="middle" y="4" className="rm-land-mini-key">CHK-218</text>
                  </g>
                  <g transform="translate(210, 122)">
                    <rect x="-48" y="-14" width="96" height="28" rx="7" fill="#263832" stroke="#729BBA" strokeWidth="1.2" strokeDasharray="4 3" />
                    <text textAnchor="middle" y="4" className="rm-land-mini-key">API Spec</text>
                  </g>
                  <g transform="translate(348, 77)">
                    <rect x="-54" y="-20" width="108" height="40" rx="8" fill="#2E3B33" stroke="#D6A968" strokeWidth="1.4" />
                    <text textAnchor="middle" y="4" className="rm-land-mini-key">Release v2.4</text>
                  </g>
                </svg>

                <div className="rm-land-outcome-grid">
                  <div className="rm-land-outcome-item">
                    <CheckCircle2 size={15} color="#B9D6A7" aria-hidden="true" />
                    <span>Dependencies discovered</span>
                  </div>
                  <div className="rm-land-outcome-item">
                    <CheckCircle2 size={15} color="#B9D6A7" aria-hidden="true" />
                    <span>Impact traced</span>
                  </div>
                  <div className="rm-land-outcome-item">
                    <CheckCircle2 size={15} color="#B9D6A7" aria-hidden="true" />
                    <span>Risk assessed</span>
                  </div>
                  <div className="rm-land-outcome-item">
                    <CheckCircle2 size={15} color="#B9D6A7" aria-hidden="true" />
                    <span>Release context connected</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* D. Explore the Observatory */}
        <section id="capabilities" className="rm-land-capabilities">
          <div className="rm-land-container">
            <div className="rm-land-section-head" data-reveal>
              <div className="rm-land-section-kicker">Explore the Observatory</div>
              <h2 className="rm-land-section-title">
                One connected view. Every important ripple.
              </h2>
              <p className="rm-land-section-lead">
                Six focused modules work together on top of the same evidence graph — from
                first impact trace to release readiness sign-off.
              </p>
            </div>

            <CapabilityShowcase />
          </div>
        </section>

        {/* E. How RippleMap Thinks */}
        <section id="how-it-thinks" className="rm-land-thinks">
          <div className="rm-land-container">
            <div className="rm-land-section-head" data-reveal>
              <div className="rm-land-section-kicker on-dark">How RippleMap thinks</div>
              <h2 className="rm-land-section-title on-dark">Not just another risk score.</h2>
              <p className="rm-land-section-lead on-dark">
                Every score is computed by a deterministic six-factor model with inspectable
                evidence — never an opaque black-box rating.
              </p>
            </div>

            <div className="rm-land-weight-visual" data-reveal>
              <div className="rm-land-weight-head">
                <h3>Deterministic 6-factor risk model</h3>
                <span>Default weights (100% total) · Select a factor to inspect</span>
              </div>

              <div className="rm-land-weight-bar" role="tablist" aria-label="Risk model factor weights">
                {RISK_FACTORS.map((factor) => {
                  const isActive = factor.id === activeFactorId;
                  return (
                    <button
                      key={factor.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`rm-land-weight-seg ${isActive ? 'active' : 'dim'}`}
                      style={{ flexGrow: factor.weight, backgroundColor: factor.color }}
                      onClick={() => setActiveFactorId(factor.id)}
                      onMouseEnter={() => setActiveFactorId(factor.id)}
                    >
                      <span>{factor.weight}%</span>
                    </button>
                  );
                })}
              </div>

              <div className="rm-land-weight-legend">
                {RISK_FACTORS.map((factor) => (
                  <button
                    key={factor.id}
                    type="button"
                    className={`rm-land-weight-item ${factor.id === activeFactorId ? 'active' : ''}`}
                    onClick={() => setActiveFactorId(factor.id)}
                  >
                    <span className="rm-land-weight-name">
                      <span
                        className="rm-land-swatch"
                        style={{ backgroundColor: factor.color }}
                        aria-hidden="true"
                      />
                      {factor.label}
                    </span>
                    <span className="rm-land-weight-pct">{factor.weight}%</span>
                  </button>
                ))}
              </div>

              <div className="rm-land-weight-detail" role="tabpanel" aria-live="polite">
                <strong>
                  {activeFactor.label} ({activeFactor.weight}%):
                </strong>{' '}
                {activeFactor.description}
              </div>
            </div>

            <div className="rm-land-principles" data-reveal>
              <div className="rm-land-principle">
                <h3>Evidence matters</h3>
                <p>
                  Missing Jira metadata or unavailable Confluence access is surfaced
                  explicitly rather than quietly counted as clean evidence or invented risk.
                </p>
                <div className="rm-land-principle-quotes">
                  <span>Observed relationships are not inferred relationships.</span>
                  <span>Risk severity is not evidence confidence.</span>
                </div>
              </div>

              <div className="rm-land-principle">
                <h3>Human-controlled automation</h3>
                <p>
                  Rovo and MCP operate read-only by default so engineers can explore impact
                  freely. Creating follow-up remediation issues in Jira always requires
                  explicit human review and confirmation.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* F. Atlassian Ecosystem */}
        <section id="ecosystem" className="rm-land-ecosystem">
          <div className="rm-land-container">
            <div className="rm-land-section-head centered" data-reveal>
              <div className="rm-land-section-kicker">Atlassian ecosystem</div>
              <h2 className="rm-land-section-title">
                Built where engineering already happens.
              </h2>
              <p className="rm-land-section-lead">
                RippleMap runs natively on Atlassian Forge and connects only to the real
                Atlassian capabilities declared in its manifest.
              </p>
            </div>

            <div className="rm-land-eco-svg-wrap" data-reveal aria-hidden="true">
              <svg viewBox="0 0 900 184" className="rm-land-eco-svg">
                {ECOSYSTEM_NODES.map((node) => (
                  <path
                    key={node.name}
                    d={`M 450 38 Q ${(450 + node.x) / 2} 104 ${node.x} ${node.y}`}
                    fill="none"
                    stroke="#72A894"
                    strokeOpacity="0.62"
                    strokeWidth="1.6"
                  />
                ))}
                {ECOSYSTEM_NODES.map((node) => (
                  <circle
                    key={`${node.name}-dot`}
                    cx={node.x}
                    cy={node.y}
                    r="6"
                    fill="#1C2B28"
                    stroke="#72A894"
                    strokeWidth="2"
                  />
                ))}
                <g transform="translate(450, 38)">
                  <rect x="-86" y="-24" width="172" height="48" rx="12" fill="#1C2B28" stroke="#72A894" strokeWidth="1.6" />
                  <text
                    textAnchor="middle"
                    y="5"
                    fill="#F2F1E9"
                    fontSize="14"
                    fontWeight="600"
                    fontFamily="var(--rm-font-display)"
                  >
                    RippleMap Hub
                  </text>
                </g>
              </svg>
            </div>

            <div className="rm-land-eco-hub" data-reveal>
              {ECOSYSTEM_NODES.map((node) => (
                <div key={node.name} className="rm-land-eco-node">
                  <h3>{node.name}</h3>
                  <p>{node.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* G. Final CTA */}
        <section id="final-cta" className="rm-land-final">
          <div className="rm-land-final-rings" aria-hidden="true">
            <svg viewBox="0 0 600 600">
              <circle cx="300" cy="300" r="110" fill="none" stroke="#72A894" strokeOpacity="0.32" />
              <circle cx="300" cy="300" r="185" fill="none" stroke="#72A894" strokeOpacity="0.2" strokeDasharray="4 8" />
              <circle cx="300" cy="300" r="260" fill="none" stroke="#72A894" strokeOpacity="0.12" />
            </svg>
          </div>

          <div className="rm-land-container rm-land-final-inner" data-reveal>
            <h2>Every engineering change leaves a ripple.</h2>
            <p className="rm-land-final-sub">Make the invisible connections visible.</p>
            <button
              type="button"
              className="rm-land-btn-primary"
              onClick={handleExploreClick}
            >
              <span>Explore RippleMap</span>
              <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <p className="rm-land-final-note">
              Understand the impact. Make better decisions. Ship with confidence.
            </p>
          </div>
        </section>
      </main>

      <footer className="rm-land-footer">
        <div className="rm-land-container rm-land-footer-inner">
          <div className="rm-land-footer-brand">
            <RippleMark size={20} variant="dark" />
            <span className="rm-land-brand-name" style={{ color: '#F2F1E9', fontSize: '0.98rem' }}>
              RippleMap
            </span>
            <span aria-hidden="true" style={{ color: '#586C62' }}>·</span>
            <span className="rm-land-footer-tag">One change. A thousand ripples.</span>
          </div>

          <div className="rm-land-footer-links">
            <a href="#overview" onClick={scrollToSection('overview')}>Overview</a>
            <a href="#capabilities" onClick={scrollToSection('capabilities')}>Capabilities</a>
            <a href="#how-it-thinks" onClick={scrollToSection('how-it-thinks')}>How it thinks</a>
            <a href="#ecosystem" onClick={scrollToSection('ecosystem')}>Ecosystem</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
