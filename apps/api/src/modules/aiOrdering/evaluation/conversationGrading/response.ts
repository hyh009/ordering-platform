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
import { preprocessGradingAnswer } from '@src/modules/aiOrdering/evaluation/conversationGrading/preprocess';
import { fitProblemToType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problem';
import { z } from 'zod';

import type { AiOrderingEvalGradeResult } from '@src/models/aiOrderingEval/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';

/** Strict mode takes only objects with every property required, and no other. */
const strictObject = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

const nullable = (schema: Record<string, unknown>) => ({
  anyOf: [schema, { type: 'null' }],
});

/** `productCodes` are the codes the prompt listed for the run's menu. */
export function gradingResponseSchema(
  types: AiOrderingEvalProblemType[],
  productCodes: string[],
): Record<string, unknown> {
  return strictObject({
    guestValid: { type: 'boolean' },
    guestReason: nullable({ type: 'string' }),
    problems: {
      type: 'array',
      items: strictObject({
        type: { type: 'string', enum: types.map((type) => type.id) },
        level: nullable({
          type: 'string',
          enum: [...aiOrderingEvalProblemLevels],
        }),
        who: { type: 'string', enum: [...aiOrderingEvalProblemSides] },
        firstTurn: { type: 'integer' },
        lastTurn: { type: 'integer' },
        // An empty enum is not a valid schema.
        product:
          productCodes.length > 0
            ? nullable({ type: 'string', enum: productCodes })
            : { type: 'null' },
        kind: nullable({ type: 'string' }),
        reason: { type: 'string' },
      }),
    },
  });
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
    guestReason: z
      .string()
      .trim()
      .transform(cut(AI_ORDERING_EVAL_GRADE_LIMITS.reasonLength))
      .nullish(),
    problems: z
      .array(
        z
          .object({
            type: z.string(),
            level: z.enum(aiOrderingEvalProblemLevels).nullish(),
            who: z.enum(aiOrderingEvalProblemSides),
            firstTurn: turn,
            lastTurn: turn,
            product: z.string().nullish(),
            // An over-long text is cut, not refused: only its end is lost.
            kind: z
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
  const answer = answerSchema(turnCount).parse(
    JSON.parse(preprocessGradingAnswer(text)),
  );
  const toProductSubject = (subject: string) =>
    subject === AI_ORDERING_EVAL_NO_PRODUCT ? subject : productIds.get(subject);

  return {
    guestValid: answer.guestValid,
    ...(!answer.guestValid && answer.guestReason
      ? { guestReason: answer.guestReason }
      : {}),
    problems: answer.problems.map(({ product, kind, ...problem }) => {
      // The answer's two fields are the stored one: which is read is the type's.
      const countedPer = types.find(
        ({ id }) => id === problem.type,
      )?.countedPer;
      const subject =
        countedPer === 'product'
          ? (product ?? AI_ORDERING_EVAL_NO_PRODUCT)
          : kind;

      return fitProblemToType({ ...problem, subject }, types, {
        toProductSubject,
        refuse: (message) => {
          throw new Error(message);
        },
      });
    }),
  };
}
