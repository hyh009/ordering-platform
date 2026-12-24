/**
 * Grades a simulated conversation's final cart against what its goal expected.
 *
 * Computed when read, never stored, so a change to the rule applies to every
 * stored run.
 */

import { createSimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type {
  AiOrderingEvalCartGrade,
  AiOrderingEvalConversationStatus,
  AiOrderingEvalExpectedLineDto,
  PublicMenuDto,
} from '@repo/shared';
import type {
  SimulatorCartLine,
  SimulatorGoal,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

type Line = { productId: string; quantity: number; optionIds?: string[] };

function resolveLines(
  lines: Line[],
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): AiOrderingEvalExpectedLineDto[] {
  const simulatorMenu = createSimulatorMenu(menu, goal.locale);

  return lines.map((line) => ({
    productId: line.productId,
    quantity: line.quantity,
    optionIds: simulatorMenu.effectiveOptionIds(
      line.productId,
      line.optionIds ?? [],
    ),
  }));
}

/**
 * The guest's cart as the goal says it should end: that of the last step which
 * states one. Unknown when none does, or when a later `order` or `landmine`
 * step changes the cart without saying what it becomes.
 */
export function expectedFinalCart(
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): AiOrderingEvalExpectedLineDto[] | undefined {
  let expected: Line[] | undefined;

  for (const step of goal.steps) {
    if (step.expectedCart) {
      expected = step.expectedCart;
    } else if (step.kind === 'order' || step.kind === 'landmine') {
      expected = undefined;
    }
  }

  return expected ? resolveLines(expected, goal, menu) : undefined;
}

/** Quantity per product and option set, so line order and splits do not count. */
function quantities(
  lines: AiOrderingEvalExpectedLineDto[],
): Map<string, number> {
  const result = new Map<string, number>();

  for (const line of lines) {
    const key = JSON.stringify([line.productId, line.optionIds]);
    result.set(key, (result.get(key) ?? 0) + line.quantity);
  }

  return result;
}

/** Only a `finished` conversation is graded, whatever its stop reason. */
export function gradeFinalCart(input: {
  status: AiOrderingEvalConversationStatus;
  goal: SimulatorGoal;
  menu: PublicMenuDto;
  finalOwnCart: SimulatorCartLine[];
}): AiOrderingEvalCartGrade {
  const expected =
    input.status === 'finished'
      ? expectedFinalCart(input.goal, input.menu)
      : undefined;

  if (!expected) {
    return 'ungraded';
  }

  const wanted = quantities(expected);
  const got = quantities(
    resolveLines(input.finalOwnCart, input.goal, input.menu),
  );
  const matches =
    wanted.size === got.size &&
    [...wanted].every(([key, quantity]) => got.get(key) === quantity);

  return matches ? 'pass' : 'fail';
}
