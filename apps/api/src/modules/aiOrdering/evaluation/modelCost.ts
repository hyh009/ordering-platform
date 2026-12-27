/** Money from token counts. Worked out when read; only tokens are stored. */

import { AI_MODEL_PRICES } from '@src/modules/aiOrdering/evaluation/modelPrices';

import type { SimulatorUsageTotals } from '@src/modules/aiOrdering/evaluation/simulator/types';

/**
 * The approximate cost in USD. `model` is `provider/model`. `null` when it is
 * not known: the model has no price, or no call reported its usage.
 */
export function aiModelCostUsd(
  model: string,
  totals: SimulatorUsageTotals,
): number | null {
  if (!Object.hasOwn(AI_MODEL_PRICES, model)) {
    return null;
  }

  if (totals.calls > 0 && totals.callsWithoutUsage === totals.calls) {
    return null;
  }

  const price = AI_MODEL_PRICES[model as keyof typeof AI_MODEL_PRICES];

  return (
    (totals.inputTokens * price.input + totals.outputTokens * price.output) /
    1_000_000
  );
}
