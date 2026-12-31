/**
 * The arithmetic of a graded conversation: which of the listed problems count,
 * the score, and whether two results agree. No model sees any of it.
 */

import { aiOrderingEvalProblemLevels } from '@repo/shared';

import type {
  AiOrderingEvalGradeResult,
  AiOrderingEvalProblem,
} from '@src/models/aiOrderingEval/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';

const FULL_SCORE = 100;

const levelRank = (problem: AiOrderingEvalProblem) =>
  problem.level ? aiOrderingEvalProblemLevels.indexOf(problem.level) : 0;

/** What a repeat of a problem shares with it. The two sides never merge. */
function countingKey(
  problem: AiOrderingEvalProblem,
  type: AiOrderingEvalProblemType,
): string {
  const subject =
    type.countedPer === 'conversation'
      ? ''
      : (problem.subject ?? '').trim().toLowerCase();

  return JSON.stringify([problem.who, problem.type, subject]);
}

/**
 * The problems that count: of each repeat, the one at the worst level. A
 * problem of a type that is not in `types` does not count.
 */
export function countedProblems(
  problems: AiOrderingEvalProblem[],
  types: AiOrderingEvalProblemType[],
): Set<AiOrderingEvalProblem> {
  const worst = new Map<string, AiOrderingEvalProblem>();

  for (const problem of problems) {
    const type = types.find((candidate) => candidate.id === problem.type);

    if (!type) continue;

    const key = countingKey(problem, type);
    const kept = worst.get(key);

    if (!kept || levelRank(problem) > levelRank(kept)) {
      worst.set(key, problem);
    }
  }

  return new Set(worst.values());
}

/** The points each listed problem takes off the assistant, in list order. */
export function problemPoints(
  problems: AiOrderingEvalProblem[],
  types: AiOrderingEvalProblemType[],
): number[] {
  const counted = countedProblems(problems, types);

  return problems.map((problem) => {
    const type = types.find((candidate) => candidate.id === problem.type);

    if (!type || problem.who !== 'assistant' || !counted.has(problem)) {
      return 0;
    }

    if ('points' in type.deduction) return type.deduction.points;

    return problem.level ? type.deduction.levels[problem.level].points : 0;
  });
}

/** The assistant's score: 100 less the points, never below 0. */
export function assistantScore(
  problems: AiOrderingEvalProblem[],
  types: AiOrderingEvalProblemType[],
): number {
  const lost = problemPoints(problems, types).reduce((a, b) => a + b, 0);

  return Math.max(0, FULL_SCORE - lost);
}

/**
 * The same counted problems by type, who and level, and the same word on the
 * guest where both have one. Turns, reasons and subjects may differ.
 */
export function gradesAgree(
  first: AiOrderingEvalGradeResult,
  second: AiOrderingEvalGradeResult,
  types: AiOrderingEvalProblemType[],
): boolean {
  const shape = ({ problems }: AiOrderingEvalGradeResult) =>
    JSON.stringify(
      [...countedProblems(problems, types)]
        .map(({ type, who, level }) => `${type}|${who}|${level ?? ''}`)
        .sort(),
    );

  const guestDiffers =
    first.guestValid !== undefined &&
    second.guestValid !== undefined &&
    first.guestValid !== second.guestValid;

  return !guestDiffers && shape(first) === shape(second);
}
