/**
 * A guest issue as it is kept. A step number means something only inside its
 * own goal, so what the step is about is written beside it, by code.
 */

import { BUILT_IN_RULES } from '@src/modules/aiOrdering/evaluation/generator/builtIns';
import { STEP_TEMPLATES } from '@src/modules/aiOrdering/evaluation/generator/text';

import type { AiOrderingEvalRule } from '@repo/shared';
import type { AiOrderingEvalGuestIssue } from '@src/models/aiOrderingEval/model';
import type { SimulatorGoal } from '@src/modules/aiOrdering/evaluation/simulator/types';

/** How a one-off task step began before today's template. */
const EARLIER_TASK_PREFIXES = { 'zh-TW': '過程中：', en: 'Along the way: ' };

/** A rule's Mongo id: not a name anyone can read. */
const MONGO_ID = /^[0-9a-f]{24}$/i;

const taskName = (rule: AiOrderingEvalRule | undefined) =>
  rule?.action.kind === 'instruction' ? rule.name : undefined;

/**
 * The rule of a one-off task step. A goal drawn today records it. For an
 * earlier one it is the built-in task with the step's words, else the first of
 * the goal's rules, where the generator puts the tested one. `undefined` when
 * neither says.
 */
function taskRuleName(
  goal: SimulatorGoal,
  step: SimulatorGoal['steps'][number],
): string | undefined {
  if (step.ruleName) return step.ruleName;

  const prefix = [
    STEP_TEMPLATES[goal.locale].instruction(''),
    EARLIER_TASK_PREFIXES[goal.locale],
  ].find((candidate) => step.text.startsWith(candidate));
  const task = step.text.slice(prefix?.length ?? 0);
  const sameWords = BUILT_IN_RULES.find(
    ({ action }) => action.kind === 'instruction' && action.text === task,
  );

  if (sameWords) return sameWords.name;

  const [first] = goal.rules;
  const tasks = goal.steps.filter(({ kind }) => kind === 'landmine');

  // Only the generator orders the rules, and only one task can be the first's.
  if (goal.source !== 'sampled' || tasks.length !== 1 || !first) {
    return undefined;
  }

  // Goals stored earlier hold rule ids, later ones names.
  const builtIn = BUILT_IN_RULES.find(
    ({ id, name }) => id === first || name === first,
  );

  if (builtIn) return taskName(builtIn);

  return prefix && !MONGO_ID.test(first) ? first : undefined;
}

/** `step` counts from 1; a number that is no step of the goal is dropped. */
export function toGuestIssue(
  {
    type,
    step,
    reason,
  }: {
    type: AiOrderingEvalGuestIssue['type'];
    step?: number | null | undefined;
    reason: string;
  },
  goal: SimulatorGoal,
): AiOrderingEvalGuestIssue {
  const found = Number.isInteger(step) ? goal.steps[step! - 1] : undefined;

  if (!found) return { type, step: null, reason };

  const ruleName =
    found.kind === 'landmine' ? taskRuleName(goal, found) : undefined;

  return {
    type,
    step: step!,
    stepKind: found.kind,
    ...(ruleName ? { ruleName } : {}),
    reason,
  };
}
