/**
 * What the grading model answers: the JSON schema sent with the request, and
 * the reading of the answer. The answer is checked again here, since a schema
 * on the request is not a promise about what comes back.
 */

import {
  AI_ORDERING_EVAL_GRADE_LIMITS,
  AI_ORDERING_EVAL_NO_PRODUCT,
  aiOrderingEvalProblemLevels,
  aiOrderingEvalProblemSides,
} from '@repo/shared';
import { fitProblemToType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problem';
import { z } from 'zod';

import type { AiOrderingEvalGradeResult } from '@src/models/aiOrderingEval/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';

export function gradingResponseSchema(
  types: AiOrderingEvalProblemType[],
): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      guestValid: { type: 'boolean' },
      problems: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string', enum: types.map((type) => type.id) },
            level: { type: 'string', enum: [...aiOrderingEvalProblemLevels] },
            who: { type: 'string', enum: [...aiOrderingEvalProblemSides] },
            firstTurn: { type: 'integer' },
            lastTurn: { type: 'integer' },
            subject: { type: 'string' },
            reason: { type: 'string' },
          },
          required: ['type', 'who', 'firstTurn', 'lastTurn', 'reason'],
        },
      },
    },
    required: ['guestValid', 'problems'],
  };
}

/** A text cut to `limit`, never through the middle of a character. */
const cut = (limit: number) => (text: string) =>
  text.length <= limit
    ? text
    : text
        .slice(0, limit)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trim();

/** `turnCount` is the conversation's: a problem cannot be outside it. */
const answerSchema = (turnCount: number) => {
  const turn = z
    .number()
    .int()
    .min(1)
    .max(Math.min(turnCount, AI_ORDERING_EVAL_GRADE_LIMITS.turnNumber));

  return z.object({
    guestValid: z.boolean(),
    problems: z
      .array(
        z
          .object({
            type: z.string(),
            level: z.enum(aiOrderingEvalProblemLevels).nullish(),
            who: z.enum(aiOrderingEvalProblemSides),
            firstTurn: turn,
            lastTurn: turn,
            // An over-long text is cut, not refused: only its end is lost.
            subject: z
              .string()
              .trim()
              .transform(cut(AI_ORDERING_EVAL_GRADE_LIMITS.subjectLength))
              .nullish(),
            reason: z
              .string()
              .trim()
              .min(1)
              .transform(cut(AI_ORDERING_EVAL_GRADE_LIMITS.reasonLength)),
          })
          .refine((problem) => problem.lastTurn >= problem.firstTurn, {
            message: 'lastTurn is before firstTurn',
          }),
      )
      .max(AI_ORDERING_EVAL_GRADE_LIMITS.problems),
  });
};

/** The text of a JSON answer, without the code fence some models add. */
const unfenced = (text: string) =>
  text
    .trim()
    .replace(/^```(?:json)?\s*/, '')
    .replace(/\s*```$/, '');

/**
 * The model's answer as a stored result. `productIds` maps the codes the
 * prompt listed to product ids. Throws when the answer is malformed.
 */
export function parseGradingResponse(
  text: string,
  types: AiOrderingEvalProblemType[],
  productIds: ReadonlyMap<string, string>,
  turnCount: number,
): AiOrderingEvalGradeResult {
  const answer = answerSchema(turnCount).parse(JSON.parse(unfenced(text)));
  const toProductSubject = (subject: string) =>
    subject === AI_ORDERING_EVAL_NO_PRODUCT ? subject : productIds.get(subject);

  return {
    guestValid: answer.guestValid,
    problems: answer.problems.map((problem) =>
      fitProblemToType(problem, types, {
        toProductSubject,
        refuse: (message) => {
          throw new Error(message);
        },
      }),
    ),
  };
}
