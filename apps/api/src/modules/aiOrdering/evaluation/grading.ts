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
  PublicMenuDto,
} from '@repo/shared';
import type {
  SimulatorCartLine,
  SimulatorExpectedLine,
  SimulatorGoal,
  SimulatorStopReason,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** A line with the product's option defaults filled in. */
type ResolvedLine = Required<SimulatorExpectedLine>;

function resolveLines(
  lines: SimulatorExpectedLine[],
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): ResolvedLine[] {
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
 * step changes the cart without saying what it becomes. A guest who abandons
 * ends with an empty cart unless the `end` step says otherwise.
 */
export function expectedFinalCart(
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): ResolvedLine[] | undefined {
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

  return expected ? resolveLines(expected, goal, menu) : undefined;
}

/** Quantity per product and option set, so line order and splits do not count. */
function quantities(lines: ResolvedLine[]): Map<string, number> {
  const result = new Map<string, number>();

  for (const line of lines) {
    const key = JSON.stringify([line.productId, line.optionIds]);
    result.set(key, (result.get(key) ?? 0) + line.quantity);
  }

  return result;
}

/** The stops after which the cart shows what the conversation came to. */
const COMPARED_STOP_REASONS: ReadonlySet<SimulatorStopReason> = new Set([
  'done',
  'stalled',
  'budget_exceeded',
]);

/**
 * Compares the carts of a `finished` conversation whose goal says what to
 * expect and which stopped by `done`, `stalled` or `budget_exceeded`. Any other
 * one is ungraded, as nothing was really tested.
 */
export function gradeFinalCart(input: {
  status: AiOrderingEvalConversationStatus;
  stopReason?: SimulatorStopReason | undefined;
  goal: SimulatorGoal;
  menu: PublicMenuDto;
  finalOwnCart: SimulatorCartLine[];
}): AiOrderingEvalCartGrade {
  const expected =
    input.status === 'finished'
      ? expectedFinalCart(input.goal, input.menu)
      : undefined;

  if (
    !expected ||
    !input.stopReason ||
    !COMPARED_STOP_REASONS.has(input.stopReason)
  ) {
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
