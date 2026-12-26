import { z } from 'zod';

import {
  aiOrderingEvalNameSchema,
  aiOrderingEvalRefIdSchema,
  aiOrderingEvalStoredId,
  aiOrderingEvalStyles,
} from './aiOrderingEval.js';

import type { ApiSuccessResponse } from './api.js';
import type { LocalizedStringDto } from './metadata.js';

// The rules and groups a batch of goals is drawn from. A rule is one action;
// a group is a named list of rules. Platform super admins only.

const idSchema = z.string().trim().min(1).max(120);

/** An order of this many lines still fits a goal's step and cart limits. */
export const AI_ORDERING_EVAL_MAX_ORDER_SIZE = 25;

/**
 * One thing the guest does along the way, in words. It must not change what the
 * guest ends up with.
 */
const instructionActionSchema = z.strictObject({
  kind: z.literal('instruction'),
  text: z.string().trim().min(1).max(500),
  /** The list to buy must then hold a product with an option to change. */
  needsOptions: z.boolean().optional(),
});

const orderSizeSchema = z
  .number()
  .int()
  .min(1)
  .max(AI_ORDERING_EVAL_MAX_ORDER_SIZE);

/** How many different products the guest orders. */
const orderSizeActionSchema = z
  .strictObject({
    kind: z.literal('order_size'),
    min: orderSizeSchema,
    max: orderSizeSchema,
  })
  .refine(({ min, max }) => min <= max, {
    message: 'min must not be above max.',
    path: ['max'],
  });

const styleAction = <
  Style extends keyof typeof aiOrderingEvalStyles,
  Values extends (typeof aiOrderingEvalStyles)[Style],
>(
  style: Style,
  values: Values,
) =>
  z.strictObject({
    kind: z.literal('style'),
    style: z.literal(style),
    value: z.enum(values),
  });

export const aiOrderingEvalRuleActionSchema = z.discriminatedUnion('kind', [
  /** An ordinary order: nothing happens along the way. */
  z.strictObject({ kind: z.literal('plain') }),
  z.strictObject({ kind: z.literal('sold_out') }),
  instructionActionSchema,
  orderSizeActionSchema,
  z.discriminatedUnion('style', [
    styleAction('delivery', aiOrderingEvalStyles.delivery),
    styleAction('naming', aiOrderingEvalStyles.naming),
    styleAction('tone', aiOrderingEvalStyles.tone),
    styleAction('options', aiOrderingEvalStyles.options),
  ]),
]);

/** The whole editable part of a rule: creating and replacing send the same. */
export const saveAiOrderingEvalRuleRequestSchema = z.object({
  name: aiOrderingEvalNameSchema,
  /** The kinds a custom rule can have. */
  action: z.discriminatedUnion('kind', [
    instructionActionSchema,
    orderSizeActionSchema,
  ]),
});

/** The whole editable part of a group. Without `storeId` it is shared. */
export const saveAiOrderingEvalGroupRequestSchema = z.object({
  name: aiOrderingEvalNameSchema,
  ruleIds: z
    .array(aiOrderingEvalRefIdSchema)
    .min(1)
    .max(50)
    .refine(
      (ids) => new Set(ids).size === ids.length,
      'ruleIds must be distinct.',
    ),
  storeId: idSchema.optional(),
});

export const listAiOrderingEvalGroupsQuerySchema = z.object({
  storeId: idSchema.optional(),
});

// No length limit: an id of any shape that names nothing is simply not found.
const pathIdSchema = z.string().transform(aiOrderingEvalStoredId);

export const aiOrderingEvalRuleParamsSchema = z.object({
  ruleId: pathIdSchema,
});

export const aiOrderingEvalGroupParamsSchema = z.object({
  groupId: pathIdSchema,
});

export type AiOrderingEvalRuleAction = z.infer<
  typeof aiOrderingEvalRuleActionSchema
>;
export type SaveAiOrderingEvalRuleRequest = z.infer<
  typeof saveAiOrderingEvalRuleRequestSchema
>;
export type SaveAiOrderingEvalGroupRequest = z.infer<
  typeof saveAiOrderingEvalGroupRequestSchema
>;
export type AiOrderingEvalRuleParams = z.infer<
  typeof aiOrderingEvalRuleParamsSchema
>;
export type AiOrderingEvalGroupParams = z.infer<
  typeof aiOrderingEvalGroupParamsSchema
>;

export type AiOrderingEvalRule = {
  id: string;
  name: string;
  action: AiOrderingEvalRuleAction;
};

export type AiOrderingEvalGroup = {
  id: string;
  name: string;
  ruleIds: string[];
  /** The only store that can use the group; absent, every store can. */
  storeId?: string;
};

/** `builtIn` rules and groups ship with the server and are read-only. */
export type AiOrderingEvalRuleDto = AiOrderingEvalRule & { builtIn: boolean };
export type AiOrderingEvalGroupDto = AiOrderingEvalGroup & {
  builtIn: boolean;
  /**
   * The store of a one-store group, filled when groups are listed and left out
   * when the store is gone.
   */
  storeName?: LocalizedStringDto;
  organizationId?: string;
};

export type ListAiOrderingEvalRulesSuccessResponse = ApiSuccessResponse<{
  rules: AiOrderingEvalRuleDto[];
}>;
export type SaveAiOrderingEvalRuleSuccessResponse = ApiSuccessResponse<{
  rule: AiOrderingEvalRuleDto;
}>;
export type ListAiOrderingEvalGroupsSuccessResponse = ApiSuccessResponse<{
  groups: AiOrderingEvalGroupDto[];
}>;
export type SaveAiOrderingEvalGroupSuccessResponse = ApiSuccessResponse<{
  group: AiOrderingEvalGroupDto;
}>;
export type DeleteAiOrderingEvalRuleSuccessResponse = ApiSuccessResponse<{
  id: string;
}>;
export type DeleteAiOrderingEvalGroupSuccessResponse = ApiSuccessResponse<{
  id: string;
}>;
