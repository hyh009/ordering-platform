/** Token counts and approximate money, as the eval pages write them. */

/** The smallest amount written; a positive one below it is not shown as 0. */
const SMALLEST_COST = 0.0001;
const COST_DIGITS = 4;

export function formatEvalTokens(count: number): string {
  return count.toLocaleString('en-US');
}

/** `unknown` is the caller's word for a cost that is not known. */
export function formatEvalCost(
  costUsd: number | null,
  unknown: string,
): string {
  if (costUsd === null) return unknown;

  if (costUsd > 0 && costUsd < SMALLEST_COST) return `< $${SMALLEST_COST}`;

  return `≈ $${costUsd.toLocaleString('en-US', {
    minimumFractionDigits: COST_DIGITS,
    maximumFractionDigits: COST_DIGITS,
  })}`;
}
