import type {
  ImpactAnalysis,
  SavedWhatIfScenario,
  SettingsConfig,
  WhatIfScenarioInput,
  WhatIfSimulationResult,
} from '../types';
import {
  normalizeWhatIfScenario,
  simulateWhatIfFromBaseline,
} from '../../../../src/services/simulator/whatIfCore';

export function runDemoWhatIfSimulation(
  baseline: ImpactAnalysis,
  scenarioInput: Partial<WhatIfScenarioInput>,
  settings: SettingsConfig
): WhatIfSimulationResult {
  return simulateWhatIfFromBaseline(baseline, scenarioInput, settings, {
    nowIso: '2026-12-06T18:35:00Z',
  });
}

export function buildSavedScenarioRecord(
  result: WhatIfSimulationResult,
  customName?: string
): SavedWhatIfScenario {
  const id =
    result.scenario.scenarioId ||
    `scenario-${result.scenario.issueKey}-${Date.now()}`;
  const name = (customName || result.scenario.name || `${result.scenario.issueKey} Scenario`).trim();
  return {
    scenarioId: id,
    name,
    savedAt: result.simulatedAt,
    mode: result.mode,
    scenario: {
      ...result.scenario,
      scenarioId: id,
      name,
    },
    summary: {
      issueKey: result.scenario.issueKey,
      baselineScore: result.comparison.baselineScore,
      simulatedScore: result.comparison.simulatedScore,
      riskDelta: result.comparison.riskDelta,
      simulatedRiskLevel: result.comparison.simulatedRiskLevel,
      confidenceLevel: result.comparison.simulatedConfidenceLevel,
      affectedTeamsCount: result.simulatedAnalysis.stats.affectedTeamsCount,
      newlyAffectedCount: result.comparison.newlyAffectedEntities.length,
    },
  };
}

export { normalizeWhatIfScenario };
