import type {
  ActivityEvent,
  ChangeReviewPassport,
  ChangeWatchNotification,
  ChangeWatchRecord,
  ImpactAnalysis,
  MonitoringActivityEvent,
  PrivacyDataCategory,
  WatchSubscription,
} from '../../models/index';

const NON_REPORTABLE_IDS = new Set([
  'unknown',
  'change-watch-system',
  'former-user',
  'anonymous',
  'null',
  'undefined',
  'unassigned',
]);

export function normalizeRawAccountId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.startsWith('user:')) {
    return trimmed.slice('user:'.length).trim();
  }
  return trimmed;
}

export function isReportableAccountId(value: unknown): value is string {
  const normalized = normalizeRawAccountId(value);
  if (!normalized || normalized.length > 140) return false;
  const lower = normalized.toLowerCase();
  if (NON_REPORTABLE_IDS.has(lower)) return false;
  if (lower.startsWith('demo-')) return false;
  return true;
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  const ms = Date.parse(value);
  return !Number.isNaN(ms) && ms > 0;
}

export function minIsoTimestamp(a: string | null | undefined, b: string | null | undefined): string | null {
  const validA = isValidIsoTimestamp(a) ? a : null;
  const validB = isValidIsoTimestamp(b) ? b : null;
  if (!validA) return validB;
  if (!validB) return validA;
  return Date.parse(validA) <= Date.parse(validB) ? validA : validB;
}

export interface ExtractedAccountOccurrence {
  accountId: string;
  timestamp?: string;
  categories: PrivacyDataCategory[];
}

function pushOccurrence(
  map: Map<string, ExtractedAccountOccurrence>,
  rawAccountId: unknown,
  timestamp: unknown,
  categories: PrivacyDataCategory[]
): void {
  if (!isReportableAccountId(rawAccountId)) return;
  const accountId = normalizeRawAccountId(rawAccountId);
  const validTs = isValidIsoTimestamp(timestamp) ? timestamp : undefined;
  const existing = map.get(accountId);
  if (!existing) {
    map.set(accountId, {
      accountId,
      timestamp: validTs,
      categories: Array.from(new Set(categories)),
    });
    return;
  }
  const earliest = minIsoTimestamp(existing.timestamp, validTs) ?? undefined;
  existing.timestamp = earliest;
  existing.categories = Array.from(new Set([...existing.categories, ...categories]));
}

export function extractAccountsFromImpactAnalysis(
  analysis: ImpactAnalysis,
  fallbackTimestamp?: string
): ExtractedAccountOccurrence[] {
  if (!analysis || analysis.mode === 'demo') return [];
  const map = new Map<string, ExtractedAccountOccurrence>();
  const ts = isValidIsoTimestamp(analysis.analyzedAt)
    ? analysis.analyzedAt
    : isValidIsoTimestamp(fallbackTimestamp)
      ? fallbackTimestamp
      : undefined;

  pushOccurrence(map, analysis.rootIssue?.assigneeAccountId, ts, [
    'account_identifier',
    'profile_display_name',
    'ownership_metadata',
  ]);
  pushOccurrence(map, analysis.rootIssue?.reporterAccountId, ts, [
    'account_identifier',
    'profile_display_name',
    'ownership_metadata',
  ]);

  for (const node of analysis.nodes ?? []) {
    if (node.ownerId) {
      pushOccurrence(map, node.ownerId, ts, [
        'account_identifier',
        'profile_display_name',
        'ownership_metadata',
      ]);
    }
    if (node.entityType === 'user' && node.id) {
      pushOccurrence(map, node.id, ts, [
        'account_identifier',
        'profile_display_name',
        'ownership_metadata',
      ]);
    }
  }

  for (const team of analysis.teams ?? []) {
    if (team.leadAccountId) {
      pushOccurrence(map, team.leadAccountId, ts, [
        'account_identifier',
        'profile_display_name',
        'ownership_metadata',
      ]);
    }
  }

  return Array.from(map.values());
}

export function extractAccountsFromChangeRecord(
  record: ChangeWatchRecord
): ExtractedAccountOccurrence[] {
  if (!record || record.mode === 'demo') return [];
  const map = new Map<string, ExtractedAccountOccurrence>();
  const ts = record.processedAt || record.detectedAt;

  if (record.actorAccountId) {
    pushOccurrence(map, record.actorAccountId, ts, [
      'account_identifier',
      'change_watch_record',
    ]);
  }
  for (const watcherId of record.watcherAccountIds ?? []) {
    pushOccurrence(map, watcherId, ts, [
      'account_identifier',
      'change_watch_record',
    ]);
  }
  return Array.from(map.values());
}

export function extractAccountsFromPassport(
  passport: ChangeReviewPassport
): ExtractedAccountOccurrence[] {
  if (!passport || passport.mode === 'demo') return [];
  const map = new Map<string, ExtractedAccountOccurrence>();

  const mergeFromList = (list: ExtractedAccountOccurrence[]) => {
    for (const item of list) {
      pushOccurrence(map, item.accountId, item.timestamp, item.categories);
    }
  };

  pushOccurrence(map, passport.authorAccountId, passport.createdAt, [
    'account_identifier',
    'profile_display_name',
    'passport_stakeholder',
  ]);
  pushOccurrence(map, passport.changeOwnerAccountId, passport.createdAt, [
    'account_identifier',
    'profile_display_name',
    'passport_stakeholder',
  ]);

  for (const reviewer of passport.reviewers ?? []) {
    pushOccurrence(map, reviewer.accountId, reviewer.assignedAt || passport.createdAt, [
      'account_identifier',
      'profile_display_name',
      'passport_stakeholder',
    ]);
    pushOccurrence(map, reviewer.assignedByAccountId, reviewer.assignedAt || passport.createdAt, [
      'account_identifier',
      'passport_stakeholder',
    ]);
  }

  for (const decision of passport.decisions ?? []) {
    pushOccurrence(map, decision.reviewerAccountId, decision.decidedAt || passport.createdAt, [
      'account_identifier',
      'profile_display_name',
      'passport_stakeholder',
    ]);
  }

  for (const audit of passport.auditHistory ?? []) {
    pushOccurrence(map, audit.actorAccountId, audit.timestamp || passport.createdAt, [
      'account_identifier',
      'profile_display_name',
      'passport_stakeholder',
    ]);
  }

  for (const snap of passport.snapshots ?? []) {
    pushOccurrence(map, snap.capturedByAccountId, snap.capturedAt || passport.createdAt, [
      'account_identifier',
      'passport_stakeholder',
    ]);
    if (snap.analysis) {
      mergeFromList(extractAccountsFromImpactAnalysis(snap.analysis, snap.capturedAt));
    }
  }

  if (passport.confluencePublication?.publishedByAccountId) {
    pushOccurrence(
      map,
      passport.confluencePublication.publishedByAccountId,
      passport.confluencePublication.publishedAt || passport.updatedAt,
      ['account_identifier', 'passport_stakeholder']
    );
  }

  if (passport.attachedWhatIf) {
    pushOccurrence(
      map,
      passport.attachedWhatIf.attachedByAccountId,
      passport.attachedWhatIf.attachedAt || passport.updatedAt,
      ['account_identifier', 'passport_stakeholder']
    );
    const sim = passport.attachedWhatIf.simulationResult;
    if (sim && sim.mode !== 'demo') {
      if (sim.baselineAnalysis) {
        mergeFromList(extractAccountsFromImpactAnalysis(sim.baselineAnalysis, sim.simulatedAt));
      }
      if (sim.simulatedAnalysis) {
        mergeFromList(extractAccountsFromImpactAnalysis(sim.simulatedAnalysis, sim.simulatedAt));
      }
    }
  }

  for (const cw of passport.changeWatchEvents ?? []) {
    mergeFromList(extractAccountsFromChangeRecord(cw));
  }

  if (passport.analysis) {
    mergeFromList(extractAccountsFromImpactAnalysis(passport.analysis, passport.createdAt));
  }

  return Array.from(map.values());
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scrubTokensFromText(
  text: string | undefined,
  tokens: Set<string>,
  replacement = 'Former user'
): { text: string | undefined; changed: boolean } {
  if (!text) return { text, changed: false };
  let next = text;
  for (const token of tokens) {
    const clean = token.trim();
    if (clean.length < 2) continue;
    const regex = new RegExp(escapeRegExp(clean), 'g');
    next = next.replace(regex, replacement);
  }
  return { text: next, changed: next !== text };
}

export function collectKnownNamesFromImpactAnalysis(
  analysis: ImpactAnalysis,
  targetAccountId: string,
  knownNames: Set<string>
): void {
  const userNodeId = `user:${targetAccountId}`;
  if (analysis.rootIssue?.assigneeAccountId === targetAccountId && analysis.rootIssue.assigneeName) {
    knownNames.add(analysis.rootIssue.assigneeName);
  }
  if (analysis.rootIssue?.reporterAccountId === targetAccountId && analysis.rootIssue.reporterName) {
    knownNames.add(analysis.rootIssue.reporterName);
  }
  for (const node of analysis.nodes ?? []) {
    if ((node.ownerId === targetAccountId || node.id === userNodeId) && node.ownerName) {
      knownNames.add(node.ownerName);
    }
    if (node.entityType === 'user' && (node.id === userNodeId || node.ownerId === targetAccountId)) {
      if (node.label && node.label !== 'Former User') knownNames.add(node.label);
      if (node.key && node.key !== 'Former User') knownNames.add(node.key);
    }
  }
  for (const team of analysis.teams ?? []) {
    if (team.leadAccountId === targetAccountId && team.leadName) {
      knownNames.add(team.leadName);
    }
  }
}

export function collectKnownNamesFromPassport(
  passport: ChangeReviewPassport,
  targetAccountId: string,
  knownNames: Set<string>
): void {
  if (passport.changeOwnerAccountId === targetAccountId && passport.changeOwnerName) {
    knownNames.add(passport.changeOwnerName);
  }
  if (passport.authorAccountId === targetAccountId && passport.authorDisplayName) {
    knownNames.add(passport.authorDisplayName);
  }
  for (const r of passport.reviewers ?? []) {
    if (r.accountId === targetAccountId && r.displayName && r.displayName !== 'Former user') {
      knownNames.add(r.displayName);
    }
  }
  for (const d of passport.decisions ?? []) {
    if (d.reviewerAccountId === targetAccountId && d.reviewerDisplayName && d.reviewerDisplayName !== 'Former user') {
      knownNames.add(d.reviewerDisplayName);
    }
  }
  for (const a of passport.auditHistory ?? []) {
    if (a.actorAccountId === targetAccountId && a.actorDisplayName && a.actorDisplayName !== 'Former user') {
      knownNames.add(a.actorDisplayName);
    }
  }
  if (passport.analysis) {
    collectKnownNamesFromImpactAnalysis(passport.analysis, targetAccountId, knownNames);
  }
  for (const snap of passport.snapshots ?? []) {
    if (snap.analysis) {
      collectKnownNamesFromImpactAnalysis(snap.analysis, targetAccountId, knownNames);
    }
  }
  if (passport.attachedWhatIf?.simulationResult) {
    if (passport.attachedWhatIf.simulationResult.baselineAnalysis) {
      collectKnownNamesFromImpactAnalysis(
        passport.attachedWhatIf.simulationResult.baselineAnalysis,
        targetAccountId,
        knownNames
      );
    }
    if (passport.attachedWhatIf.simulationResult.simulatedAnalysis) {
      collectKnownNamesFromImpactAnalysis(
        passport.attachedWhatIf.simulationResult.simulatedAnalysis,
        targetAccountId,
        knownNames
      );
    }
  }
}

export function scrubImpactAnalysisForClosedAccount(
  analysis: ImpactAnalysis,
  targetAccountId: string,
  knownNamesInput?: Set<string>
): { analysis: ImpactAnalysis; modified: boolean } {
  const knownNames = new Set<string>(knownNamesInput);
  collectKnownNamesFromImpactAnalysis(analysis, targetAccountId, knownNames);
  const tokens = new Set<string>([targetAccountId, ...knownNames]);
  const userNodeId = `user:${targetAccountId}`;
  let modified = false;

  const nextRoot = { ...analysis.rootIssue };
  if (nextRoot.assigneeAccountId === targetAccountId) {
    nextRoot.assigneeAccountId = undefined;
    nextRoot.assigneeName = undefined;
    modified = true;
  } else if (nextRoot.assigneeName && knownNames.has(nextRoot.assigneeName)) {
    nextRoot.assigneeName = undefined;
    modified = true;
  }

  if (nextRoot.reporterAccountId === targetAccountId) {
    nextRoot.reporterAccountId = undefined;
    nextRoot.reporterName = undefined;
    modified = true;
  } else if (nextRoot.reporterName && knownNames.has(nextRoot.reporterName)) {
    nextRoot.reporterName = undefined;
    modified = true;
  }

  const nextNodes = (analysis.nodes ?? []).map((node) => {
    const isTargetOwner = node.ownerId === targetAccountId;
    const isTargetUserNode = node.entityType === 'user' && (node.id === userNodeId || isTargetOwner);
    const hasMatchingName = Boolean(node.ownerName && knownNames.has(node.ownerName));

    if (!isTargetOwner && !isTargetUserNode && !hasMatchingName) {
      return node;
    }

    modified = true;
    if (isTargetUserNode) {
      return {
        ...node,
        id: 'user:former-user',
        key: 'Former User',
        label: 'Former User',
        ownerId: undefined,
        ownerName: undefined,
      };
    }

    return {
      ...node,
      ownerId: isTargetOwner ? undefined : node.ownerId,
      ownerName: isTargetOwner || hasMatchingName ? undefined : node.ownerName,
    };
  });

  const nextEdges = (analysis.edges ?? []).map((edge) => {
    if (edge.source !== userNodeId && edge.target !== userNodeId && !edge.id.includes(targetAccountId)) {
      return edge;
    }
    modified = true;
    return {
      ...edge,
      id: edge.id.replace(userNodeId, 'user:former-user').replace(targetAccountId, 'former-user'),
      source: edge.source === userNodeId ? 'user:former-user' : edge.source,
      target: edge.target === userNodeId ? 'user:former-user' : edge.target,
    };
  });

  const nextTeams = (analysis.teams ?? []).map((team) => {
    const matchesAccount = team.leadAccountId === targetAccountId;
    const matchesName = Boolean(team.leadName && knownNames.has(team.leadName));
    if (!matchesAccount && !matchesName) return team;
    modified = true;
    return {
      ...team,
      leadAccountId: matchesAccount ? undefined : team.leadAccountId,
      leadName: undefined,
    };
  });

  const nextEvidence = (analysis.evidence ?? []).map((ev) => {
    const res = scrubTokensFromText(ev.summary, tokens);
    if (!res.changed) return ev;
    modified = true;
    return { ...ev, summary: res.text ?? '' };
  });

  const nextRecommendations = (analysis.recommendations ?? []).map((rec) => {
    const title = scrubTokensFromText(rec.title, tokens);
    const t = scrubTokensFromText(rec.targetOwnerOrTeam, tokens);
    const e = scrubTokensFromText(rec.explanation, tokens);
    const r = scrubTokensFromText(rec.reason, tokens);
    const s = scrubTokensFromText(rec.suggestedNextStep, tokens);
    const ds = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.summary, tokens)
      : { text: undefined, changed: false };
    const d = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.description, tokens)
      : { text: undefined, changed: false };
    if (
      !title.changed &&
      !t.changed &&
      !e.changed &&
      !r.changed &&
      !s.changed &&
      !ds.changed &&
      !d.changed
    ) {
      return rec;
    }
    modified = true;
    return {
      ...rec,
      title: title.text ?? rec.title,
      targetOwnerOrTeam: t.text,
      explanation: e.text ?? rec.explanation,
      reason: r.text ?? rec.reason,
      suggestedNextStep: s.text ?? rec.suggestedNextStep,
      suggestedTask: rec.suggestedTask
        ? {
            ...rec.suggestedTask,
            summary: ds.text ?? rec.suggestedTask.summary,
            description: d.text ?? rec.suggestedTask.description,
          }
        : undefined,
    };
  });

  const who = scrubTokensFromText(analysis.fourQuestions?.whoNeedsToKnow, tokens);
  if (who.changed) modified = true;

  if (!modified) return { analysis, modified: false };

  return {
    modified: true,
    analysis: {
      ...analysis,
      rootIssue: nextRoot,
      nodes: nextNodes,
      edges: nextEdges,
      teams: nextTeams,
      evidence: nextEvidence,
      recommendations: nextRecommendations,
      fourQuestions: {
        ...analysis.fourQuestions,
        whoNeedsToKnow: who.text ?? analysis.fourQuestions?.whoNeedsToKnow ?? '',
      },
    },
  };
}

export function refreshImpactAnalysisDisplayName(
  analysis: ImpactAnalysis,
  targetAccountId: string,
  newDisplayName: string | undefined
): { analysis: ImpactAnalysis; modified: boolean } {
  const userNodeId = `user:${targetAccountId}`;
  const oldNames = new Set<string>();
  collectKnownNamesFromImpactAnalysis(analysis, targetAccountId, oldNames);
  let modified = false;

  const nextRoot = { ...analysis.rootIssue };
  if (nextRoot.assigneeAccountId === targetAccountId && nextRoot.assigneeName !== newDisplayName) {
    nextRoot.assigneeName = newDisplayName;
    modified = true;
  }
  if (nextRoot.reporterAccountId === targetAccountId && nextRoot.reporterName !== newDisplayName) {
    nextRoot.reporterName = newDisplayName;
    modified = true;
  }

  const nextNodes = (analysis.nodes ?? []).map((node) => {
    const isTargetOwner = node.ownerId === targetAccountId;
    const isTargetUserNode = node.entityType === 'user' && (node.id === userNodeId || isTargetOwner);
    if (!isTargetOwner && !isTargetUserNode) return node;

    if (isTargetUserNode) {
      const nextLabel = newDisplayName || 'Atlassian User';
      if (node.label !== nextLabel || node.key !== nextLabel || node.ownerName !== newDisplayName) {
        modified = true;
        return {
          ...node,
          key: nextLabel,
          label: nextLabel,
          ownerName: newDisplayName,
        };
      }
      return node;
    }

    if (node.ownerName !== newDisplayName) {
      modified = true;
      return { ...node, ownerName: newDisplayName };
    }
    return node;
  });

  const nextTeams = (analysis.teams ?? []).map((team) => {
    const matches =
      team.leadAccountId === targetAccountId ||
      Boolean(team.leadName && oldNames.has(team.leadName));
    if (!matches || team.leadName === newDisplayName) return team;
    modified = true;
    return { ...team, leadName: newDisplayName };
  });

  const replaceVal = newDisplayName || 'Atlassian User';
  const nextEvidence = (analysis.evidence ?? []).map((ev) => {
    const res = scrubTokensFromText(ev.summary, oldNames, replaceVal);
    if (!res.changed) return ev;
    modified = true;
    return { ...ev, summary: res.text ?? ev.summary };
  });

  const nextRecommendations = (analysis.recommendations ?? []).map((rec) => {
    const title = scrubTokensFromText(rec.title, oldNames, replaceVal);
    const t = scrubTokensFromText(rec.targetOwnerOrTeam, oldNames, replaceVal);
    const e = scrubTokensFromText(rec.explanation, oldNames, replaceVal);
    const r = scrubTokensFromText(rec.reason, oldNames, replaceVal);
    const s = scrubTokensFromText(rec.suggestedNextStep, oldNames, replaceVal);
    const ds = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.summary, oldNames, replaceVal)
      : { text: undefined, changed: false };
    const d = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.description, oldNames, replaceVal)
      : { text: undefined, changed: false };
    if (
      !title.changed &&
      !t.changed &&
      !e.changed &&
      !r.changed &&
      !s.changed &&
      !ds.changed &&
      !d.changed
    ) {
      return rec;
    }
    modified = true;
    return {
      ...rec,
      title: title.text ?? rec.title,
      targetOwnerOrTeam: t.text,
      explanation: e.text ?? rec.explanation,
      reason: r.text ?? rec.reason,
      suggestedNextStep: s.text ?? rec.suggestedNextStep,
      suggestedTask: rec.suggestedTask
        ? {
            ...rec.suggestedTask,
            summary: ds.text ?? rec.suggestedTask.summary,
            description: d.text ?? rec.suggestedTask.description,
          }
        : undefined,
    };
  });

  const who = scrubTokensFromText(analysis.fourQuestions?.whoNeedsToKnow, oldNames, replaceVal);
  if (who.changed) modified = true;

  if (!modified) return { analysis, modified: false };

  return {
    modified: true,
    analysis: {
      ...analysis,
      rootIssue: nextRoot,
      nodes: nextNodes,
      teams: nextTeams,
      evidence: nextEvidence,
      recommendations: nextRecommendations,
      fourQuestions: {
        ...analysis.fourQuestions,
        whoNeedsToKnow: who.text ?? analysis.fourQuestions?.whoNeedsToKnow ?? '',
      },
    },
  };
}

export function scrubActivityForClosedAccount(
  events: ActivityEvent[],
  targetAccountId: string
): { events: ActivityEvent[]; modified: boolean } {
  let modified = false;
  const next = events.map((ev) => {
    if (normalizeRawAccountId(ev.actor) !== targetAccountId) return ev;
    modified = true;
    return { ...ev, actor: undefined };
  });
  return { events: next, modified };
}

export function scrubWatchesForClosedAccount(
  watches: WatchSubscription[],
  targetAccountId: string
): { watches: WatchSubscription[]; modified: boolean } {
  const next = watches.filter((w) => w.ownerAccountId !== targetAccountId);
  return { watches: next, modified: next.length !== watches.length };
}

export function scrubChangeRecordsForClosedAccount(
  records: ChangeWatchRecord[],
  targetAccountId: string,
  knownNames?: Set<string>
): { records: ChangeWatchRecord[]; modified: boolean } {
  const tokens = new Set<string>([targetAccountId, ...(knownNames ?? [])]);
  let modified = false;

  const next = records.map((rec) => {
    let recChanged = false;
    let actorAccountId = rec.actorAccountId;
    if (actorAccountId === targetAccountId) {
      actorAccountId = undefined;
      recChanged = true;
    }

    const filteredWatchers = (rec.watcherAccountIds ?? []).filter((id) => id !== targetAccountId);
    if (filteredWatchers.length !== (rec.watcherAccountIds ?? []).length) {
      recChanged = true;
    }

    const nextFields = (rec.changedFields ?? []).map((f) => {
      if (f.field !== 'Assignee' && f.field !== 'Reporter') return f;
      const prev = scrubTokensFromText(f.previousValue, tokens, '[Removed user]');
      const curr = scrubTokensFromText(f.newValue, tokens, '[Removed user]');
      if (!prev.changed && !curr.changed) return f;
      recChanged = true;
      return {
        ...f,
        previousValue: prev.text,
        newValue: curr.text,
      };
    });

    if (!recChanged) return rec;
    modified = true;
    return {
      ...rec,
      actorAccountId,
      watcherAccountIds: filteredWatchers,
      changedFields: nextFields,
    };
  });

  return { records: next, modified };
}

export function refreshChangeRecordsDisplayName(
  records: ChangeWatchRecord[],
  targetAccountId: string,
  newDisplayName: string | undefined,
  oldNames: Set<string>
): { records: ChangeWatchRecord[]; modified: boolean } {
  if (oldNames.size === 0) return { records, modified: false };
  const replacement = newDisplayName || '[Updated user]';
  let modified = false;

  const next = records.map((rec) => {
    let recChanged = false;
    const nextFields = (rec.changedFields ?? []).map((f) => {
      if (f.field !== 'Assignee' && f.field !== 'Reporter') return f;
      const prev = scrubTokensFromText(f.previousValue, oldNames, replacement);
      const curr = scrubTokensFromText(f.newValue, oldNames, replacement);
      if (!prev.changed && !curr.changed) return f;
      recChanged = true;
      return { ...f, previousValue: prev.text, newValue: curr.text };
    });
    if (!recChanged) return rec;
    modified = true;
    return { ...rec, changedFields: nextFields };
  });

  return { records: next, modified };
}

export function scrubNotificationsForClosedAccount(
  notifications: ChangeWatchNotification[],
  targetAccountId: string,
  knownNames?: Set<string>
): { notifications: ChangeWatchNotification[]; modified: boolean } {
  const tokens = new Set<string>([targetAccountId, ...(knownNames ?? [])]);
  let modified = false;

  const remaining = notifications.filter((n) => {
    if (n.recipientAccountId === targetAccountId) {
      modified = true;
      return false;
    }
    return true;
  });

  const scrubbed = remaining.map((n) => {
    const sum = scrubTokensFromText(n.detectedChangeSummary, tokens, '[Removed user]');
    if (!sum.changed) return n;
    modified = true;
    return {
      ...n,
      detectedChangeSummary: sum.text ?? n.detectedChangeSummary,
    };
  });

  return { notifications: scrubbed, modified };
}

export function scrubMonitoringForClosedAccount(
  events: MonitoringActivityEvent[],
  targetAccountId: string
): { events: MonitoringActivityEvent[]; modified: boolean } {
  let modified = false;
  const next = events.map((ev) => {
    const filtered = (ev.watcherAccountIds ?? []).filter((id) => id !== targetAccountId);
    if (filtered.length === (ev.watcherAccountIds ?? []).length) return ev;
    modified = true;
    return { ...ev, watcherAccountIds: filtered };
  });
  return { events: next, modified };
}

export function scrubPassportForClosedAccount(
  passport: ChangeReviewPassport,
  targetAccountId: string,
  knownNamesInput?: Set<string>
): { passport: ChangeReviewPassport; modified: boolean } {
  const knownNames = new Set<string>(knownNamesInput);
  collectKnownNamesFromPassport(passport, targetAccountId, knownNames);
  const tokens = new Set<string>([targetAccountId, ...knownNames]);
  let modified = false;

  let changeOwnerAccountId = passport.changeOwnerAccountId;
  let changeOwnerName = passport.changeOwnerName;
  if (changeOwnerAccountId === targetAccountId) {
    changeOwnerAccountId = undefined;
    changeOwnerName = undefined;
    modified = true;
  } else if (changeOwnerName && knownNames.has(changeOwnerName)) {
    changeOwnerName = undefined;
    modified = true;
  }

  let authorAccountId = passport.authorAccountId;
  let authorDisplayName = passport.authorDisplayName;
  let authorVerifiedIdentity = passport.authorVerifiedIdentity;
  if (authorAccountId === targetAccountId) {
    authorAccountId = 'former-user';
    authorDisplayName = 'Former user';
    authorVerifiedIdentity = false;
    modified = true;
  }

  const reviewers = (passport.reviewers ?? []).map((r) => {
    const matchAcc = r.accountId === targetAccountId;
    const matchAssigner = r.assignedByAccountId === targetAccountId;
    if (!matchAcc && !matchAssigner) return r;
    modified = true;
    return {
      ...r,
      accountId: matchAcc ? 'former-user' : r.accountId,
      displayName: matchAcc ? 'Former user' : r.displayName,
      verifiedIdentity: matchAcc ? false : r.verifiedIdentity,
      assignedByAccountId: matchAssigner ? 'former-user' : r.assignedByAccountId,
    };
  });

  const decisions = (passport.decisions ?? []).map((d) => {
    const matchRev = d.reviewerAccountId === targetAccountId;
    const commentRes = scrubTokensFromText(d.comment, tokens, 'Former user');
    if (!matchRev && !commentRes.changed) return d;
    modified = true;
    return {
      ...d,
      reviewerAccountId: matchRev ? 'former-user' : d.reviewerAccountId,
      reviewerDisplayName: matchRev ? 'Former user' : d.reviewerDisplayName,
      verifiedIdentity: matchRev ? false : d.verifiedIdentity,
      comment: commentRes.text ?? d.comment,
    };
  });

  const auditHistory = (passport.auditHistory ?? []).map((a) => {
    const matchActor = a.actorAccountId === targetAccountId;
    const commentRes = scrubTokensFromText(a.comment, tokens, 'Former user');
    if (!matchActor && !commentRes.changed) return a;
    modified = true;
    return {
      ...a,
      actorAccountId: matchActor ? 'former-user' : a.actorAccountId,
      actorDisplayName: matchActor ? 'Former user' : a.actorDisplayName,
      comment: commentRes.text ?? a.comment,
    };
  });

  const snapshots = (passport.snapshots ?? []).map((s) => {
    const matchCap = s.capturedByAccountId === targetAccountId;
    const scrubbedSnap = scrubImpactAnalysisForClosedAccount(s.analysis, targetAccountId, knownNames);
    if (!matchCap && !scrubbedSnap.modified) return s;
    modified = true;
    return {
      ...s,
      capturedByAccountId: matchCap ? 'former-user' : s.capturedByAccountId,
      analysis: scrubbedSnap.analysis,
    };
  });

  let confluencePublication = passport.confluencePublication;
  if (confluencePublication?.publishedByAccountId === targetAccountId) {
    confluencePublication = {
      ...confluencePublication,
      publishedByAccountId: undefined,
    };
    modified = true;
  }

  let attachedWhatIf = passport.attachedWhatIf;
  if (attachedWhatIf) {
    const matchAtt = attachedWhatIf.attachedByAccountId === targetAccountId;
    const baseScrub = scrubImpactAnalysisForClosedAccount(
      attachedWhatIf.simulationResult.baselineAnalysis,
      targetAccountId,
      knownNames
    );
    const simScrub = scrubImpactAnalysisForClosedAccount(
      attachedWhatIf.simulationResult.simulatedAnalysis,
      targetAccountId,
      knownNames
    );
    if (matchAtt || baseScrub.modified || simScrub.modified) {
      modified = true;
      attachedWhatIf = {
        ...attachedWhatIf,
        attachedByAccountId: matchAtt ? 'former-user' : attachedWhatIf.attachedByAccountId,
        simulationResult: {
          ...attachedWhatIf.simulationResult,
          baselineAnalysis: baseScrub.analysis,
          simulatedAnalysis: simScrub.analysis,
        },
      };
    }
  }

  const cwScrub = scrubChangeRecordsForClosedAccount(
    passport.changeWatchEvents ?? [],
    targetAccountId,
    knownNames
  );
  if (cwScrub.modified) modified = true;

  const analysisScrub = scrubImpactAnalysisForClosedAccount(
    passport.analysis,
    targetAccountId,
    knownNames
  );
  if (analysisScrub.modified) modified = true;

  if (!modified) return { passport, modified: false };

  return {
    modified: true,
    passport: {
      ...passport,
      changeOwnerAccountId,
      changeOwnerName,
      authorAccountId,
      authorDisplayName,
      authorVerifiedIdentity,
      reviewers,
      decisions,
      auditHistory,
      snapshots,
      confluencePublication,
      attachedWhatIf,
      changeWatchEvents: cwScrub.records,
      analysis: analysisScrub.analysis,
    },
  };
}

export function refreshPassportDisplayName(
  passport: ChangeReviewPassport,
  targetAccountId: string,
  newDisplayName: string | undefined
): { passport: ChangeReviewPassport; modified: boolean } {
  const oldNames = new Set<string>();
  collectKnownNamesFromPassport(passport, targetAccountId, oldNames);
  const replacement = newDisplayName || 'Atlassian User';
  let modified = false;

  let changeOwnerName = passport.changeOwnerName;
  if (passport.changeOwnerAccountId === targetAccountId && changeOwnerName !== newDisplayName) {
    changeOwnerName = newDisplayName;
    modified = true;
  }

  let authorDisplayName = passport.authorDisplayName;
  if (passport.authorAccountId === targetAccountId && authorDisplayName !== newDisplayName) {
    authorDisplayName = newDisplayName;
    modified = true;
  }

  const reviewers = (passport.reviewers ?? []).map((r) => {
    if (r.accountId !== targetAccountId || r.displayName === replacement) return r;
    modified = true;
    return { ...r, displayName: replacement };
  });

  const decisions = (passport.decisions ?? []).map((d) => {
    const matchRev = d.reviewerAccountId === targetAccountId && d.reviewerDisplayName !== replacement;
    const commentRes = scrubTokensFromText(d.comment, oldNames, replacement);
    if (!matchRev && !commentRes.changed) return d;
    modified = true;
    return {
      ...d,
      reviewerDisplayName: matchRev ? replacement : d.reviewerDisplayName,
      comment: commentRes.text ?? d.comment,
    };
  });

  const auditHistory = (passport.auditHistory ?? []).map((a) => {
    const matchActor = a.actorAccountId === targetAccountId && a.actorDisplayName !== newDisplayName;
    const commentRes = scrubTokensFromText(a.comment, oldNames, replacement);
    if (!matchActor && !commentRes.changed) return a;
    modified = true;
    return {
      ...a,
      actorDisplayName: matchActor ? newDisplayName : a.actorDisplayName,
      comment: commentRes.text ?? a.comment,
    };
  });

  const snapshots = (passport.snapshots ?? []).map((s) => {
    const refreshed = refreshImpactAnalysisDisplayName(s.analysis, targetAccountId, newDisplayName);
    if (!refreshed.modified) return s;
    modified = true;
    return { ...s, analysis: refreshed.analysis };
  });

  let attachedWhatIf = passport.attachedWhatIf;
  if (attachedWhatIf?.simulationResult) {
    const baseRef = refreshImpactAnalysisDisplayName(
      attachedWhatIf.simulationResult.baselineAnalysis,
      targetAccountId,
      newDisplayName
    );
    const simRef = refreshImpactAnalysisDisplayName(
      attachedWhatIf.simulationResult.simulatedAnalysis,
      targetAccountId,
      newDisplayName
    );
    if (baseRef.modified || simRef.modified) {
      modified = true;
      attachedWhatIf = {
        ...attachedWhatIf,
        simulationResult: {
          ...attachedWhatIf.simulationResult,
          baselineAnalysis: baseRef.analysis,
          simulatedAnalysis: simRef.analysis,
        },
      };
    }
  }

  const cwRef = refreshChangeRecordsDisplayName(
    passport.changeWatchEvents ?? [],
    targetAccountId,
    newDisplayName,
    oldNames
  );
  if (cwRef.modified) modified = true;

  const analysisRef = refreshImpactAnalysisDisplayName(
    passport.analysis,
    targetAccountId,
    newDisplayName
  );
  if (analysisRef.modified) modified = true;

  if (!modified) return { passport, modified: false };

  return {
    modified: true,
    passport: {
      ...passport,
      changeOwnerName,
      authorDisplayName,
      reviewers,
      decisions,
      auditHistory,
      snapshots,
      attachedWhatIf,
      changeWatchEvents: cwRef.records,
      analysis: analysisRef.analysis,
    },
  };
}

/**
 * Strips un-timestamped legacy displayName fields from ImpactAnalysis so stale
 * unverified profile strings are not retained while legacy records await verification.
 */
export function stripLegacyDisplayNamesFromAnalysis(analysis: ImpactAnalysis): {
  analysis: ImpactAnalysis;
  strippedCount: number;
} {
  let strippedCount = 0;
  const legacyNames = new Set<string>();

  const nextRoot = { ...analysis.rootIssue };
  if (nextRoot.assigneeName) {
    legacyNames.add(nextRoot.assigneeName);
    nextRoot.assigneeName = undefined;
    strippedCount += 1;
  }
  if (nextRoot.reporterName) {
    legacyNames.add(nextRoot.reporterName);
    nextRoot.reporterName = undefined;
    strippedCount += 1;
  }

  const nextNodes = (analysis.nodes ?? []).map((n) => {
    if (n.entityType === 'user') {
      if (n.label !== 'Atlassian User' || n.key !== 'Atlassian User' || n.ownerName) {
        if (n.ownerName) legacyNames.add(n.ownerName);
        if (n.label) legacyNames.add(n.label);
        strippedCount += 1;
        return {
          ...n,
          key: 'Atlassian User',
          label: 'Atlassian User',
          ownerName: undefined,
        };
      }
      return n;
    }
    if (n.ownerName) {
      legacyNames.add(n.ownerName);
      strippedCount += 1;
      return { ...n, ownerName: undefined };
    }
    return n;
  });

  const nextTeams = (analysis.teams ?? []).map((t) => {
    if (!t.leadName) return t;
    legacyNames.add(t.leadName);
    strippedCount += 1;
    return { ...t, leadName: undefined };
  });

  const nextEvidence = (analysis.evidence ?? []).map((ev) => {
    const res = scrubTokensFromText(ev.summary, legacyNames, 'Atlassian User');
    if (!res.changed) return ev;
    strippedCount += 1;
    return { ...ev, summary: res.text ?? ev.summary };
  });

  const nextRecs = (analysis.recommendations ?? []).map((rec) => {
    const title = scrubTokensFromText(rec.title, legacyNames, 'Atlassian User');
    const t = scrubTokensFromText(rec.targetOwnerOrTeam, legacyNames, 'Atlassian User');
    const e = scrubTokensFromText(rec.explanation, legacyNames, 'Atlassian User');
    const r = scrubTokensFromText(rec.reason, legacyNames, 'Atlassian User');
    const s = scrubTokensFromText(rec.suggestedNextStep, legacyNames, 'Atlassian User');
    const ds = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.summary, legacyNames, 'Atlassian User')
      : { text: undefined, changed: false };
    const d = rec.suggestedTask
      ? scrubTokensFromText(rec.suggestedTask.description, legacyNames, 'Atlassian User')
      : { text: undefined, changed: false };
    if (
      !title.changed &&
      !t.changed &&
      !e.changed &&
      !r.changed &&
      !s.changed &&
      !ds.changed &&
      !d.changed
    ) {
      return rec;
    }
    strippedCount += 1;
    return {
      ...rec,
      title: title.text ?? rec.title,
      targetOwnerOrTeam: t.text,
      explanation: e.text ?? rec.explanation,
      reason: r.text ?? rec.reason,
      suggestedNextStep: s.text ?? rec.suggestedNextStep,
      suggestedTask: rec.suggestedTask
        ? {
            ...rec.suggestedTask,
            summary: ds.text ?? rec.suggestedTask.summary,
            description: d.text ?? rec.suggestedTask.description,
          }
        : undefined,
    };
  });

  const who = scrubTokensFromText(analysis.fourQuestions?.whoNeedsToKnow, legacyNames, 'Atlassian User');
  if (who.changed) strippedCount += 1;

  if (strippedCount === 0) return { analysis, strippedCount: 0 };

  return {
    strippedCount,
    analysis: {
      ...analysis,
      rootIssue: nextRoot,
      nodes: nextNodes,
      teams: nextTeams,
      evidence: nextEvidence,
      recommendations: nextRecs,
      fourQuestions: {
        ...analysis.fourQuestions,
        whoNeedsToKnow: who.text ?? analysis.fourQuestions?.whoNeedsToKnow ?? '',
      },
    },
  };
}

export function stripLegacyDisplayNamesFromPassport(passport: ChangeReviewPassport): {
  passport: ChangeReviewPassport;
  strippedCount: number;
} {
  let strippedCount = 0;
  const legacyNames = new Set<string>();

  let changeOwnerName = passport.changeOwnerName;
  if (changeOwnerName) {
    legacyNames.add(changeOwnerName);
    changeOwnerName = undefined;
    strippedCount += 1;
  }
  let authorDisplayName = passport.authorDisplayName;
  if (authorDisplayName) {
    legacyNames.add(authorDisplayName);
    authorDisplayName = undefined;
    strippedCount += 1;
  }

  const reviewers = (passport.reviewers ?? []).map((r) => {
    if (!r.displayName || r.displayName === 'Atlassian User' || r.displayName === 'Former user') return r;
    legacyNames.add(r.displayName);
    strippedCount += 1;
    return { ...r, displayName: 'Atlassian User' };
  });

  const decisions = (passport.decisions ?? []).map((d) => {
    if (!d.reviewerDisplayName || d.reviewerDisplayName === 'Atlassian User' || d.reviewerDisplayName === 'Former user') {
      return d;
    }
    legacyNames.add(d.reviewerDisplayName);
    strippedCount += 1;
    return { ...d, reviewerDisplayName: 'Atlassian User' };
  });

  const auditHistory = (passport.auditHistory ?? []).map((a) => {
    let changed = false;
    if (a.actorDisplayName && a.actorDisplayName !== 'Change Watch Automation') {
      legacyNames.add(a.actorDisplayName);
      changed = true;
    }
    const commentRes = scrubTokensFromText(a.comment, legacyNames, 'Atlassian User');
    if (changed || commentRes.changed) {
      strippedCount += 1;
      return {
        ...a,
        actorDisplayName:
          a.actorAccountId === 'change-watch-system' ? a.actorDisplayName : undefined,
        comment: commentRes.text ?? a.comment,
      };
    }
    return a;
  });

  const snapshots = (passport.snapshots ?? []).map((s) => {
    const res = stripLegacyDisplayNamesFromAnalysis(s.analysis);
    strippedCount += res.strippedCount;
    return res.strippedCount > 0 ? { ...s, analysis: res.analysis } : s;
  });

  let attachedWhatIf = passport.attachedWhatIf;
  if (attachedWhatIf?.simulationResult) {
    const baseRes = stripLegacyDisplayNamesFromAnalysis(attachedWhatIf.simulationResult.baselineAnalysis);
    const simRes = stripLegacyDisplayNamesFromAnalysis(attachedWhatIf.simulationResult.simulatedAnalysis);
    if (baseRes.strippedCount > 0 || simRes.strippedCount > 0) {
      strippedCount += baseRes.strippedCount + simRes.strippedCount;
      attachedWhatIf = {
        ...attachedWhatIf,
        simulationResult: {
          ...attachedWhatIf.simulationResult,
          baselineAnalysis: baseRes.analysis,
          simulatedAnalysis: simRes.analysis,
        },
      };
    }
  }

  const analysisRes = stripLegacyDisplayNamesFromAnalysis(passport.analysis);
  strippedCount += analysisRes.strippedCount;

  if (strippedCount === 0) return { passport, strippedCount: 0 };

  return {
    strippedCount,
    passport: {
      ...passport,
      changeOwnerName,
      authorDisplayName,
      reviewers,
      decisions,
      auditHistory,
      snapshots,
      attachedWhatIf,
      analysis: analysisRes.analysis,
    },
  };
}

export function impactAnalysisContainsAccount(
  analysis: ImpactAnalysis,
  targetAccountId: string
): boolean {
  const userNodeId = `user:${targetAccountId}`;
  if (analysis.rootIssue?.assigneeAccountId === targetAccountId) return true;
  if (analysis.rootIssue?.reporterAccountId === targetAccountId) return true;
  for (const n of analysis.nodes ?? []) {
    if (n.ownerId === targetAccountId || n.id === userNodeId) return true;
  }
  for (const t of analysis.teams ?? []) {
    if (t.leadAccountId === targetAccountId) return true;
  }
  return false;
}

export function passportContainsAccount(
  passport: ChangeReviewPassport,
  targetAccountId: string
): boolean {
  if (passport.authorAccountId === targetAccountId) return true;
  if (passport.changeOwnerAccountId === targetAccountId) return true;
  if ((passport.reviewers ?? []).some((r) => r.accountId === targetAccountId || r.assignedByAccountId === targetAccountId)) return true;
  if ((passport.decisions ?? []).some((d) => d.reviewerAccountId === targetAccountId)) return true;
  if ((passport.auditHistory ?? []).some((a) => a.actorAccountId === targetAccountId)) return true;
  if (passport.confluencePublication?.publishedByAccountId === targetAccountId) return true;
  if (passport.attachedWhatIf?.attachedByAccountId === targetAccountId) return true;
  if (
    passport.attachedWhatIf?.simulationResult &&
    (impactAnalysisContainsAccount(passport.attachedWhatIf.simulationResult.baselineAnalysis, targetAccountId) ||
      impactAnalysisContainsAccount(passport.attachedWhatIf.simulationResult.simulatedAnalysis, targetAccountId))
  ) {
    return true;
  }
  if ((passport.snapshots ?? []).some((s) => s.capturedByAccountId === targetAccountId || impactAnalysisContainsAccount(s.analysis, targetAccountId))) {
    return true;
  }
  if ((passport.changeWatchEvents ?? []).some((cw) => cw.actorAccountId === targetAccountId || (cw.watcherAccountIds ?? []).includes(targetAccountId))) {
    return true;
  }
  return impactAnalysisContainsAccount(passport.analysis, targetAccountId);
}
