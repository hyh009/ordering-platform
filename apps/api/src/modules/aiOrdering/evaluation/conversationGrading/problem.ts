/**
 * What a listed problem holds, by its type. The model's answer and the admin's
 * list are both read through this.
 */

import type { AiOrderingEvalProblem } from '@src/models/aiOrderingEval/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';

/**
 * The problem with what its type needs and nothing else. `toProductSubject`
 * reads the caller's reference to a product, or `undefined` for one it does not
 * know. `refuse` throws the caller's own error.
 */
export function fitProblemToType(
  problem: Omit<AiOrderingEvalProblem, 'level' | 'subject'> & {
    level?: AiOrderingEvalProblem['level'] | null | undefined;
    subject?: string | null | undefined;
  },
  types: AiOrderingEvalProblemType[],
  {
    toProductSubject,
    refuse,
  }: {
    toProductSubject: (subject: string) => string | undefined;
    refuse: (message: string) => never;
  },
): AiOrderingEvalProblem {
  const type =
    types.find((candidate) => candidate.id === problem.type) ??
    refuse(`Unknown problem type: ${problem.type}`);
  const hasLevels = 'levels' in type.deduction;

  if (hasLevels && !problem.level) refuse(`A ${type.id} problem has no level`);

  let subject: string | undefined;

  if (type.countedPer === 'product') {
    subject =
      toProductSubject(problem.subject ?? '') ??
      refuse(`Unknown product: ${problem.subject || '(none)'}`);
  } else if (type.countedPer === 'kind') {
    subject = problem.subject || refuse(`A ${type.id} problem has no subject`);
  }

  return {
    type: type.id,
    ...(hasLevels && problem.level ? { level: problem.level } : {}),
    who: problem.who,
    firstTurn: problem.firstTurn,
    lastTurn: problem.lastTurn,
    reason: problem.reason,
    ...(subject ? { subject } : {}),
  };
}
