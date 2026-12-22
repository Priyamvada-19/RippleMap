import {
  DEFAULT_READINESS_RULES,
  evaluateReleaseReadiness,
  normalizeJiraIssuesToReleaseDetails,
} from '../../../../src/services/release-readiness/releaseReadinessCore';
import type {
  ChangeReviewPassport,
  ChangeWatchDashboardData,
  ImpactAnalysis,
  ReadinessRuleConfig,
  ReleaseReadinessReport,
} from '../types';
import {
  DEMO_INTEGRATIONS,
  DEMO_RELEASE_CONFLUENCE_PAGES,
  DEMO_RELEASE_ISSUES_RAW,
  DEMO_RELEASE_PROJECTS,
  DEMO_RELEASE_VERSIONS,
} from '../demo/sampleOrg';

export { DEFAULT_READINESS_RULES };

export function runDemoReleaseReadiness(params: {
  projectKey: string;
  releaseName: string;
  ruleConfig?: Partial<ReadinessRuleConfig>;
  analysesByKey: Record<string, ImpactAnalysis>;
  changeWatchData: ChangeWatchDashboardData;
  passports: ChangeReviewPassport[];
}): ReleaseReadinessReport {
  const normalizedProject = params.projectKey.trim().toUpperCase();
  const project =
    DEMO_RELEASE_PROJECTS.find((p) => p.key === normalizedProject) || {
      key: normalizedProject,
      name: normalizedProject,
    };

  const projectVersions = DEMO_RELEASE_VERSIONS[normalizedProject] || [];
  const matchedVersion =
    projectVersions.find(
      (v) => v.name.toLowerCase() === params.releaseName.trim().toLowerCase()
    ) ||
    projectVersions.find((v) =>
      v.name.toLowerCase().includes(params.releaseName.trim().toLowerCase())
    );

  const canonicalRelease = matchedVersion?.name || params.releaseName.trim();
  const rawScoped = DEMO_RELEASE_ISSUES_RAW.filter((issue) => {
    const pKey = (issue.fields.project?.key ?? issue.key.split('-')[0]).toUpperCase();
    if (pKey !== normalizedProject) return false;
    return (issue.fields.fixVersions ?? []).some(
      (v) => v.name.toLowerCase() === canonicalRelease.toLowerCase()
    );
  });

  const normalizedIssues = normalizeJiraIssuesToReleaseDetails(rawScoped);
  const scopedAnalyses: ImpactAnalysis[] = [];
  for (const issue of normalizedIssues) {
    const analysis = params.analysesByKey[issue.key];
    if (analysis) scopedAnalyses.push(analysis);
  }

  // Explicit simulated source fixtures for deterministic Demo Mode evaluation only.
  // Live Mode always uses real backend probe statuses returned by Forge resolvers.
  const simulatedConfluenceStatus = {
    id: 'confluence' as const,
    name: 'Confluence Cloud REST API (Demo Fixture)',
    status: 'connected' as const,
    detail: 'DEMO DATA — Simulated Confluence fixture for release readiness evaluation.',
    lastCheckedAt: '2026-12-06T18:30:00Z',
    scopesRequired:
      DEMO_INTEGRATIONS.find((i) => i.id === 'confluence')?.scopesRequired ?? ['search:confluence'],
  };
  const simulatedTeamworkGraphStatus = {
    id: 'teamwork_graph' as const,
    name: 'Atlassian Teamwork Graph API (Demo Fixture)',
    status: 'connected' as const,
    detail: 'DEMO DATA — Simulated Teamwork Graph fixture for release readiness evaluation.',
    lastCheckedAt: '2026-12-06T18:30:00Z',
    scopesRequired:
      DEMO_INTEGRATIONS.find((i) => i.id === 'teamwork_graph')?.scopesRequired ?? [
        'read:graph:team:atlassian',
      ],
  };

  const confluencePages = DEMO_RELEASE_CONFLUENCE_PAGES[canonicalRelease] ?? [];

  return evaluateReleaseReadiness(
    {
      mode: 'demo',
      projectKey: project.key,
      projectName: project.name,
      releaseName: canonicalRelease,
      releaseFound: Boolean(matchedVersion),
      releaseVersion: matchedVersion,
      jiraAvailable: Boolean(matchedVersion),
      jiraUnavailableReason: matchedVersion
        ? undefined
        : `Release "${params.releaseName}" is not seeded under Demo project ${project.key}.`,
      issues: normalizedIssues,
      analyses: scopedAnalyses,
      confluenceStatus: simulatedConfluenceStatus,
      confluencePages,
      confluenceCheckedTerms: [project.key, canonicalRelease, 'runbook', 'release plan'],
      teamworkGraphStatus: simulatedTeamworkGraphStatus,
      changeWatchRecords: params.changeWatchData.changes,
      changeWatchNotifications: params.changeWatchData.notifications,
      changeWatchAvailable: true,
      passports: params.passports,
      passportsAvailable: true,
      nowIso: new Date().toISOString(),
    },
    params.ruleConfig
  );
}
