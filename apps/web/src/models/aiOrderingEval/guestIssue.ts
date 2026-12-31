import { EVAL_BUILT_IN_RULE_LABELS } from './display';

import type { EvalGuestIssue } from './types';

type Message = { key: string; fallback: string };

export const EVAL_GUEST_ISSUE_TYPE_LABELS: Record<
  EvalGuestIssue['type'],
  Message
> = {
  missed: {
    key: 'admin.aiOrderingEval.grading.guestIssueType.missed',
    fallback: 'Missed the goal',
  },
  poor: {
    key: 'admin.aiOrderingEval.grading.guestIssueType.poor',
    fallback: 'Handled poorly',
  },
};

const STEP_KIND_LABELS: Record<
  NonNullable<EvalGuestIssue['stepKind']>,
  Message
> = {
  order: {
    key: 'admin.aiOrderingEval.grading.guestIssueTask.order',
    fallback: 'Order step',
  },
  landmine: {
    key: 'admin.aiOrderingEval.grading.guestIssueTask.landmine',
    fallback: 'One-off task',
  },
  question: {
    key: 'admin.aiOrderingEval.grading.guestIssueTask.question',
    fallback: 'Question step',
  },
  end: {
    key: 'admin.aiOrderingEval.grading.guestIssueTask.end',
    fallback: 'Ending step',
  },
};

const OUTSIDE_THE_GOAL: Message = {
  key: 'admin.aiOrderingEval.grading.guestIssueTask.outside',
  fallback: 'Outside the goal',
};

/**
 * What a guest issue is about: a message to translate, or a custom rule's own
 * name. A built-in rule is recorded by its English name, which is its fallback.
 */
export function toEvalGuestIssueTask({
  stepKind,
  ruleName,
}: EvalGuestIssue): Message | string {
  if (ruleName) {
    return (
      Object.values(EVAL_BUILT_IN_RULE_LABELS).find(
        (label) => label?.fallback === ruleName,
      ) ?? ruleName
    );
  }

  return stepKind ? STEP_KIND_LABELS[stepKind] : OUTSIDE_THE_GOAL;
}
