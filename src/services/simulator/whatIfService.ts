import type {
  JiraIssueRaw,
  SettingsConfig,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../../models/index';
import { analyzeJiraIssueImpact } from '../impact-engine/impactEngine';
import { getSiteBaseUrl, searchRelatedIssuesByJql } from '../jira/jiraService';
import {
  isValidIssueKey,
  isValidProjectKey,
  normalizeIssueKey,
  sanitizeText,
} from '../../utils/validation';
import { simulateWhatIfFromBaseline } from './whatIfCore';

function escapeJqlString(value: string): string {
  return value.replace(/["\\]/g, '').trim();
}

async function resolveAnchorIssueKey(input: Partial<WhatIfScenarioInput>): Promise<string> {
  if (isValidIssueKey(input.issueKey)) {
    return normalizeIssueKey(input.issueKey);
  }

  if (input.startingPointType === 'dependency' && isValidIssueKey(input.dependencyKey)) {
    return normalizeIssueKey(input.dependencyKey);
  }

  if (input.startingPointType === 'component' && input.componentName) {
    const cleanComp = escapeJqlString(sanitizeText(input.componentName, 80));
    if (cleanComp) {
      const matches = await searchRelatedIssuesByJql(
        `component = "${cleanComp}" ORDER BY updated DESC`,
        5
      );
      if (matches[0]?.key) {
        return matches[0].key;
      }
    }
  }

  if (isValidProjectKey(input.projectKey)) {
    const cleanProj = input.projectKey.trim().toUpperCase();
    const matches = await searchRelatedIssuesByJql(
      `project = "${cleanProj}" ORDER BY priority DESC, updated DESC`,
      5
    );
    if (matches[0]?.key) {
      return matches[0].key;
    }
  }

  throw new Error(
    'Unable to resolve a starting Jira issue for simulation. Select an existing Jira issue key (e.g., PAY-104) or a project/component with accessible issues.'
  );
}

export async function runLiveWhatIfSimulation(
  input: Partial<WhatIfScenarioInput>,
  settings: SettingsConfig,
  cloudId?: string
): Promise<WhatIfSimulationResult> {
  const anchorKey = await resolveAnchorIssueKey(input);
  const [baseline, siteBaseUrl] = await Promise.all([
    analyzeJiraIssueImpact(anchorKey, settings, cloudId),
    getSiteBaseUrl(),
  ]);

  // Optionally look up REAL Jira issues sharing the proposed affectedComponent or proposedRelease
  const clauses: string[] = [];
  const cleanComp = escapeJqlString(sanitizeText(input.affectedComponent, 80));
  const cleanRel = escapeJqlString(sanitizeText(input.proposedRelease, 80));

  if (cleanComp) {
    clauses.push(`component = "${cleanComp}"`);
  }
  if (cleanRel) {
    clauses.push(`fixVersion = "${cleanRel}"`);
  }

  let extraRealIssues: JiraIssueRaw[] = [];
  if (clauses.length > 0 && settings.includeInferredSignals) {
    const jql = `key != "${baseline.rootIssue.key}" AND (${clauses.join(' OR ')}) ORDER BY updated DESC`;
    extraRealIssues = await searchRelatedIssuesByJql(jql, 10).catch(() => []);
  }

  // Strictly read-only simulation: never persists into analysis history or mutates Jira
  return simulateWhatIfFromBaseline(baseline, input, settings, {
    extraRealIssues,
    siteBaseUrl,
  });
}
