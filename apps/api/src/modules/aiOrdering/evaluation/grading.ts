/**
 * Grades a simulated conversation's final cart against what its goal expected.
 *
 * Computed when read, never stored, so a change to the rule applies to every
 * stored run.
 */

import {
  expectedFinalCart,
  resolveLines,
  sumLines,
} from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';
import { createSimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type {
  AiOrderingEvalCartGrade,
  AiOrderingEvalConversationStatus,
  PublicMenuDto,
} from '@repo/shared';
import type {
  SimulatorCartLine,
  SimulatorGoal,
  SimulatorStopReason,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** The stops after which the cart shows what the conversation came to. */
const COMPARED_STOP_REASONS: ReadonlySet<SimulatorStopReason> = new Set([
  'done',
  'gave_up',
  'stalled',
  'budget_exceeded',
]);

/**
 * Whether a conversation really finished, so there is something for the
 * grading model to read: the same stops after which its cart is compared.
 */
export function isAiOrderingEvalGradeable(conversation: {
  status: AiOrderingEvalConversationStatus;
  stopReason?: SimulatorStopReason | undefined;
  turnCount: number;
}): boolean {
  return (
    conversation.status === 'finished' &&
    conversation.turnCount > 0 &&
    conversation.stopReason !== undefined &&
    COMPARED_STOP_REASONS.has(conversation.stopReason)
  );
}

/**
 * Compares the carts of a `finished` conversation whose goal says what to
 * expect and which stopped by `done`, `gave_up`, `stalled` or
 * `budget_exceeded`. Any other one is ungraded, as nothing was really tested.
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

  const wanted = sumLines(expected);
  const got = sumLines(
    resolveLines(
      input.finalOwnCart,
      createSimulatorMenu(input.menu, input.goal.locale),
    ),
  );
  const matches =
    wanted.size === got.size &&
    [...wanted].every(
      ([key, line]) => got.get(key)?.quantity === line.quantity,
    );

  return matches ? 'pass' : 'fail';
}
