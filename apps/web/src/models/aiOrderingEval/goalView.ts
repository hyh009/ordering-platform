import { toEvalCartLineViews } from './menuNames';

import type { EvalCartLineView, EvalMenuNames } from './menuNames';
import type { EvalGoal } from './types';

/** A goal as a reader sees it: what to buy, what else to do, how to say it. */
export type EvalGoalSummary = {
  /** `null` when the goal does not say how the cart should end. */
  list: EvalCartLineView[] | null;
  alongTheWay: string[];
  knobs: EvalGoal['knobs'];
  endType: EvalGoal['endType'];
  /** Choices held back until the assistant asks. */
  answers: { product: string; modifier: string; options: string[] }[];
};

export function toEvalGoalView(
  goal: EvalGoal,
  names: EvalMenuNames,
): EvalGoalSummary {
  const list = goal.steps.findLast((step) => step.expectedCart)?.expectedCart;
  // A sampled goal's order steps only say the list, except the sold-out item
  // wished for at the end. A pinned goal's step is its whole script.
  const alongTheWay = goal.steps.filter(
    (step, index) =>
      goal.source === 'pinned' ||
      step.kind !== 'order' ||
      (goal.endType === 'sold_out' && index === goal.steps.length - 1),
  );

  return {
    list: list ? toEvalCartLineViews(list, names) : null,
    alongTheWay: alongTheWay.map((step) => step.text),
    knobs: goal.knobs,
    endType: goal.endType,
    answers: (goal.answers ?? []).map((answer) => ({
      product: names.product(answer.productId),
      modifier: names.modifier(answer.modifierId),
      options: answer.optionIds.map(names.option),
    })),
  };
}
