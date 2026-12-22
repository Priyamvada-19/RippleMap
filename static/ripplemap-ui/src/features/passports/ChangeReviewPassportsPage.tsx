import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FlaskConical,
  GitBranch,
  MessageSquare,
  Plus,
  PlusCircle,
  Printer,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { RiskMeter } from '../../components/RiskMeter';
import {
  ConfidenceBadge,
  RiskBadge,
  SourceBadge,
  TierBadge,
} from '../../components/StatusBadge';
import { openAtlassianUrl } from '../../services/bridgeClient';
import {
  buildDemoPassportJson,
  DEMO_CONFLUENCE_SPACES,
} from '../../services/passportClient';
import type {
  ChangeReviewPassport,
  ChangeWatchDashboardData,
  ConfluencePublishPreview,
  ConfluenceSpaceOption,
  ImpactAnalysis,
  IssueSummaryItem,
  PassportDashboardData,
  PassportSourceOrigin,
  PassportWorkflowStatus,
  RecommendedAction,
  RiskLevel,
  SavedWhatIfScenario,
  WhatIfSimulationResult,
} from '../../types';

interface ChangeReviewPassportsPageProps {
  mode: 'live' | 'demo';
  data: PassportDashboardData;
  issues: IssueSummaryItem[];
  currentAnalysis: ImpactAnalysis | null;
  changeWatchData: ChangeWatchDashboardData;
  currentSimResult: WhatIfSimulationResult | null;
  savedScenarios: SavedWhatIfScenario[];
  selectedPassportId: string | null;
  isLoading: boolean;
  error: string | null;
  pendingCreateDraft?: {
    sourceOrigin: PassportSourceOrigin;
    issueKey: string;
    sourceChangeWatchId?: string;
    whatIfSimulationResult?: WhatIfSimulationResult;
    nonce: number;
  } | null;
  onClearPendingCreateDraft?: () => void;
  onSelectPassport: (passportId: string | null) => void;
  onRefresh: () => Promise<void>;
  onCreatePassport: (input: {
    sourceOrigin: PassportSourceOrigin;
    issueKey: string;
    title?: string;
    changeDescription?: string;
    initialStatus?: 'DRAFT' | 'IN_REVIEW';
    sourceChangeWatchId?: string;
    whatIfSimulationResult?: WhatIfSimulationResult;
  }) => Promise<ChangeReviewPassport | void>;
  onUpdateDraft: (input: {
    passportId: string;
    title?: string;
    changeDescription?: string;
  }) => Promise<void>;
  onTransitionStatus: (input: {
    passportId: string;
    nextStatus: PassportWorkflowStatus;
    comment?: string;
  }) => Promise<void>;
  onAssignReviewer: (input: {
    passportId: string;
    accountId: string;
    displayName?: string;
    role?: string;
  }) => Promise<void>;
  onRecordDecision: (input: {
    passportId: string;
    decision: 'approved' | 'changes_requested' | 'commented';
    comment: string;
    evidenceRefs?: string[];
    outstandingConcerns?: string[];
  }) => Promise<void>;
  onReopenPassport: (input: { passportId: string; reason: string }) => Promise<void>;
  onReassessPassport: (passportId: string) => Promise<void>;
  onAttachWhatIf: (input: {
    passportId: string;
    simulationResult?: WhatIfSimulationResult;
  }) => Promise<void>;
  onRequestCreateTask: (rec: RecommendedAction, passportId: string) => void;
  onLoadConfluenceContext: (passportId: string) => Promise<{
    preview: ConfluencePublishPreview;
    spaces: ConfluenceSpaceOption[];
    spacesError?: string;
  }>;
  onPublishToConfluence: (input: {
    passportId: string;
    spaceId: string;
    spaceKey?: string;
    spaceName?: string;
    title?: string;
    confirmed: boolean;
  }) => Promise<void>;
  onSimulateDemoChangeWatchOnPassport?: (issueKey: string) => void;
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function workflowStatusBadge(status: PassportWorkflowStatus) {
  switch (status) {
    case 'DRAFT':
      return <span className="rm-badge rm-badge-neutral">Draft</span>;
    case 'IN_REVIEW':
      return <span className="rm-badge rm-badge-primary">In Review</span>;
    case 'CHANGES_REQUESTED':
      return <span className="rm-badge rm-badge-high">Changes Requested</span>;
    case 'APPROVED':
      return <span className="rm-badge rm-badge-low">Approved</span>;
    case 'VERIFIED':
      return <span className="rm-badge rm-badge-low">Verified</span>;
  }
}

function originLabel(origin: PassportSourceOrigin): string {
  switch (origin) {
    case 'impact_analysis':
      return 'Impact Analysis';
    case 'jira_issue':
      return 'Jira Issue';
    case 'change_watch':
      return 'Change Watch';
    case 'what_if_simulation':
      return 'What-if Simulation';
  }
}

function decisionBadge(decision: 'approved' | 'changes_requested' | 'commented') {
  if (decision === 'approved') {
    return <span className="rm-badge rm-badge-low">Approved</span>;
  }
  if (decision === 'changes_requested') {
    return <span className="rm-badge rm-badge-high">Changes Requested</span>;
  }
  return <span className="rm-badge rm-badge-neutral">Comment</span>;
}

export const ChangeReviewPassportsPage: React.FC<ChangeReviewPassportsPageProps> = ({
  mode,
  data,
  issues,
  currentAnalysis,
  changeWatchData,
  currentSimResult,
  savedScenarios,
  selectedPassportId,
  isLoading,
  error,
  pendingCreateDraft,
  onClearPendingCreateDraft,
  onSelectPassport,
  onRefresh,
  onCreatePassport,
  onUpdateDraft,
  onTransitionStatus,
  onAssignReviewer,
  onRecordDecision,
  onReopenPassport,
  onReassessPassport,
  onAttachWhatIf,
  onRequestCreateTask,
  onLoadConfluenceContext,
  onPublishToConfluence,
  onSimulateDemoChangeWatchOnPassport,
}) => {
  // Dashboard filters
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<'ALL' | RiskLevel>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | '7d' | '30d'>('ALL');
  const [sortBy, setSortBy] = useState<'updated' | 'risk' | 'status'>('updated');

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createOrigin, setCreateOrigin] = useState<PassportSourceOrigin>('impact_analysis');
  const [createIssueKey, setCreateIssueKey] = useState(
    currentAnalysis?.rootIssue.key || issues[0]?.key || ''
  );
  const [createTitle, setCreateTitle] = useState('');
  const [createDesc, setCreateDesc] = useState('');
  const [createInitialStatus, setCreateInitialStatus] = useState<'DRAFT' | 'IN_REVIEW'>('IN_REVIEW');
  const [createChangeId, setCreateChangeId] = useState('');
  const [attachCurrentSimOnCreate, setAttachCurrentSimOnCreate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Sync external prefill trigger (from Explorer / Change Watch / What-if)
  React.useEffect(() => {
    if (!pendingCreateDraft) return;
    setCreateOrigin(pendingCreateDraft.sourceOrigin);
    setCreateIssueKey(pendingCreateDraft.issueKey);
    setCreateChangeId(pendingCreateDraft.sourceChangeWatchId || '');
    setAttachCurrentSimOnCreate(Boolean(pendingCreateDraft.whatIfSimulationResult));
    setCreateTitle('');
    setCreateDesc('');
    setCreateError(null);
    setShowCreateModal(true);
  }, [pendingCreateDraft]);

  // Detail view states
  const [activeSection, setActiveSection] = useState<string>('section-a');
  const [selectedSnapshotVersion, setSelectedSnapshotVersion] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDescription, setDraftDescription] = useState('');

  // Reviewer assignment form
  const [reviewerAccountInput, setReviewerAccountInput] = useState('');
  const [reviewerDisplayInput, setReviewerDisplayInput] = useState('');
  const [reviewerRoleInput, setReviewerRoleInput] = useState('');
  const [isMutating, setIsMutating] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Decision modal
  const [decisionModalOpen, setDecisionModalOpen] = useState(false);
  const [decisionChoice, setDecisionChoice] = useState<'approved' | 'changes_requested' | 'commented'>('commented');
  const [decisionComment, setDecisionComment] = useState('');
  const [decisionConcernsText, setDecisionConcernsText] = useState('');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);

  // Reopen modal
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  // Confluence publish modal
  const [confluenceModalOpen, setConfluenceModalOpen] = useState(false);
  const [confluencePreview, setConfluencePreview] = useState<ConfluencePublishPreview | null>(null);
  const [confluenceSpaces, setConfluenceSpaces] = useState<ConfluenceSpaceOption[]>([]);
  const [confluenceSpacesError, setConfluenceSpacesError] = useState<string | undefined>(undefined);
  const [selectedSpaceId, setSelectedSpaceId] = useState('');
  const [confluenceTitle, setConfluenceTitle] = useState('');
  const [confluenceConfirmed, setConfluenceConfirmed] = useState(false);
  const [loadingConfluence, setLoadingConfluence] = useState(false);

  const selectedPassport = useMemo(
    () => data.passports.find((p) => p.passportId === selectedPassportId) || null,
    [data.passports, selectedPassportId]
  );

  const projects = useMemo(
    () => ['ALL', ...Array.from(new Set(data.passports.map((p) => p.projectKey)))],
    [data.passports]
  );

  const filteredPassports = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const list = data.passports.filter((p) => {
      if (projectFilter !== 'ALL' && p.projectKey !== projectFilter) return false;
      if (statusFilter === 'NEEDS_REASSESSMENT') {
        if (!p.requiresReassessment) return false;
      } else if (statusFilter !== 'ALL' && p.workflowStatus !== statusFilter) {
        return false;
      }
      if (riskFilter !== 'ALL' && p.analysis.risk.riskLevel !== riskFilter) return false;
      if (dateFilter !== 'ALL') {
        const ts = Date.parse(p.updatedAt);
        const maxAgeMs = (dateFilter === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
        if (!Number.isNaN(ts) && now - ts > maxAgeMs) return false;
      }
      if (
        q &&
        !`${p.title} ${p.issueKey} ${p.projectKey} ${p.changeDescription} ${p.changeOwnerName || ''}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'risk') {
        return b.analysis.risk.overallScore - a.analysis.risk.overallScore;
      }
      if (sortBy === 'status') {
        return a.workflowStatus.localeCompare(b.workflowStatus);
      }
      return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    });
  }, [data.passports, dateFilter, projectFilter, riskFilter, search, sortBy, statusFilter]);

  const handleOpenCreateModal = () => {
    setCreateOrigin(currentAnalysis ? 'impact_analysis' : 'jira_issue');
    setCreateIssueKey(currentAnalysis?.rootIssue.key || issues[0]?.key || '');
    setCreateTitle('');
    setCreateDesc('');
    setCreateInitialStatus('IN_REVIEW');
    setCreateChangeId(changeWatchData.changes[0]?.changeId || '');
    setAttachCurrentSimOnCreate(false);
    setCreateError(null);
    setShowCreateModal(true);
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);

    let targetKey = createIssueKey.trim().toUpperCase();
    if (createOrigin === 'change_watch' && createChangeId) {
      const cw = changeWatchData.changes.find((c) => c.changeId === createChangeId);
      if (cw) targetKey = cw.issueKey;
    }
    if (createOrigin === 'what_if_simulation' && currentSimResult) {
      targetKey = currentSimResult.baselineAnalysis.rootIssue.key;
    }

    if (!targetKey) {
      setCreateError('Select or enter a valid Jira issue key.');
      return;
    }

    setIsSubmittingCreate(true);
    try {
      const created = await onCreatePassport({
        sourceOrigin: createOrigin,
        issueKey: targetKey,
        title: createTitle.trim() || undefined,
        changeDescription: createDesc.trim() || undefined,
        initialStatus: createInitialStatus,
        sourceChangeWatchId: createOrigin === 'change_watch' ? createChangeId || undefined : undefined,
        whatIfSimulationResult:
          createOrigin === 'what_if_simulation' || attachCurrentSimOnCreate
            ? pendingCreateDraft?.whatIfSimulationResult || currentSimResult || undefined
            : undefined,
      });
      setShowCreateModal(false);
      onClearPendingCreateDraft?.();
      if (created && created.passportId) {
        onSelectPassport(created.passportId);
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create Change Review Passport.');
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  const runMutation = async (fn: () => Promise<void>) => {
    setDetailError(null);
    setIsMutating(true);
    try {
      await fn();
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setIsMutating(false);
    }
  };

  const handleDownloadJson = (passport: ChangeReviewPassport) => {
    const json = buildDemoPassportJson(passport);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${passport.issueKey.toLowerCase()}-change-review-passport-v${passport.analysisVersion}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenConfluenceModal = async (passport: ChangeReviewPassport) => {
    setDetailError(null);
    setConfluenceModalOpen(true);
    setLoadingConfluence(true);
    setConfluenceConfirmed(false);
    try {
      const res = await onLoadConfluenceContext(passport.passportId);
      setConfluencePreview(res.preview);
      setConfluenceSpaces(res.spaces);
      setConfluenceSpacesError(res.spacesError);
      setConfluenceTitle(res.preview.title);
      setSelectedSpaceId(res.spaces[0]?.id || (mode === 'demo' ? DEMO_CONFLUENCE_SPACES[0].id : ''));
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Unable to prepare Confluence preview.');
      setConfluenceModalOpen(false);
    } finally {
      setLoadingConfluence(false);
    }
  };

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // ============================================================================
  // DETAIL REPORT VIEW
  // ============================================================================
  if (selectedPassport) {
    const activeSnapshot =
      selectedSnapshotVersion !== null
        ? selectedPassport.snapshots.find((s) => s.version === selectedSnapshotVersion)
        : null;
    const displayAnalysis = activeSnapshot?.analysis || selectedPassport.analysis;
    const displayVersion = activeSnapshot?.version ?? selectedPassport.analysisVersion;
    const isViewingHistorical =
      activeSnapshot !== null && displayVersion !== selectedPassport.analysisVersion;
    const canEditSummary =
      selectedPassport.workflowStatus === 'DRAFT' ||
      selectedPassport.workflowStatus === 'CHANGES_REQUESTED';

    const sections: Array<{ id: string; label: string }> = [
      { id: 'section-a', label: 'A. Change Summary' },
      { id: 'section-b', label: 'B. Impact & Dependencies' },
      { id: 'section-c', label: 'C. Risk Breakdown' },
      { id: 'section-d', label: 'D. Evidence Trail' },
      { id: 'section-e', label: 'E. Change Watch History' },
      ...(selectedPassport.attachedWhatIf
        ? [{ id: 'section-whatif', label: 'Hypothetical What-if' }]
        : []),
      { id: 'section-f', label: 'F. Reviewer Decisions' },
      { id: 'section-g', label: 'G. Remediation & Audit' },
    ];

    return (
      <div className="rm-list-stack" style={{ gap: 14 }}>
        {/* Top Action Strip */}
        <div className="rm-card rm-no-print" style={{ padding: '12px 16px' }}>
          <div className="rm-flex-between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => {
                  setSelectedSnapshotVersion(null);
                  setEditingDraft(false);
                  onSelectPassport(null);
                }}
              >
                <ArrowLeft size={14} />
                All Passports
              </button>
              <span className="rm-badge rm-badge-neutral rm-mono">{selectedPassport.issueKey}</span>
              {workflowStatusBadge(selectedPassport.workflowStatus)}
              <span className="rm-badge rm-badge-neutral rm-mono">
                Analysis v{selectedPassport.analysisVersion}
              </span>
              {selectedPassport.mode === 'demo' && (
                <span className="rm-badge rm-badge-primary">DEMO DATA — NOT A LIVE REVIEW</span>
              )}
              {selectedPassport.requiresReassessment && (
                <span className="rm-badge rm-badge-high">
                  <AlertTriangle size={11} />
                  {selectedPassport.lastApprovedVersion
                    ? `Previously approved (v${selectedPassport.lastApprovedVersion}) — Pending reassessment`
                    : 'Reassessment Required'}
                </span>
              )}
            </div>

            <div className="rm-flex-center" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => window.print()}
              >
                <Printer size={13} />
                Print / Save PDF
              </button>
              <button
                type="button"
                className="rm-btn rm-btn-sm"
                onClick={() => handleDownloadJson(selectedPassport)}
              >
                <Download size={13} />
                Export JSON
              </button>
              <button
                type="button"
                className="rm-btn rm-btn-primary rm-btn-sm"
                onClick={() => void handleOpenConfluenceModal(selectedPassport)}
              >
                <Send size={13} />
                Publish to Confluence
              </button>
            </div>
          </div>
        </div>

        {(detailError || error) && (
          <div className="rm-alert rm-alert-error rm-no-print">{detailError || error}</div>
        )}

        {selectedPassport.requiresReassessment && (
          <div className="rm-alert rm-alert-warn rm-no-print" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', flex: 1 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Change Watch Reassessment Triggered:</strong>{' '}
                {selectedPassport.reassessmentReason || 'Material change detected after last assessment.'}
                {selectedPassport.lastApprovedVersion && (
                  <div style={{ fontSize: 12, marginTop: 3 }}>
                    Prior approval on v{selectedPassport.lastApprovedVersion} remains preserved in version history; formal re-approval is blocked until reassessment runs.
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              className="rm-btn rm-btn-primary rm-btn-sm"
              disabled={isMutating}
              onClick={() => void runMutation(() => onReassessPassport(selectedPassport.passportId))}
            >
              <RefreshCw size={13} />
              Reassess Impact Now
            </button>
          </div>
        )}

        {isViewingHistorical && (
          <div className="rm-alert rm-alert-info rm-no-print" style={{ justifyContent: 'space-between' }}>
            <span>
              Viewing historical snapshot <strong>v{displayVersion}</strong> captured on{' '}
              {formatDate(activeSnapshot?.capturedAt)} ({activeSnapshot?.reason}).
            </span>
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              onClick={() => setSelectedSnapshotVersion(null)}
            >
              Return to Latest (v{selectedPassport.analysisVersion})
            </button>
          </div>
        )}

        <div className="rm-passport-layout">
          {/* LEFT COLUMN — Section Navigation & Snapshot Switcher */}
          <aside className="rm-passport-left-col rm-passport-sticky">
            <div className="rm-card" style={{ marginBottom: 12 }}>
              <div className="rm-card-header" style={{ marginBottom: 8 }}>
                <h3 className="rm-card-title">Report Sections</h3>
              </div>
              <nav className="rm-passport-section-nav" aria-label="Passport sections">
                {sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    className={`rm-passport-nav-btn ${activeSection === sec.id ? 'active' : ''}`}
                    onClick={() => scrollToSection(sec.id)}
                  >
                    <span>{sec.label}</span>
                  </button>
                ))}
              </nav>
            </div>

            <div className="rm-card">
              <div className="rm-card-header" style={{ marginBottom: 8 }}>
                <h3 className="rm-card-title">Version Snapshots</h3>
                <span className="rm-badge rm-badge-neutral">{selectedPassport.snapshots.length}</span>
              </div>
              <div className="rm-list-stack" style={{ gap: 6 }}>
                {selectedPassport.snapshots.map((snap) => {
                  const isActive = displayVersion === snap.version;
                  return (
                    <button
                      key={snap.version}
                      type="button"
                      className={`rm-passport-nav-btn ${isActive ? 'active' : ''}`}
                      style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
                      onClick={() =>
                        setSelectedSnapshotVersion(
                          snap.version === selectedPassport.analysisVersion ? null : snap.version
                        )
                      }
                    >
                      <div className="rm-flex-between" style={{ width: '100%' }}>
                        <span className="rm-mono">v{snap.version}</span>
                        <span style={{ fontSize: 11 }}>{snap.analysis.risk.overallScore}/100</span>
                      </div>
                      <span className="rm-muted" style={{ fontSize: 11, fontWeight: 400 }}>
                        {formatDate(snap.capturedAt)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* CENTER COLUMN — Evidence-Backed Review Document */}
          <div className="rm-passport-doc">
            {/* Section A */}
            <section id="section-a" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header" style={{ marginBottom: 12 }}>
                <div>
                  <div className="rm-section-kicker">
                    SECTION A · CHANGE SUMMARY · <span className="rm-mono">{selectedPassport.passportId}</span>
                  </div>
                  <h2 className="rm-doc-title">
                    {selectedPassport.title}
                  </h2>
                </div>
                {canEditSummary && !editingDraft && (
                  <button
                    type="button"
                    className="rm-btn rm-btn-sm rm-no-print"
                    onClick={() => {
                      setDraftTitle(selectedPassport.title);
                      setDraftDescription(selectedPassport.changeDescription);
                      setEditingDraft(true);
                    }}
                  >
                    Edit Summary
                  </button>
                )}
              </div>

              {editingDraft ? (
                <div className="rm-list-stack" style={{ gap: 10, marginBottom: 14 }}>
                  <div>
                    <label className="rm-label">Passport Title</label>
                    <input
                      className="rm-input"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="rm-label">Change Description & Scope</label>
                    <textarea
                      className="rm-textarea"
                      rows={4}
                      value={draftDescription}
                      onChange={(e) => setDraftDescription(e.target.value)}
                    />
                  </div>
                  <div className="rm-flex-center">
                    <button
                      type="button"
                      className="rm-btn rm-btn-primary rm-btn-sm"
                      disabled={isMutating}
                      onClick={() =>
                        void runMutation(async () => {
                          await onUpdateDraft({
                            passportId: selectedPassport.passportId,
                            title: draftTitle,
                            changeDescription: draftDescription,
                          });
                          setEditingDraft(false);
                        })
                      }
                    >
                      Save Summary
                    </button>
                    <button
                      type="button"
                      className="rm-btn rm-btn-sm"
                      onClick={() => setEditingDraft(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="rm-doc-prose" style={{ marginBottom: 18 }}>
                  {selectedPassport.changeDescription}
                </p>
              )}

              <div className="rm-grid-2" style={{ gap: 10, marginBottom: 14 }}>
                <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Source Issue & Project</div>
                  <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong className="rm-mono">{selectedPassport.issueKey}</strong>
                    <span>· {selectedPassport.projectName} ({selectedPassport.projectKey})</span>
                    {selectedPassport.issueUrl && (
                      <button
                        type="button"
                        className="rm-btn rm-btn-ghost rm-btn-sm"
                        style={{ padding: '2px 6px' }}
                        onClick={() => openAtlassianUrl(selectedPassport.issueUrl, selectedPassport.issueKey)}
                      >
                        <ExternalLink size={12} />
                        Open Jira
                      </button>
                    )}
                  </div>
                  <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                    Created from: {originLabel(selectedPassport.sourceOrigin)} · Updated {formatDate(selectedPassport.updatedAt)}
                  </div>
                </div>

                <div className="rm-card-compact" style={{ background: 'var(--rm-surface-subtle)' }}>
                  <div className="rm-muted" style={{ fontSize: 11 }}>Ownership & Author</div>
                  <div style={{ marginTop: 4, fontSize: 12.5 }}>
                    <div>
                      <strong>Owner:</strong> {selectedPassport.changeOwnerName || 'Unassigned'}
                    </div>
                    <div style={{ marginTop: 2 }}>
                      <strong>Author:</strong> {selectedPassport.authorDisplayName || 'Unknown author'}{' '}
                      <span className="rm-muted" style={{ fontSize: 11 }}>
                        ({selectedPassport.authorVerifiedIdentity ? 'Verified identity' : 'Unverified identity'})
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rm-grid-2" style={{ gap: 10 }}>
                <div className="rm-card-compact">
                  <div className="rm-muted" style={{ fontSize: 11, fontWeight: 600 }}>What is affected?</div>
                  <div style={{ fontSize: 12.5, marginTop: 4 }}>{displayAnalysis.fourQuestions.whatAffected}</div>
                </div>
                <div className="rm-card-compact">
                  <div className="rm-muted" style={{ fontSize: 11, fontWeight: 600 }}>Why is this important?</div>
                  <div style={{ fontSize: 12.5, marginTop: 4 }}>{displayAnalysis.fourQuestions.whyAffected}</div>
                </div>
              </div>
            </section>

            {/* Section B */}
            <section id="section-b" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION B</div>
                  <h3 className="rm-doc-heading">Impact &amp; Dependency Scope</h3>
                </div>
                <div className="rm-flex-center">
                  <span className="rm-badge rm-badge-neutral">{displayAnalysis.stats.directCount} Direct</span>
                  <span className="rm-badge rm-badge-neutral">{displayAnalysis.stats.indirectCount} Indirect</span>
                  <span className="rm-badge rm-badge-neutral">{displayAnalysis.stats.inferredCount} Inferred</span>
                  <span className="rm-badge rm-badge-primary">{displayAnalysis.teams.length} Teams</span>
                </div>
              </div>

              {displayAnalysis.nodes.filter((n) => n.id !== `issue:${selectedPassport.issueKey}`).length === 0 ? (
                <div className="rm-alert rm-alert-info">
                  No downstream dependency nodes were found for {selectedPassport.issueKey} in v{displayVersion}.
                </div>
              ) : (
                <div className="rm-table-wrap" style={{ marginBottom: 14 }}>
                  <table className="rm-table">
                    <thead>
                      <tr>
                        <th>Entity</th>
                        <th>Type</th>
                        <th>Tier</th>
                        <th>Source</th>
                        <th>Owner</th>
                        <th>Risk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayAnalysis.nodes
                        .filter((n) => n.id !== `issue:${selectedPassport.issueKey}`)
                        .map((node) => (
                          <tr key={node.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{node.label}</div>
                              <div className="rm-muted" style={{ fontSize: 11.5 }}>{node.relationshipToRoot}</div>
                            </td>
                            <td className="rm-mono" style={{ fontSize: 11.5 }}>{node.entityType}</td>
                            <td><TierBadge tier={node.tier} verified={node.verified} /></td>
                            <td><SourceBadge source={node.sourceSystem} /></td>
                            <td>{node.ownerName || 'Unassigned'}</td>
                            <td><RiskBadge level={node.riskLevel} score={node.riskScore} /></td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>Affected Teams</h4>
              {displayAnalysis.teams.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>No affected teams surfaced in current evidence.</div>
              ) : (
                <div className="rm-table-wrap">
                  <table className="rm-table">
                    <thead>
                      <tr>
                        <th>Team</th>
                        <th>Lead</th>
                        <th>Verification</th>
                        <th>Impacted Nodes</th>
                        <th>Why Affected</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayAnalysis.teams.map((team) => (
                        <tr key={team.id}>
                          <td style={{ fontWeight: 600 }}>{team.name}</td>
                          <td>{team.leadName || 'Not specified'}</td>
                          <td>
                            <span className={`rm-badge ${team.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                              {team.verified ? 'Verified' : 'Inferred'}
                            </span>
                          </td>
                          <td className="rm-mono">{team.impactedNodeCount}</td>
                          <td style={{ fontSize: 12 }}>{team.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Section C */}
            <section id="section-c" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION C</div>
                  <h3 className="rm-doc-heading">Risk Breakdown</h3>
                </div>
                <div className="rm-flex-center">
                  <RiskBadge level={displayAnalysis.risk.riskLevel} score={displayAnalysis.risk.overallScore} />
                  <ConfidenceBadge
                    level={displayAnalysis.risk.confidenceLevel}
                    score={displayAnalysis.risk.confidenceScore}
                  />
                </div>
              </div>

              <div style={{ marginBottom: 14 }}>
                <RiskMeter risk={displayAnalysis.risk} />
              </div>

              <div className="rm-table-wrap" style={{ marginBottom: 10 }}>
                <table className="rm-table">
                  <thead>
                    <tr>
                      <th>Factor</th>
                      <th>Raw</th>
                      <th>Weight</th>
                      <th>Contribution</th>
                      <th>Explanation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayAnalysis.risk.factors.map((f) => (
                      <tr key={f.id}>
                        <td style={{ fontWeight: 600 }}>{f.name}</td>
                        <td className="rm-mono">{f.dataAvailable ? `${f.rawScore}/100` : 'Unavailable'}</td>
                        <td className="rm-mono">{Math.round(f.weight)}%</td>
                        <td className="rm-mono">{f.weightedContribution}</td>
                        <td style={{ fontSize: 12 }}>{f.explanation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {displayAnalysis.risk.missingEvidenceNotes.length > 0 && (
                <div className="rm-alert rm-alert-warn" style={{ marginBottom: 8 }}>
                  <div>
                    <strong>Missing / Unavailable Evidence:</strong>{' '}
                    {displayAnalysis.risk.missingEvidenceNotes.join(' · ')}
                  </div>
                </div>
              )}
              <div className="rm-muted" style={{ fontSize: 11.5 }}>
                {displayAnalysis.risk.classificationNotice}
              </div>
            </section>

            {/* Section D */}
            <section id="section-d" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION D</div>
                  <h3 className="rm-doc-heading">Evidence Trail</h3>
                </div>
                <span className="rm-badge rm-badge-neutral">{displayAnalysis.evidence.length} sources</span>
              </div>

              {displayAnalysis.evidence.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>No supporting evidence records attached.</div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {displayAnalysis.evidence.map((ev) => (
                    <div key={ev.id} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 4, flexWrap: 'wrap' }}>
                        <div className="rm-flex-center">
                          <SourceBadge source={ev.sourceSystem} />
                          <span className={`rm-badge ${ev.verified ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                            {ev.verified ? 'Verified' : 'Inferred'}
                          </span>
                          <strong style={{ fontSize: 13 }}>{ev.title}</strong>
                        </div>
                        <div className="rm-flex-center">
                          {ev.timestamp && (
                            <span className="rm-muted" style={{ fontSize: 11 }}>{formatDate(ev.timestamp)}</span>
                          )}
                          {ev.url && (
                            <button
                              type="button"
                              className="rm-btn rm-btn-ghost rm-btn-sm"
                              onClick={() => openAtlassianUrl(ev.url, ev.sourceKey)}
                            >
                              <ExternalLink size={12} />
                              Source
                            </button>
                          )}
                        </div>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--rm-text-secondary)' }}>{ev.summary}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Section E */}
            <section id="section-e" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION E</div>
                  <h3 className="rm-doc-heading">Change Watch History</h3>
                </div>
                {mode === 'demo' && onSimulateDemoChangeWatchOnPassport && (
                  <button
                    type="button"
                    className="rm-btn rm-btn-sm rm-no-print"
                    onClick={() => onSimulateDemoChangeWatchOnPassport(selectedPassport.issueKey)}
                  >
                    <Radar size={13} />
                    Simulate Material Change Event
                  </button>
                )}
              </div>

              {selectedPassport.changeWatchEvents.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No Jira Change Watch events have been recorded against this passport yet.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {selectedPassport.changeWatchEvents.map((cw) => (
                    <div key={cw.changeId} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 4, flexWrap: 'wrap' }}>
                        <div className="rm-flex-center">
                          <span className="rm-badge rm-badge-primary rm-mono">{cw.eventType}</span>
                          <span className="rm-badge rm-badge-neutral">{cw.impactStatus}</span>
                          {cw.comparison?.riskDelta !== undefined && cw.comparison.riskDelta !== 0 && (
                            <span
                              className={`rm-badge ${cw.comparison.riskDelta > 0 ? 'rm-badge-critical' : 'rm-badge-low'}`}
                            >
                              {cw.comparison.riskDelta > 0 ? `+${cw.comparison.riskDelta}` : cw.comparison.riskDelta} pts
                            </span>
                          )}
                        </div>
                        <span className="rm-muted" style={{ fontSize: 11.5 }}>{formatDate(cw.detectedAt)}</span>
                      </div>
                      <div style={{ fontSize: 12.5 }}>
                        Changed fields:{' '}
                        {cw.changedFields.length > 0
                          ? cw.changedFields
                              .map((f) => `${f.field}${f.previousValue || f.newValue ? ` (${f.previousValue ?? '—'} → ${f.newValue ?? '—'})` : ''}`)
                              .join('; ')
                          : 'Issue metadata updated'}
                      </div>
                      {(cw.comparison?.newlyDetectedDependencies.length ?? 0) > 0 && (
                        <div className="rm-muted" style={{ fontSize: 12, marginTop: 3 }}>
                          Newly detected dependencies: {cw.comparison!.newlyDetectedDependencies.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Optional Hypothetical What-if Section */}
            {selectedPassport.attachedWhatIf && (
              <section id="section-whatif" className="rm-passport-section rm-reading-surface">
                <div className="rm-card-header">
                  <div>
                    <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>
                      HYPOTHETICAL SCENARIO ATTACHMENT
                    </div>
                    <h3 className="rm-card-title">{selectedPassport.attachedWhatIf.scenarioName}</h3>
                  </div>
                  <span className="rm-badge rm-badge-hypothetical">HYPOTHETICAL SIMULATION</span>
                </div>

                <div className="rm-alert rm-alert-info" style={{ marginBottom: 12 }}>
                  <FlaskConical size={16} style={{ flexShrink: 0 }} />
                  <div>{selectedPassport.attachedWhatIf.notice}</div>
                </div>

                <div className="rm-grid-3" style={{ gap: 10 }}>
                  <div className="rm-card-compact">
                    <div className="rm-muted" style={{ fontSize: 11 }}>Baseline Risk</div>
                    <strong style={{ fontSize: 16 }}>
                      {selectedPassport.attachedWhatIf.simulationResult.comparison.baselineScore}/100
                    </strong>
                  </div>
                  <div className="rm-card-compact">
                    <div className="rm-muted" style={{ fontSize: 11 }}>Projected Risk</div>
                    <strong style={{ fontSize: 16 }}>
                      {selectedPassport.attachedWhatIf.simulationResult.comparison.simulatedScore}/100
                    </strong>
                  </div>
                  <div className="rm-card-compact">
                    <div className="rm-muted" style={{ fontSize: 11 }}>Projected Delta</div>
                    <strong style={{ fontSize: 16 }}>
                      {selectedPassport.attachedWhatIf.simulationResult.comparison.riskDelta >= 0 ? '+' : ''}
                      {selectedPassport.attachedWhatIf.simulationResult.comparison.riskDelta} pts
                    </strong>
                  </div>
                </div>
              </section>
            )}

            {/* Section F */}
            <section id="section-f" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION F</div>
                  <h3 className="rm-doc-heading">Reviewer Decisions &amp; Sign-off</h3>
                </div>
                <span className="rm-badge rm-badge-neutral">{selectedPassport.decisions.length} recorded</span>
              </div>

              <div className="rm-alert rm-alert-info" style={{ marginBottom: 12, fontSize: 12 }}>
                Engineering review decisions recorded here are tracked inside RippleMap and do not replace external corporate governance systems.
              </div>

              {selectedPassport.decisions.length === 0 ? (
                <div className="rm-muted" style={{ fontSize: 12.5 }}>
                  No reviewer decisions recorded yet. Assign reviewers or submit a decision from the right panel.
                </div>
              ) : (
                <div className="rm-list-stack" style={{ gap: 10 }}>
                  {selectedPassport.decisions.map((dec) => (
                    <div key={dec.decisionId} className="rm-card-compact">
                      <div className="rm-flex-between" style={{ marginBottom: 6, flexWrap: 'wrap' }}>
                        <div className="rm-flex-center">
                          <strong>{dec.reviewerDisplayName}</strong>
                          {!dec.verifiedIdentity && (
                            <span className="rm-badge rm-badge-medium">Unverified identity</span>
                          )}
                          {decisionBadge(dec.decision)}
                          <span className="rm-badge rm-badge-neutral rm-mono">v{dec.analysisVersion}</span>
                        </div>
                        <span className="rm-muted" style={{ fontSize: 11.5 }}>{formatDate(dec.decidedAt)}</span>
                      </div>
                      <p style={{ margin: '0 0 6px', fontSize: 13 }}>{dec.comment}</p>
                      {dec.outstandingConcerns.length > 0 && (
                        <div style={{ fontSize: 12, color: 'var(--rm-warning)' }}>
                          <strong>Outstanding concerns:</strong> {dec.outstandingConcerns.join(' · ')}
                        </div>
                      )}
                      {dec.evidenceRefs.length > 0 && (
                        <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 4 }}>
                          Evidence referenced: {dec.evidenceRefs.join(', ')}
                        </div>
                      )}
                      <div className="rm-muted" style={{ fontSize: 11, marginTop: 4 }}>{dec.decisionNotice}</div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Section G */}
            <section id="section-g" className="rm-passport-section rm-reading-surface">
              <div className="rm-card-header">
                <div>
                  <div className="rm-muted rm-mono" style={{ fontSize: 11 }}>SECTION G</div>
                  <h3 className="rm-doc-heading">Remediation Actions &amp; Audit Trail</h3>
                </div>
              </div>

              <div className="rm-list-stack" style={{ gap: 8, marginBottom: 18 }}>
                {displayAnalysis.recommendations.map((rec) => (
                  <div key={rec.id} className="rm-card-compact">
                    <div className="rm-flex-between" style={{ gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ flex: 1 }}>
                        <div className="rm-flex-center" style={{ marginBottom: 3 }}>
                          <span className="rm-badge rm-badge-high">{rec.priority}</span>
                          <strong style={{ fontSize: 13 }}>{rec.title}</strong>
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--rm-text-secondary)' }}>{rec.explanation}</div>
                        <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                          Next step: {rec.suggestedNextStep}
                        </div>
                      </div>
                      <div className="rm-no-print">
                        {rec.executedIssueKey ? (
                          <button
                            type="button"
                            className="rm-btn rm-btn-sm"
                            onClick={() => openAtlassianUrl(rec.executedIssueUrl, rec.executedIssueKey)}
                          >
                            <CheckCircle2 size={13} />
                            {rec.executedIssueKey}
                          </button>
                        ) : (
                          rec.canCreateJiraTask && (
                            <button
                              type="button"
                              className="rm-btn rm-btn-sm"
                              onClick={() => onRequestCreateTask(rec, selectedPassport.passportId)}
                            >
                              <PlusCircle size={13} />
                              Create Jira Task
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600 }}>Immutable Audit History</h4>
              <div className="rm-list-stack" style={{ gap: 6 }}>
                {selectedPassport.auditHistory.map((evt) => (
                  <div
                    key={evt.eventId}
                    className="rm-card-compact"
                    style={{ background: 'var(--rm-surface-subtle)', padding: '8px 10px' }}
                  >
                    <div className="rm-flex-between" style={{ fontSize: 11.5 }}>
                      <span>
                        <strong>{evt.actorDisplayName || 'Unknown user'}</strong> ·{' '}
                        <span className="rm-mono">{evt.action}</span>{' '}
                        {evt.previousState ? `(${evt.previousState} → ${evt.newState})` : `(${evt.newState})`}
                      </span>
                      <span className="rm-muted">{formatDate(evt.timestamp)}</span>
                    </div>
                    <div style={{ fontSize: 12, marginTop: 2, color: 'var(--rm-text-secondary)' }}>
                      {evt.comment}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN — Workflow, Reviewers, Decisions, Confluence Status */}
          <aside className="rm-passport-right-col rm-passport-sticky rm-no-print">
            <div className="rm-list-stack" style={{ gap: 12 }}>
              {/* Workflow Status & Controls */}
              <div className="rm-card">
                <div className="rm-card-header" style={{ marginBottom: 10 }}>
                  <h3 className="rm-card-title">Review Workflow</h3>
                  {workflowStatusBadge(selectedPassport.workflowStatus)}
                </div>

                <div className="rm-list-stack" style={{ gap: 8 }}>
                  {(selectedPassport.workflowStatus === 'DRAFT' ||
                    selectedPassport.workflowStatus === 'CHANGES_REQUESTED') && (
                    <button
                      type="button"
                      className="rm-btn rm-btn-primary"
                      disabled={isMutating}
                      onClick={() =>
                        void runMutation(() =>
                          onTransitionStatus({
                            passportId: selectedPassport.passportId,
                            nextStatus: 'IN_REVIEW',
                            comment: 'Submitted Change Review Passport for reviewer evaluation.',
                          })
                        )
                      }
                    >
                      Submit for Review
                    </button>
                  )}

                  {selectedPassport.workflowStatus === 'APPROVED' && (
                    <button
                      type="button"
                      className="rm-btn rm-btn-primary"
                      disabled={isMutating || selectedPassport.requiresReassessment}
                      onClick={() =>
                        void runMutation(() =>
                          onTransitionStatus({
                            passportId: selectedPassport.passportId,
                            nextStatus: 'VERIFIED',
                            comment: 'Verified post-approval rollout evidence and remediation alignment.',
                          })
                        )
                      }
                    >
                      <CheckCircle2 size={14} />
                      Mark Verified
                    </button>
                  )}

                  {(selectedPassport.workflowStatus === 'APPROVED' ||
                    selectedPassport.workflowStatus === 'VERIFIED' ||
                    selectedPassport.workflowStatus === 'CHANGES_REQUESTED') && (
                    <button
                      type="button"
                      className="rm-btn"
                      disabled={isMutating}
                      onClick={() => {
                        setReopenReason('');
                        setReopenModalOpen(true);
                      }}
                    >
                      <RotateCcw size={14} />
                      Reopen Review
                    </button>
                  )}

                  <button
                    type="button"
                    className="rm-btn"
                    disabled={isMutating}
                    onClick={() =>
                      void runMutation(() => onReassessPassport(selectedPassport.passportId))
                    }
                  >
                    <RefreshCw size={14} />
                    Reassess Impact (Create v{selectedPassport.analysisVersion + 1})
                  </button>

                  {currentSimResult && (
                    <button
                      type="button"
                      className="rm-btn"
                      disabled={isMutating}
                      onClick={() =>
                        void runMutation(() =>
                          onAttachWhatIf({
                            passportId: selectedPassport.passportId,
                            simulationResult: currentSimResult,
                          })
                        )
                      }
                    >
                      <FlaskConical size={14} />
                      {selectedPassport.attachedWhatIf
                        ? 'Update Attached What-if Scenario'
                        : 'Attach Current What-if Scenario'}
                    </button>
                  )}
                </div>
              </div>

              {/* Record Decision Card */}
              <div className="rm-card">
                <div className="rm-card-header" style={{ marginBottom: 8 }}>
                  <h3 className="rm-card-title">Record Decision</h3>
                </div>
                <div className="rm-list-stack" style={{ gap: 7 }}>
                  <button
                    type="button"
                    className="rm-btn rm-btn-primary"
                    disabled={
                      isMutating ||
                      selectedPassport.workflowStatus !== 'IN_REVIEW' ||
                      selectedPassport.requiresReassessment
                    }
                    onClick={() => {
                      setDecisionChoice('approved');
                      setDecisionComment('');
                      setDecisionConcernsText('');
                      setSelectedEvidenceIds([]);
                      setDecisionModalOpen(true);
                    }}
                  >
                    <CheckCircle2 size={14} />
                    Approve Change
                  </button>
                  <button
                    type="button"
                    className="rm-btn"
                    disabled={isMutating || selectedPassport.workflowStatus !== 'IN_REVIEW'}
                    onClick={() => {
                      setDecisionChoice('changes_requested');
                      setDecisionComment('');
                      setDecisionConcernsText('');
                      setSelectedEvidenceIds([]);
                      setDecisionModalOpen(true);
                    }}
                  >
                    <ShieldAlert size={14} />
                    Request Changes
                  </button>
                  <button
                    type="button"
                    className="rm-btn"
                    disabled={isMutating}
                    onClick={() => {
                      setDecisionChoice('commented');
                      setDecisionComment('');
                      setDecisionConcernsText('');
                      setSelectedEvidenceIds([]);
                      setDecisionModalOpen(true);
                    }}
                  >
                    <MessageSquare size={14} />
                    Add Review Comment
                  </button>
                  {selectedPassport.workflowStatus !== 'IN_REVIEW' && (
                    <div className="rm-muted" style={{ fontSize: 11.5 }}>
                      Formal Approve / Request Changes actions require status IN_REVIEW.
                    </div>
                  )}
                  {selectedPassport.requiresReassessment && (
                    <div style={{ fontSize: 11.5, color: 'var(--rm-warning)' }}>
                      Approval is paused until Change Watch reassessment completes.
                    </div>
                  )}
                </div>
              </div>

              {/* Assigned Reviewers Card */}
              <div className="rm-card">
                <div className="rm-card-header" style={{ marginBottom: 8 }}>
                  <h3 className="rm-card-title">Assigned Reviewers</h3>
                  <span className="rm-badge rm-badge-neutral">{selectedPassport.reviewers.length}</span>
                </div>

                {selectedPassport.reviewers.length === 0 ? (
                  <div className="rm-muted" style={{ fontSize: 12, marginBottom: 10 }}>
                    No reviewers assigned yet.
                  </div>
                ) : (
                  <div className="rm-list-stack" style={{ gap: 6, marginBottom: 12 }}>
                    {selectedPassport.reviewers.map((rev) => (
                      <div key={rev.accountId} className="rm-card-compact" style={{ padding: '7px 9px' }}>
                        <div className="rm-flex-between">
                          <strong style={{ fontSize: 12.5 }}>{rev.displayName}</strong>
                          <span className={`rm-badge ${rev.verifiedIdentity ? 'rm-badge-low' : 'rm-badge-medium'}`}>
                            {rev.verifiedIdentity ? 'Verified' : 'Unverified'}
                          </span>
                        </div>
                        <div className="rm-muted" style={{ fontSize: 11 }}>
                          {rev.role || 'Reviewer'}
                        </div>
                        {rev.identityNote && (
                          <div className="rm-muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                            {rev.identityNote}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <form
                  className="rm-list-stack"
                  style={{ gap: 7 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reviewerAccountInput.trim()) return;
                    void runMutation(async () => {
                      await onAssignReviewer({
                        passportId: selectedPassport.passportId,
                        accountId: reviewerAccountInput.trim(),
                        displayName: reviewerDisplayInput.trim() || undefined,
                        role: reviewerRoleInput.trim() || undefined,
                      });
                      setReviewerAccountInput('');
                      setReviewerDisplayInput('');
                      setReviewerRoleInput('');
                    });
                  }}
                >
                  <input
                    className="rm-input"
                    placeholder="Atlassian accountId (e.g. 5f8a...)"
                    value={reviewerAccountInput}
                    onChange={(e) => setReviewerAccountInput(e.target.value)}
                  />
                  {mode === 'demo' && (
                    <input
                      className="rm-input"
                      placeholder="Reviewer name (Demo sample)"
                      value={reviewerDisplayInput}
                      onChange={(e) => setReviewerDisplayInput(e.target.value)}
                    />
                  )}
                  <input
                    className="rm-input"
                    placeholder="Role (e.g. Security Lead)"
                    value={reviewerRoleInput}
                    onChange={(e) => setReviewerRoleInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="rm-btn rm-btn-sm"
                    disabled={isMutating || !reviewerAccountInput.trim()}
                  >
                    <UserPlus size={13} />
                    Assign Reviewer
                  </button>
                </form>
              </div>

              {/* Confluence Publication Status Card */}
              <div className="rm-card">
                <div className="rm-card-header" style={{ marginBottom: 8 }}>
                  <h3 className="rm-card-title">Confluence Export</h3>
                </div>
                {selectedPassport.confluencePublication.status === 'published' ? (
                  <div className="rm-list-stack" style={{ gap: 6 }}>
                    <div className="rm-badge rm-badge-low" style={{ alignSelf: 'flex-start' }}>
                      Published to {selectedPassport.confluencePublication.spaceKey || selectedPassport.confluencePublication.spaceId}
                    </div>
                    <div style={{ fontSize: 12 }}>
                      {selectedPassport.confluencePublication.pageTitle}
                    </div>
                    <div className="rm-muted" style={{ fontSize: 11 }}>
                      Published {formatDate(selectedPassport.confluencePublication.publishedAt)}
                    </div>
                    {selectedPassport.confluencePublication.pageUrl && (
                      <button
                        type="button"
                        className="rm-btn rm-btn-sm"
                        onClick={() => openAtlassianUrl(selectedPassport.confluencePublication.pageUrl)}
                      >
                        <ExternalLink size={13} />
                        Open Confluence Page
                      </button>
                    )}
                  </div>
                ) : selectedPassport.confluencePublication.status === 'scope_missing' ? (
                  <div className="rm-list-stack" style={{ gap: 6 }}>
                    <div className="rm-badge rm-badge-high" style={{ alignSelf: 'flex-start' }}>
                      Confluence Write Scope Required
                    </div>
                    <div style={{ fontSize: 12 }}>
                      {selectedPassport.confluencePublication.errorMessage}
                    </div>
                    <div className="rm-muted" style={{ fontSize: 11.5 }}>
                      {selectedPassport.confluencePublication.remediationNote}
                    </div>
                  </div>
                ) : selectedPassport.confluencePublication.status === 'failed' ? (
                  <div className="rm-alert rm-alert-error" style={{ fontSize: 12 }}>
                    {selectedPassport.confluencePublication.errorMessage}
                  </div>
                ) : (
                  <div className="rm-muted" style={{ fontSize: 12, marginBottom: 8 }}>
                    Not yet published to Confluence. Preview formatted XHTML or use Print / PDF & JSON export anytime.
                  </div>
                )}

                <button
                  type="button"
                  className="rm-btn rm-btn-sm"
                  style={{ marginTop: 8, width: '100%' }}
                  onClick={() => void handleOpenConfluenceModal(selectedPassport)}
                >
                  <FileText size={13} />
                  Preview & Publish to Confluence
                </button>
              </div>
            </div>
          </aside>
        </div>

        {/* Decision Modal */}
        {decisionModalOpen && (
          <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Record Review Decision">
            <div className="rm-modal">
              <div className="rm-flex-between" style={{ marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>
                  {decisionChoice === 'approved'
                    ? 'Approve Change Review Passport'
                    : decisionChoice === 'changes_requested'
                      ? 'Request Changes on Passport'
                      : 'Add Review Comment'}
                </h3>
                <button
                  type="button"
                  className="rm-btn rm-btn-ghost rm-btn-sm"
                  onClick={() => setDecisionModalOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>

              <div className="rm-alert rm-alert-info" style={{ marginBottom: 12, fontSize: 12 }}>
                Applies to analysis <strong>v{selectedPassport.analysisVersion}</strong>. Recorded under your current workspace account.
              </div>

              <div className="rm-list-stack" style={{ gap: 10 }}>
                <div>
                  <label className="rm-label">Rationale & Decision Notes (Required)</label>
                  <textarea
                    className="rm-textarea"
                    rows={4}
                    placeholder="Cite evidence verified, rollout assumptions, or conditions for release..."
                    value={decisionComment}
                    onChange={(e) => setDecisionComment(e.target.value)}
                  />
                </div>

                <div>
                  <label className="rm-label">Outstanding Concerns (Optional, one per line)</label>
                  <textarea
                    className="rm-textarea"
                    rows={2}
                    placeholder="e.g. Confirm canary rollout metrics on CHK-218"
                    value={decisionConcernsText}
                    onChange={(e) => setDecisionConcernsText(e.target.value)}
                  />
                </div>

                {selectedPassport.analysis.evidence.length > 0 && (
                  <div>
                    <label className="rm-label">Referenced Evidence Sources</label>
                    <div style={{ maxHeight: 120, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {selectedPassport.analysis.evidence.map((ev) => (
                        <label key={ev.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                          <input
                            type="checkbox"
                            checked={selectedEvidenceIds.includes(ev.id)}
                            onChange={(e) => {
                              setSelectedEvidenceIds((prev) =>
                                e.target.checked ? [...prev, ev.id] : prev.filter((id) => id !== ev.id)
                              );
                            }}
                          />
                          <span>{ev.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rm-flex-between" style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="rm-btn"
                    onClick={() => setDecisionModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="rm-btn rm-btn-primary"
                    disabled={isMutating || !decisionComment.trim()}
                    onClick={() =>
                      void runMutation(async () => {
                        await onRecordDecision({
                          passportId: selectedPassport.passportId,
                          decision: decisionChoice,
                          comment: decisionComment.trim(),
                          evidenceRefs: selectedEvidenceIds,
                          outstandingConcerns: decisionConcernsText
                            .split('\n')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        });
                        setDecisionModalOpen(false);
                      })
                    }
                  >
                    Submit Decision
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Reopen Modal */}
        {reopenModalOpen && (
          <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Reopen Change Review">
            <div className="rm-modal">
              <div className="rm-flex-between" style={{ marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Reopen Change Review</h3>
                <button
                  type="button"
                  className="rm-btn rm-btn-ghost rm-btn-sm"
                  onClick={() => setReopenModalOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>
              <p className="rm-muted" style={{ fontSize: 12.5, marginTop: 0 }}>
                Reopening transitions this passport back to <strong>IN_REVIEW</strong> while preserving all previous approvals and snapshots in the audit history.
              </p>
              <label className="rm-label">Reason for Reopening (Required)</label>
              <textarea
                className="rm-textarea"
                rows={3}
                placeholder="Explain why a new review cycle is needed..."
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
              />
              <div className="rm-flex-between" style={{ marginTop: 14 }}>
                <button type="button" className="rm-btn" onClick={() => setReopenModalOpen(false)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn-primary"
                  disabled={isMutating || !reopenReason.trim()}
                  onClick={() =>
                    void runMutation(async () => {
                      await onReopenPassport({
                        passportId: selectedPassport.passportId,
                        reason: reopenReason.trim(),
                      });
                      setReopenModalOpen(false);
                    })
                  }
                >
                  Reopen Review
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Confluence Preview & Publish Modal */}
        {confluenceModalOpen && (
          <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Publish Passport to Confluence">
            <div className="rm-modal" style={{ maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}>
              <div className="rm-flex-between" style={{ marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Export & Publish to Confluence</h3>
                <button
                  type="button"
                  className="rm-btn rm-btn-ghost rm-btn-sm"
                  onClick={() => setConfluenceModalOpen(false)}
                >
                  <X size={15} />
                </button>
              </div>

              {loadingConfluence ? (
                <div className="rm-skeleton" style={{ height: 140 }} />
              ) : (
                <div className="rm-list-stack" style={{ gap: 12 }}>
                  {confluencePreview && !confluencePreview.readiness.scopeConfiguredInManifest && (
                    <div className="rm-alert rm-alert-warn" style={{ flexDirection: 'column', gap: 6 }}>
                      <div>
                        <strong>Confluence Write Permission Notice:</strong>{' '}
                        {confluencePreview.readiness.redeploymentNotice}
                      </div>
                      <pre
                        className="rm-mono"
                        style={{
                          margin: 0,
                          padding: 10,
                          background: 'var(--rm-surface)',
                          border: '1px solid var(--rm-border)',
                          color: 'var(--rm-text)',
                          borderRadius: 6,
                          fontSize: 11.5,
                          overflowX: 'auto',
                        }}
                      >
                        {confluencePreview.readiness.manifestYamlSnippet}
                      </pre>
                    </div>
                  )}

                  {confluenceSpacesError && (
                    <div className="rm-alert rm-alert-info" style={{ fontSize: 12 }}>
                      {confluenceSpacesError}
                    </div>
                  )}

                  <div>
                    <label className="rm-label">Target Confluence Space</label>
                    {confluenceSpaces.length > 0 ? (
                      <select
                        className="rm-select"
                        value={selectedSpaceId}
                        onChange={(e) => setSelectedSpaceId(e.target.value)}
                      >
                        {confluenceSpaces.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.name} ({sp.key}) — ID {sp.id}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="rm-input"
                        placeholder="Enter numeric Confluence v2 spaceId (e.g. 123456)"
                        value={selectedSpaceId}
                        onChange={(e) => setSelectedSpaceId(e.target.value)}
                      />
                    )}
                  </div>

                  <div>
                    <label className="rm-label">Confluence Page Title</label>
                    <input
                      className="rm-input"
                      value={confluenceTitle}
                      onChange={(e) => setConfluenceTitle(e.target.value)}
                    />
                  </div>

                  {confluencePreview && (
                    <div>
                      <label className="rm-label">Formatted Confluence Storage XHTML Preview</label>
                      <textarea
                        className="rm-textarea rm-mono"
                        readOnly
                        rows={7}
                        style={{ fontSize: 11 }}
                        value={confluencePreview.xhtmlBody}
                      />
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={confluenceConfirmed}
                      onChange={(e) => setConfluenceConfirmed(e.target.checked)}
                    />
                    <span>
                      {mode === 'demo'
                        ? 'I confirm generating a simulated Demo Confluence publication preview (no live Confluence write).'
                        : 'I confirm publishing this Change Review Passport page to the selected Confluence space.'}
                    </span>
                  </label>

                  <div className="rm-flex-between">
                    <button
                      type="button"
                      className="rm-btn"
                      onClick={() => window.print()}
                    >
                      <Printer size={13} />
                      Print / PDF Fallback
                    </button>
                    <div className="rm-flex-center">
                      <button
                        type="button"
                        className="rm-btn"
                        onClick={() => setConfluenceModalOpen(false)}
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        className="rm-btn rm-btn-primary"
                        disabled={
                          isMutating ||
                          !confluenceConfirmed ||
                          !selectedSpaceId.trim() ||
                          !confluenceTitle.trim()
                        }
                        onClick={() =>
                          void runMutation(async () => {
                            const spaceObj = confluenceSpaces.find((s) => s.id === selectedSpaceId);
                            await onPublishToConfluence({
                              passportId: selectedPassport.passportId,
                              spaceId: selectedSpaceId.trim(),
                              spaceKey: spaceObj?.key,
                              spaceName: spaceObj?.name,
                              title: confluenceTitle.trim(),
                              confirmed: true,
                            });
                            setConfluenceModalOpen(false);
                          })
                        }
                      >
                        <Send size={13} />
                        Confirm & Publish
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // DASHBOARD VIEW
  // ============================================================================
  return (
    <div className="rm-list-stack" style={{ gap: 14 }}>
      {/* Metrics Strip */}
      <div className="rm-summary-strip" style={{ gridTemplateColumns: 'repeat(6, minmax(0, 1fr))' }}>
        <div className="rm-metric-card">
          <div className="rm-metric-label">Total Passports</div>
          <div className="rm-metric-value">{data.metrics.totalPassports}</div>
          <div className="rm-metric-sub">{mode === 'demo' ? 'Sample org records' : 'Accessible reviews'}</div>
        </div>
        <div className="rm-metric-card">
          <div className="rm-metric-label">Drafts</div>
          <div className="rm-metric-value">{data.metrics.draftReviews}</div>
          <div className="rm-metric-sub">Preparing scope</div>
        </div>
        <div className="rm-metric-card">
          <div className="rm-metric-label">In Review</div>
          <div className="rm-metric-value">{data.metrics.inReviewCount}</div>
          <div className="rm-metric-sub">Awaiting sign-off</div>
        </div>
        <div className="rm-metric-card">
          <div className="rm-metric-label">Approved</div>
          <div className="rm-metric-value">{data.metrics.approvedReviews}</div>
          <div className="rm-metric-sub">Ready for rollout</div>
        </div>
        <div className="rm-metric-card">
          <div className="rm-metric-label">Verified</div>
          <div className="rm-metric-value">{data.metrics.verifiedReviews}</div>
          <div className="rm-metric-sub">Post-change checked</div>
        </div>
        <div className="rm-metric-card">
          <div className="rm-metric-label">Reassessment Needed</div>
          <div
            className="rm-metric-value"
            style={{ color: data.metrics.requiringReassessment > 0 ? 'var(--rm-warning)' : undefined }}
          >
            {data.metrics.requiringReassessment}
          </div>
          <div className="rm-metric-sub">Change Watch flagged</div>
        </div>
      </div>

      {error && <div className="rm-alert rm-alert-error">{error}</div>}

      {mode === 'demo' && (
        <div className="rm-alert rm-alert-info">
          <FileCheck2 size={16} style={{ flexShrink: 0 }} />
          <div>
            <strong>Demo Mode Active:</strong> Showing sample Change Review Passports for{' '}
            <span className="rm-mono">PAY-104</span> and <span className="rm-mono">AUTH-42</span>. All reviews, decisions, and Change Watch triggers run locally without modifying live Jira or Confluence data.
          </div>
        </div>
      )}

      {/* Filter & Actions Bar */}
      <section className="rm-card">
        <div className="rm-card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 className="rm-editorial-heading">Change Review Passports</h2>
            <div className="rm-muted" style={{ fontSize: 13.5, marginTop: 3, maxWidth: '64ch' }}>
              Evidence-backed engineering change records combining impact analysis, Change Watch updates, decisions, and audit history.
            </div>
          </div>
          <div className="rm-flex-center">
            <button
              type="button"
              className="rm-btn rm-btn-sm"
              disabled={isLoading}
              onClick={() => void onRefresh()}
            >
              <RefreshCw size={13} />
              {isLoading ? 'Syncing...' : 'Refresh'}
            </button>
            <button
              type="button"
              className="rm-btn rm-btn-primary rm-btn-sm"
              onClick={handleOpenCreateModal}
            >
              <Plus size={14} />
              Create Change Review Passport
            </button>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(200px, 2fr) repeat(5, minmax(120px, 1fr))',
            gap: 8,
            marginBottom: 14,
          }}
        >
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: 10, color: 'var(--rm-muted)' }}
            />
            <input
              className="rm-input"
              style={{ paddingLeft: 30 }}
              placeholder="Search issue key, title, owner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="rm-select"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            aria-label="Filter by project"
          >
            {projects.map((p) => (
              <option key={p} value={p}>
                {p === 'ALL' ? 'All Projects' : p}
              </option>
            ))}
          </select>

          <select
            className="rm-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by workflow status"
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="IN_REVIEW">In Review</option>
            <option value="CHANGES_REQUESTED">Changes Requested</option>
            <option value="APPROVED">Approved</option>
            <option value="VERIFIED">Verified</option>
            <option value="NEEDS_REASSESSMENT">Needs Reassessment</option>
          </select>

          <select
            className="rm-select"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as 'ALL' | RiskLevel)}
            aria-label="Filter by risk level"
          >
            <option value="ALL">All Risk Levels</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            className="rm-select"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as 'ALL' | '7d' | '30d')}
            aria-label="Filter by timeframe"
          >
            <option value="ALL">Any Time</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            className="rm-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'risk' | 'status')}
            aria-label="Sort passports"
          >
            <option value="updated">Sort: Recently Updated</option>
            <option value="risk">Sort: Highest Risk</option>
            <option value="status">Sort: Workflow Status</option>
          </select>
        </div>

        {/* Passports List Table */}
        {isLoading && data.passports.length === 0 ? (
          <div className="rm-skeleton" style={{ height: 180 }} />
        ) : filteredPassports.length === 0 ? (
          <div className="rm-card-compact" style={{ padding: 28, textAlign: 'center', background: 'var(--rm-surface-subtle)' }}>
            <FileCheck2 size={28} style={{ color: 'var(--rm-muted)', marginBottom: 8 }} />
            <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>
              {data.passports.length === 0
                ? 'No Change Review Passports created yet'
                : 'No passports match your current filters'}
            </div>
            <div className="rm-muted" style={{ fontSize: 12.5, maxWidth: 460, margin: '0 auto 12px' }}>
              {data.passports.length === 0
                ? 'Create an evidence-backed Change Review Passport from an Impact Analysis, Jira issue, Change Watch alert, or What-if simulation.'
                : 'Adjust search or filter criteria to inspect existing reviews.'}
            </div>
            {data.passports.length === 0 && (
              <button
                type="button"
                className="rm-btn rm-btn-primary rm-btn-sm"
                onClick={handleOpenCreateModal}
              >
                <Plus size={14} />
                Create First Change Review Passport
              </button>
            )}
          </div>
        ) : (
          <div className="rm-table-wrap">
            <table className="rm-table">
              <thead>
                <tr>
                  <th>Passport & Issue</th>
                  <th>Status</th>
                  <th>Risk & Confidence</th>
                  <th>Version</th>
                  <th>Reviewers</th>
                  <th>Confluence</th>
                  <th>Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPassports.map((passport) => (
                  <tr key={passport.passportId}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="rm-badge rm-badge-neutral rm-mono">{passport.issueKey}</span>
                        <strong style={{ fontSize: 13 }}>{passport.title}</strong>
                      </div>
                      <div className="rm-muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        {passport.projectName} · {originLabel(passport.sourceOrigin)} · Owner:{' '}
                        {passport.changeOwnerName || 'Unassigned'}
                      </div>
                      {passport.requiresReassessment && (
                        <div style={{ fontSize: 11.5, color: 'var(--rm-warning)', marginTop: 3 }}>
                          <AlertTriangle size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          {passport.lastApprovedVersion
                            ? `Previously approved (v${passport.lastApprovedVersion}) — Pending reassessment`
                            : 'Pending Change Watch reassessment'}
                        </div>
                      )}
                    </td>
                    <td>{workflowStatusBadge(passport.workflowStatus)}</td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                        <RiskBadge
                          level={passport.analysis.risk.riskLevel}
                          score={passport.analysis.risk.overallScore}
                        />
                        <ConfidenceBadge
                          level={passport.analysis.risk.confidenceLevel}
                          score={passport.analysis.risk.confidenceScore}
                        />
                      </div>
                    </td>
                    <td className="rm-mono">v{passport.analysisVersion}</td>
                    <td>
                      <div>{passport.reviewers.length} assigned</div>
                      <div className="rm-muted" style={{ fontSize: 11 }}>
                        {passport.decisions.length} decision(s)
                      </div>
                    </td>
                    <td>
                      {passport.confluencePublication.status === 'published' ? (
                        <span className="rm-badge rm-badge-low">Published</span>
                      ) : passport.confluencePublication.status === 'scope_missing' ? (
                        <span className="rm-badge rm-badge-high">Scope Needed</span>
                      ) : (
                        <span className="rm-muted" style={{ fontSize: 12 }}>Not exported</span>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>{formatDate(passport.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="rm-btn rm-btn-sm"
                        onClick={() => {
                          setSelectedSnapshotVersion(null);
                          setDetailError(null);
                          onSelectPassport(passport.passportId);
                        }}
                      >
                        Open Report
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create Passport Modal */}
      {showCreateModal && (
        <div className="rm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Create Change Review Passport">
          <div className="rm-modal" style={{ maxWidth: 600 }}>
            <div className="rm-flex-between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Create Change Review Passport</h3>
              <button
                type="button"
                className="rm-btn rm-btn-ghost rm-btn-sm"
                onClick={() => {
                  setShowCreateModal(false);
                  onClearPendingCreateDraft?.();
                }}
              >
                <X size={15} />
              </button>
            </div>

            {createError && (
              <div className="rm-alert rm-alert-error" style={{ marginBottom: 10 }}>
                {createError}
              </div>
            )}

            <form className="rm-list-stack" style={{ gap: 11 }} onSubmit={handleSubmitCreate}>
              <div>
                <label className="rm-label">Entry Origin</label>
                <select
                  className="rm-select"
                  value={createOrigin}
                  onChange={(e) => setCreateOrigin(e.target.value as PassportSourceOrigin)}
                >
                  <option value="impact_analysis">From Impact Analysis</option>
                  <option value="jira_issue">From Jira Issue</option>
                  <option value="change_watch">From Change Watch Event</option>
                  <option value="what_if_simulation">From What-if Simulation (Hypothetical Attachment)</option>
                </select>
              </div>

              {createOrigin === 'change_watch' && changeWatchData.changes.length > 0 ? (
                <div>
                  <label className="rm-label">Select Change Watch Event</label>
                  <select
                    className="rm-select"
                    value={createChangeId}
                    onChange={(e) => {
                      setCreateChangeId(e.target.value);
                      const found = changeWatchData.changes.find((c) => c.changeId === e.target.value);
                      if (found) setCreateIssueKey(found.issueKey);
                    }}
                  >
                    {changeWatchData.changes.map((c) => (
                      <option key={c.changeId} value={c.changeId}>
                        {c.issueKey} — {c.issueSummary} ({c.impactStatus})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="rm-label">Target Jira Issue Key</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="rm-input rm-mono"
                      placeholder="e.g. PAY-104"
                      value={createIssueKey}
                      onChange={(e) => setCreateIssueKey(e.target.value)}
                    />
                    {issues.length > 0 && (
                      <select
                        className="rm-select"
                        value={issues.some((i) => i.key === createIssueKey) ? createIssueKey : ''}
                        onChange={(e) => {
                          if (e.target.value) setCreateIssueKey(e.target.value);
                        }}
                      >
                        <option value="">Pick workspace issue...</option>
                        {issues.map((iss) => (
                          <option key={iss.key} value={iss.key}>
                            {iss.key} — {iss.summary}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="rm-label">Passport Title (Optional — auto-derived from Jira summary if blank)</label>
                <input
                  className="rm-input"
                  placeholder="e.g. PAY-104 OAuth2 Rotation Production Readiness Review"
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                />
              </div>

              <div>
                <label className="rm-label">Change Scope Summary (Optional)</label>
                <textarea
                  className="rm-textarea"
                  rows={3}
                  placeholder="Describe why this change is happening and key rollout boundaries..."
                  value={createDesc}
                  onChange={(e) => setCreateDesc(e.target.value)}
                />
              </div>

              <div className="rm-grid-2" style={{ gap: 10 }}>
                <div>
                  <label className="rm-label">Initial Workflow Status</label>
                  <select
                    className="rm-select"
                    value={createInitialStatus}
                    onChange={(e) => setCreateInitialStatus(e.target.value as 'DRAFT' | 'IN_REVIEW')}
                  >
                    <option value="DRAFT">DRAFT (Edit scope before review)</option>
                    <option value="IN_REVIEW">IN_REVIEW (Ready for reviewers)</option>
                  </select>
                </div>

                {currentSimResult && (
                  <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 6 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={createOrigin === 'what_if_simulation' || attachCurrentSimOnCreate}
                        disabled={createOrigin === 'what_if_simulation'}
                        onChange={(e) => setAttachCurrentSimOnCreate(e.target.checked)}
                      />
                      <span>Attach active What-if scenario ({savedScenarios.length} saved)</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="rm-flex-between" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="rm-btn"
                  onClick={() => {
                    setShowCreateModal(false);
                    onClearPendingCreateDraft?.();
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rm-btn rm-btn-primary"
                  disabled={isSubmittingCreate}
                >
                  <GitBranch size={14} />
                  {isSubmittingCreate ? 'Creating Passport...' : 'Create Passport'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
