import type {
  ActivityEvent,
  AnalysisHistoryItem,
  ImpactAnalysis,
  SavedWhatIfScenario,
  SettingsConfig,
} from '../models/index';
import { DEFAULT_SETTINGS, normalizeWeights } from '../utils/validation';

const KEYS = {
  SETTINGS: 'ripplemap:settings',
  HISTORY: 'ripplemap:history',
  ACTIVITY: 'ripplemap:activity',
  ANALYSIS_PREFIX: 'ripplemap:analysis:',
  WHATIF_SCENARIOS: 'ripplemap:whatif:scenarios',
};

const MAX_HISTORY_ITEMS = 40;
const MAX_ACTIVITY_ITEMS = 60;
const MAX_WHATIF_SCENARIOS = 25;

// In-memory fallback used only when Forge KVS runtime is absent (e.g. unit tests).
const memoryFallback = new Map<string, unknown>();

interface KvsClient {
  get: <T>(key: string) => Promise<T | undefined>;
  set: <T>(key: string, value: T) => Promise<void>;
  delete: (key: string) => Promise<void>;
  query: () => {
    where: (field: 'key', condition: unknown) => {
      limit: (count: number) => {
        getMany: () => Promise<{ results: Array<{ key: string }> }>;
      };
    };
  };
}

function isForgeKvsRuntime(): boolean {
  const g = globalThis as Record<string, unknown>;
  return Boolean(
    g.__forge_runtime__ ||
      process.env.FORGE_LOCAL_STORAGE === '1' ||
      process.env.KVS_ENABLED === '1'
  );
}

async function getKvsModule(): Promise<{
  kvs: KvsClient;
  WhereConditions: { beginsWith: (prefix: string) => unknown };
} | null> {
  try {
    if (!isForgeKvsRuntime()) {
      return null;
    }
    const mod = await import('@forge/kvs');
    return {
      kvs: mod.kvs as unknown as KvsClient,
      WhereConditions: mod.WhereConditions as unknown as {
        beginsWith: (prefix: string) => unknown;
      },
    };
  } catch {
    return null;
  }
}

async function kvGet<T>(key: string): Promise<T | undefined> {
  const mod = await getKvsModule();
  if (mod) {
    try {
      return await mod.kvs.get<T>(key);
    } catch {
      return memoryFallback.get(key) as T | undefined;
    }
  }
  return memoryFallback.get(key) as T | undefined;
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  const mod = await getKvsModule();
  if (mod) {
    try {
      await mod.kvs.set<T>(key, value);
    } catch {
      // Fallback already persisted in memory for local test context.
    }
  }
}

export async function getSettings(): Promise<SettingsConfig> {
  const saved = await kvGet<SettingsConfig>(KEYS.SETTINGS);
  if (!saved) return { ...DEFAULT_SETTINGS, weights: { ...DEFAULT_SETTINGS.weights } };
  return {
    weights: normalizeWeights(saved.weights),
    includeInferredSignals: Boolean(saved.includeInferredSignals ?? DEFAULT_SETTINGS.includeInferredSignals),
    staleDependencyDays: Number(saved.staleDependencyDays ?? DEFAULT_SETTINGS.staleDependencyDays),
    confluenceSearchLimit: Number(saved.confluenceSearchLimit ?? DEFAULT_SETTINGS.confluenceSearchLimit),
    maxGraphDepth: Number(saved.maxGraphDepth ?? DEFAULT_SETTINGS.maxGraphDepth),
  };
}

export async function saveSettings(settings: Partial<SettingsConfig>): Promise<SettingsConfig> {
  const current = await getSettings();
  const next: SettingsConfig = {
    weights: normalizeWeights(settings.weights ?? current.weights),
    includeInferredSignals:
      settings.includeInferredSignals !== undefined
        ? Boolean(settings.includeInferredSignals)
        : current.includeInferredSignals,
    staleDependencyDays: Math.max(1, Math.min(180, Number(settings.staleDependencyDays ?? current.staleDependencyDays))),
    confluenceSearchLimit: Math.max(1, Math.min(15, Number(settings.confluenceSearchLimit ?? current.confluenceSearchLimit))),
    maxGraphDepth: Math.max(1, Math.min(3, Number(settings.maxGraphDepth ?? current.maxGraphDepth))),
  };
  await kvSet(KEYS.SETTINGS, next);
  return next;
}

export async function saveAnalysis(analysis: ImpactAnalysis): Promise<void> {
  // Never store demo data inside live KVS history.
  if (analysis.mode === 'demo') return;

  await kvSet(`${KEYS.ANALYSIS_PREFIX}${analysis.rootIssue.key}`, analysis);

  const history = (await kvGet<AnalysisHistoryItem[]>(KEYS.HISTORY)) ?? [];
  const item: AnalysisHistoryItem = {
    analysisId: analysis.analysisId,
    issueKey: analysis.rootIssue.key,
    issueSummary: analysis.rootIssue.summary,
    projectKey: analysis.rootIssue.projectKey,
    analyzedAt: analysis.analyzedAt,
    overallScore: analysis.risk.overallScore,
    riskLevel: analysis.risk.riskLevel,
    confidenceLevel: analysis.risk.confidenceLevel,
    connectedEntities: analysis.nodes.filter((n) => n.id !== `issue:${analysis.rootIssue.key}`).length,
    affectedTeams: analysis.teams.length,
    recommendationCount: analysis.recommendations.length,
    mode: 'live',
  };

  const filtered = history.filter((h) => h.issueKey !== item.issueKey);
  const nextHistory = [item, ...filtered].slice(0, MAX_HISTORY_ITEMS);
  await kvSet(KEYS.HISTORY, nextHistory);

  await appendActivity({
    id: `act-${analysis.analysisId}`,
    type: 'analysis_run',
    title: `Analyzed ${analysis.rootIssue.key}`,
    detail: `Risk ${analysis.risk.overallScore}/100 (${analysis.risk.riskLevel}) · ${item.connectedEntities} connected entities · ${item.affectedTeams} teams`,
    issueKey: analysis.rootIssue.key,
    timestamp: analysis.analyzedAt,
    mode: 'live',
  });
}

export async function getCachedAnalysis(issueKey: string): Promise<ImpactAnalysis | undefined> {
  return kvGet<ImpactAnalysis>(`${KEYS.ANALYSIS_PREFIX}${issueKey.toUpperCase()}`);
}

export async function getAnalysisHistory(): Promise<AnalysisHistoryItem[]> {
  return (await kvGet<AnalysisHistoryItem[]>(KEYS.HISTORY)) ?? [];
}

export async function appendActivity(event: ActivityEvent): Promise<void> {
  if (event.mode === 'demo') return;
  const existing = (await kvGet<ActivityEvent[]>(KEYS.ACTIVITY)) ?? [];
  const next = [event, ...existing].slice(0, MAX_ACTIVITY_ITEMS);
  await kvSet(KEYS.ACTIVITY, next);
}

export async function getActivityLog(): Promise<ActivityEvent[]> {
  return (await kvGet<ActivityEvent[]>(KEYS.ACTIVITY)) ?? [];
}

export async function clearLiveCache(): Promise<void> {
  for (const key of Array.from(memoryFallback.keys())) {
    if (key.startsWith(KEYS.ANALYSIS_PREFIX)) {
      memoryFallback.delete(key);
    }
  }
  const mod = await getKvsModule();
  if (mod) {
    try {
      const page = await mod.kvs
        .query()
        .where('key', mod.WhereConditions.beginsWith(KEYS.ANALYSIS_PREFIX))
        .limit(50)
        .getMany();
      await Promise.all(page.results.map((entry) => mod.kvs.delete(entry.key)));
    } catch {
      // Best-effort cleanup of cached analysis entries
    }
  }
  await kvSet(KEYS.HISTORY, []);
  await kvSet(KEYS.ACTIVITY, []);
}

export async function getSavedScenarios(): Promise<SavedWhatIfScenario[]> {
  return (await kvGet<SavedWhatIfScenario[]>(KEYS.WHATIF_SCENARIOS)) ?? [];
}

export async function saveWhatIfScenario(
  scenario: SavedWhatIfScenario
): Promise<SavedWhatIfScenario[]> {
  if (scenario.mode === 'demo') {
    return [];
  }
  const existing = await getSavedScenarios();
  const filtered = existing.filter((s) => s.scenarioId !== scenario.scenarioId);
  const next = [scenario, ...filtered].slice(0, MAX_WHATIF_SCENARIOS);
  await kvSet(KEYS.WHATIF_SCENARIOS, next);
  return next;
}

export async function deleteWhatIfScenario(
  scenarioId: string
): Promise<SavedWhatIfScenario[]> {
  const existing = await getSavedScenarios();
  const next = existing.filter((s) => s.scenarioId !== scenarioId);
  await kvSet(KEYS.WHATIF_SCENARIOS, next);
  return next;
}
