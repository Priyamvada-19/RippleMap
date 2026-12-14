import { describe, expect, it } from 'vitest';
import {
  actionAnalyzeImpact,
  actionCreateRemediationIssue,
} from '../../src/actions/rovoActions';
import {
  handleAnalyzeImpact,
  handleCreateTask,
  handleGetIntegrationsHealth,
} from '../../src/resolvers/ripplemapResolver';
import { isValidIssueKey, isValidProjectKey, normalizeWeights } from '../../src/utils/validation';

describe('Validation, Confirmation Guards & Unavailable Integrations', () => {
  it('validates Jira issue keys and project keys strictly', () => {
    expect(isValidIssueKey('PAY-104')).toBe(true);
    expect(isValidIssueKey('pay-104')).toBe(true);
    expect(isValidIssueKey('BAD KEY!')).toBe(false);
    expect(isValidIssueKey('')).toBe(false);

    expect(isValidProjectKey('PAYMENTS')).toBe(true);
    expect(isValidProjectKey('123')).toBe(false);
  });

  it('normalizes arbitrary scoring weights to sum to 100', () => {
    const normalized = normalizeWeights({
      directDependencyImpact: 60,
      crossTeamImpact: 40,
      priorityAndSeverity: 0,
      releaseAndDeadlineProximity: 0,
      documentationAndReviewGaps: 0,
      dependencyStaleness: 0,
    });
    const sum =
      normalized.directDependencyImpact +
      normalized.crossTeamImpact +
      normalized.priorityAndSeverity +
      normalized.releaseAndDeadlineProximity +
      normalized.documentationAndReviewGaps +
      normalized.dependencyStaleness;
    expect(sum).toBe(100);
  });

  it('rejects invalid issue key in resolver and Rovo action', async () => {
    const res = await handleAnalyzeImpact({ issueKey: 'invalid key' });
    expect(res.ok).toBe(false);
    expect(res.error).toContain('valid Jira issue key');

    const actionRes = await actionAnalyzeImpact({ issueKey: '??' });
    expect(actionRes).toHaveProperty('status', 'error');
  });

  it('blocks Jira task creation when explicit confirmation is missing', async () => {
    const resolverRes = await handleCreateTask({
      projectKey: 'PAYMENTS',
      summary: 'Test task',
      confirmed: false,
    });
    expect(resolverRes.ok).toBe(false);
    expect(resolverRes.error).toContain('confirmation');

    const actionRes = await actionCreateRemediationIssue({
      projectKey: 'PAYMENTS',
      summary: 'Test task',
      description: 'Desc',
      confirmed: false,
    });
    expect(actionRes).toHaveProperty('status', 'confirmation_required');
  });

  it('reports unavailable integrations gracefully outside Forge runtime without fabricating success', async () => {
    const health = await handleGetIntegrationsHealth({ accountId: undefined });
    expect(health.ok).toBe(true);
    const tg = health.data?.find((i) => i.id === 'teamwork_graph');
    const jira = health.data?.find((i) => i.id === 'jira');
    expect(tg?.status).toBe('unavailable');
    expect(jira?.status).toBe('unavailable');
  });
});
