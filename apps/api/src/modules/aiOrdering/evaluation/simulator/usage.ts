/** A conversation's token totals, from the model calls its record holds. */

import type {
  SimulatorUsageTotals,
  SimulatorModelCall,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

export function emptySimulatorUsageTotals(): SimulatorUsageTotals {
  return {
    calls: 0,
    callsWithoutUsage: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
}

export function totalSimulatorUsage(
  calls: Pick<SimulatorModelCall, 'usage'>[],
): SimulatorUsageTotals {
  const totals = emptySimulatorUsageTotals();

  for (const { usage } of calls) {
    totals.calls += 1;

    if (usage) {
      totals.inputTokens += usage.inputTokens;
      totals.outputTokens += usage.outputTokens;
    } else {
      totals.callsWithoutUsage += 1;
    }
  }

  return totals;
}
