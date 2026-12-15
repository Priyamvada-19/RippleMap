import type {
  ChangeReviewPassport,
  ImpactAnalysis,
  IntegrationStatus,
  ReadinessRuleConfig,
  ReleaseProjectOption,
  ReleaseReadinessReport,
  ReleaseScopeVersion,
} from '../../models/index';
import {
  getSettings,
  getTenantCachedAnalysis,
  getTenantChangeRecords,
  getTenantNotifications,
  getTenantPassports,
  normalizeTenantId,
  saveTenantCachedAnalysis,
} from '../../storage/kvsStore';
import { isValidProjectKey, safeErrorMessage, sanitizeText } from '../../utils/validation';
import { checkConfluenceHealth, searchRelatedConfluenceDocs } from '../confluence/confluenceService';
import { analyzeJiraIssueImpact } from '../impact-engine/impactEngine';
import {
  checkJiraHealth,
  fetchJiraProjects,
  fetchProjectVersions,
  fetchReleaseScopedIssues,
  type ForgeAuthMode,
} from '../jira/jiraService';
import { canUserAccessPassport } from '../passport/passportCore';
import { checkTeamworkGraphHealth } from '../teamwork-graph/teamworkGraphService';
import {
  evaluateReleaseReadiness,
  isHighOrCriticalPriority,
  normalizeJiraIssuesToReleaseDetails,
} from './releaseReadinessCore';

export async function listLiveProjectsForReleaseReadiness(
  authMode: ForgeAuthMode = 'user'
): Promise<{ projects: ReleaseProjectOption[]; error?: string }> {
  return fetchJiraProjects(authMode);
}

export async function listLiveProjectVersionsForReleaseReadiness(
  projectKey: string,
  authMode: ForgeAuthMode = 'user'
): Promise<{ versions: ReleaseScopeVersion[]; projectName?: string; error?: string }> {
  return fetchProjectVersions(projectKey, authMode);
}

export interface AssessLiveReleaseReadinessParams {
  projectKey: string;
  releaseName: string;
  ruleConfig?: Partial<ReadinessRuleConfig>;
  cloudId?: string;
  accountId?: string;
  authMode?: ForgeAuthMode;
  maxDeepAnalyzedIssues?: number;
}

export async function assessLiveReleaseReadiness(
  params: AssessLiveReleaseReadinessParams
): Promise<ReleaseReadinessReport> {
  const authMode = params.authMode ?? 'user';
  const tenant = normalizeTenantId(params.cloudId);
  const projectKey = isValidProjectKey(params.projectKey)
    ? params.projectKey.trim().toUpperCase()
    : sanitizeText(params.projectKey, 30).toUpperCase();
  const releaseName = sanitizeText(params.releaseName, 140);
  const nowIso = new Date().toISOString();

  if (!isValidProjectKey(projectKey) || !releaseName) {
    return evaluateReleaseReadiness(
      {
        mode: 'live',
        projectKey: projectKey || 'UNKNOWN',
        projectName: projectKey || 'Unknown Project',
        releaseName: releaseName || 'Unspecified',
        releaseFound: false,
        jiraAvailable: false,
        jiraUnavailableReason:
          'Provide both a valid Jira project key (e.g., PAYMENTS) and a release/version name.',
        issues: [],
        analyses: [],
        confluenceStatus: {
          id: 'confluence',
          name: 'Confluence Cloud REST API',
          status: 'unavailable',
          detail: 'Skipped due to invalid release scope parameters.',
          lastCheckedAt: nowIso,
          scopesRequired: ['search:confluence', 'read:confluence-content.summary'],
        },
        confluencePages: [],
        teamworkGraphStatus: {
          id: 'teamwork_graph',
          name: 'Atlassian Teamwork Graph API',
          status: 'unavailable',
          detail: 'Skipped due to invalid release scope parameters.',
          lastCheckedAt: nowIso,
          scopesRequired: ['read:graph:team:atlassian'],
        },
        changeWatchRecords: [],
        changeWatchNotifications: [],
        passports: [],
        nowIso,
      },
      params.ruleConfig
    );
  }

  const [
    settings,
    jiraHealth,
    releaseScope,
    confluenceHealth,
    teamworkHealth,
    releaseConfluence,
    cwRecordsResult,
    cwNotifResult,
    passportsResult,
  ] = await Promise.all([
    getSettings(),
    checkJiraHealth(),
    fetchReleaseScopedIssues({
      projectKey,
      releaseName,
      maxResults: 40,
      authMode,
    }),
    checkConfluenceHealth(),
    checkTeamworkGraphHealth(params.accountId),
    searchRelatedConfluenceDocs({
      issueKey: projectKey,
      summary: `${releaseName} release plan runbook test plan`,
      components: [releaseName, 'release'],
      labels: ['release', 'runbook'],
      limit: 8,
      authMode,
    }),
    getTenantChangeRecords(tenant)
      .then((records) => ({ ok: true as const, records }))
      .catch((err) => ({
        ok: false as const,
        records: [],
        error: safeErrorMessage(err, 'Change Watch store unavailable.'),
      })),
    getTenantNotifications(tenant)
      .then((notifications) => ({ ok: true as const, notifications }))
      .catch(() => ({ ok: false as const, notifications: [] })),
    getTenantPassports(tenant)
      .then((passports) => ({ ok: true as const, passports }))
      .catch((err) => ({
        ok: false as const,
        passports: [] as ChangeReviewPassport[],
        error: safeErrorMessage(err, 'Change Review Passports unavailable.'),
      })),
  ]);

  const normalizedIssues = normalizeJiraIssuesToReleaseDetails(
    releaseScope.issues,
    releaseScope.siteBaseUrl
  );

  // Select top release issues (prioritize unresolved Critical/High + linked issues) for deep impact/risk analysis
  const maxDeep = Math.max(1, Math.min(8, params.maxDeepAnalyzedIssues ?? 5));
  const rankedIssues = [...normalizedIssues].sort((a, b) => {
    if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
    const pa = isHighOrCriticalPriority(a.priority);
    const pb = isHighOrCriticalPriority(b.priority);
    if (pa.isCritical !== pb.isCritical) return pa.isCritical ? -1 : 1;
    if (pa.isHigh !== pb.isHigh) return pa.isHigh ? -1 : 1;
    return b.blockingLinks.length - a.blockingLinks.length;
  });

  const deepTargets = rankedIssues.slice(0, maxDeep);
  const analyses: ImpactAnalysis[] = [];
  for (const target of deepTargets) {
    try {
      const cached = await getTenantCachedAnalysis(tenant, target.key);
      if (cached && cached.mode === 'live') {
        analyses.push(cached);
        continue;
      }
      const fresh = await analyzeJiraIssueImpact(target.key, settings, tenant, authMode);
      analyses.push(fresh);
      await saveTenantCachedAnalysis(tenant, fresh).catch(() => undefined);
    } catch {
      // Partial impact lookup failures should not discard retrieved Jira release scope
    }
  }

  const accessiblePassports = params.accountId
    ? passportsResult.passports.filter(
        (p) => p.mode === 'live' && canUserAccessPassport(p, tenant, params.accountId!)
      )
    : passportsResult.passports.filter((p) => p.mode === 'live');

  const effectiveConfluenceStatus: IntegrationStatus =
    releaseConfluence.status.status !== 'connected'
      ? releaseConfluence.status
      : confluenceHealth;

  const filteredCwNotifications = params.accountId
    ? cwNotifResult.notifications.filter((n) => n.recipientAccountId === params.accountId)
    : cwNotifResult.notifications;

  return evaluateReleaseReadiness(
    {
      mode: 'live',
      projectKey: releaseScope.projectKey,
      projectName: releaseScope.projectName,
      releaseName: releaseScope.releaseName,
      releaseFound: releaseScope.releaseFound,
      releaseVersion: releaseScope.releaseVersion,
      jiraAvailable: releaseScope.ok && jiraHealth.status !== 'unavailable',
      jiraUnavailableReason:
        releaseScope.error ||
        (jiraHealth.status === 'unavailable' ? jiraHealth.detail : undefined),
      issues: normalizedIssues,
      analyses,
      confluenceStatus: effectiveConfluenceStatus,
      confluencePages: releaseConfluence.pages,
      confluenceCheckedTerms: [projectKey, releaseScope.releaseName, 'release plan', 'runbook'],
      teamworkGraphStatus: teamworkHealth,
      changeWatchRecords: cwRecordsResult.records.filter((r) => r.mode === 'live'),
      changeWatchNotifications: filteredCwNotifications.filter((n) => n.mode === 'live'),
      changeWatchAvailable: cwRecordsResult.ok,
      changeWatchUnavailableReason: cwRecordsResult.ok ? undefined : cwRecordsResult.error,
      passports: accessiblePassports,
      passportsAvailable: passportsResult.ok,
      passportsUnavailableReason: passportsResult.ok ? undefined : passportsResult.error,
      nowIso,
    },
    params.ruleConfig
  );
}
