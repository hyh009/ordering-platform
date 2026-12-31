/**
 * What each grader answers: the JSON schema sent with the request, and the
 * reading of the answer. The answer is checked again here, since a schema on
 * the request is not a promise about what comes back.
 */

import {
  AI_ORDERING_EVAL_GRADE_LIMITS,
  AI_ORDERING_EVAL_NO_PRODUCT,
  aiOrderingEvalProblemLevels,
} from '@repo/shared';
import { preprocessGradingAnswer } from '@src/modules/aiOrdering/evaluation/conversationGrading/preprocess';
import { fitProblemToType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problem';
import { z } from 'zod';

import type {
  AiOrderingEvalGradeResult,
  AiOrderingEvalProblem,
} from '@src/models/aiOrderingEval/model';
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

export function guestResponseSchema(): Record<string, unknown> {
  return strictObject({
    guestValid: { type: 'boolean' },
    guestReason: nullable({ type: 'string' }),
  });
}

/** `productCodes` are the codes the prompt listed for the run's menu. */
export function assistantResponseSchema(
  types: AiOrderingEvalProblemType[],
  productCodes: string[],
): Record<string, unknown> {
  return strictObject({
    problems: {
      type: 'array',
      items: strictObject({
        type: { type: 'string', enum: types.map((type) => type.id) },
        level: nullable({
          type: 'string',
          enum: [...aiOrderingEvalProblemLevels],
        }),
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

const guestAnswerSchema = z.object({
  guestValid: z.boolean(),
  guestReason: z
    .string()
    .trim()
    .transform(cut(AI_ORDERING_EVAL_GRADE_LIMITS.guestReasonLength))
    .nullish(),
});

/** `turnCount` is the conversation's: a problem cannot be outside it. */
const assistantAnswerSchema = (turnCount: number) => {
  const turn = z
    .number()
    .int()
    .min(1)
    .max(Math.min(turnCount, AI_ORDERING_EVAL_GRADE_LIMITS.turnNumber));

  return z.object({
    problems: z
      .array(
        z
          .object({
            type: z.string(),
            level: z.enum(aiOrderingEvalProblemLevels).nullish(),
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

const readJson = (text: string): unknown =>
  JSON.parse(preprocessGradingAnswer(text));

/** The guest grader's answer. Throws when it is malformed. */
export function parseGuestResponse(
  text: string,
): Pick<AiOrderingEvalGradeResult, 'guestValid' | 'guestReason'> {
  const answer = guestAnswerSchema.parse(readJson(text));

  return {
    guestValid: answer.guestValid,
    ...(!answer.guestValid && answer.guestReason
      ? { guestReason: answer.guestReason }
      : {}),
  };
}

/**
 * The assistant grader's problems as stored ones. `productIds` maps the codes
 * the prompt listed to product ids. Throws when the answer is malformed.
 */
export function parseAssistantResponse(
  text: string,
  types: AiOrderingEvalProblemType[],
  productIds: ReadonlyMap<string, string>,
  turnCount: number,
): AiOrderingEvalProblem[] {
  const answer = assistantAnswerSchema(turnCount).parse(readJson(text));
  const toProductSubject = (subject: string) =>
    subject === AI_ORDERING_EVAL_NO_PRODUCT ? subject : productIds.get(subject);

  return answer.problems.map(({ product, kind, ...problem }) => {
    // The answer's two fields are the stored one: which is read is the type's.
    const countedPer = types.find(({ id }) => id === problem.type)?.countedPer;
    const subject =
      countedPer === 'product'
        ? (product ?? AI_ORDERING_EVAL_NO_PRODUCT)
        : kind;

    return fitProblemToType({ ...problem, who: 'assistant', subject }, types, {
      toProductSubject,
      refuse: (message) => {
        throw new Error(message);
      },
    });
  });
}
