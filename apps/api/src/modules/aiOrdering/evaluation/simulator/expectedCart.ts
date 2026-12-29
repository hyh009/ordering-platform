/**
 * The cart a goal expects and how carts are compared with it, shared by the
 * grade of a finished conversation and the difference shown in a turn prompt.
 */

import { createSimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type { PublicMenuDto } from '@repo/shared';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorExpectedLine,
  SimulatorGoal,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** A line with the product's option defaults filled in. */
export type ResolvedCartLine = Required<SimulatorExpectedLine>;

export function resolveLines(
  lines: SimulatorExpectedLine[],
  menu: SimulatorMenu,
): ResolvedCartLine[] {
  return lines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    optionIds: menu.effectiveOptionIds(line.productId, line.optionIds ?? []),
  }));
}

/**
 * The guest's cart as the goal says it should end: that of the last step which
 * states one. Unknown when none does, or when a later `order` or `landmine`
 * step changes the cart without saying what it becomes. A guest who abandons
 * ends with an empty cart unless the `end` step says otherwise.
 */
export function expectedFinalCart(
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): ResolvedCartLine[] | undefined {
  let expected: SimulatorExpectedLine[] | undefined;

  for (const step of goal.steps) {
    if (step.expectedCart) {
      expected = step.expectedCart;
    } else if (step.kind === 'end' && goal.endType === 'abandon') {
      expected = [];
    } else if (step.kind === 'order' || step.kind === 'landmine') {
      expected = undefined;
    }
  }

  return expected
    ? resolveLines(expected, createSimulatorMenu(menu, goal.locale))
    : undefined;
}

/**
 * One line per product and option set, quantities summed, so line order and
 * splits do not count. Keeps the order in which each was first seen.
 */
export function sumLines(
  lines: ResolvedCartLine[],
): Map<string, ResolvedCartLine> {
  const result = new Map<string, ResolvedCartLine>();

  for (const line of lines) {
    const key = JSON.stringify([line.productId, line.optionIds]);
    const quantity = (result.get(key)?.quantity ?? 0) + line.quantity;
    result.set(key, { ...line, quantity });
  }

  return result;
}
