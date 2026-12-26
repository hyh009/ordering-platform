/**
 * The suite config: what a batch of goals is drawn from. The rules are the
 * shared contract's; the rest is the CLI's and the shipped templates'.
 */

import { createHash } from 'node:crypto';

import {
  aiOrderingEvalEndTypes,
  aiOrderingEvalNameSchema,
  aiOrderingEvalRuleActionSchema,
  supportedLocales,
} from '@repo/shared';
import { BUILT_IN_RULES } from '@src/modules/aiOrdering/evaluation/generator/builtIns';
import { z } from 'zod';

/** An order of this many lines still fits the goal's step and cart limits. */
const MAX_LINES = 25;

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\w-]+$/, 'Use letters, digits, "_" or "-".');
const weightSchema = z.number().positive();

const ruleSchema = z.strictObject({
  id: idSchema,
  name: aiOrderingEvalNameSchema,
  action: aiOrderingEvalRuleActionSchema,
});

const expectedLineSchema = z.strictObject({
  productId: z.string().min(1).max(120),
  qty: z.number().int().min(1).max(99).default(1),
  optionIds: z.array(z.string().min(1).max(120)).max(30).default([]),
});

const pinnedSchema = z
  .strictObject({
    id: idSchema,
    repeats: z.number().int().min(1).max(100).optional(),
    script: z.string().trim().min(1).max(2000),
    end: z.enum(aiOrderingEvalEndTypes),
    expectedCart: z.array(expectedLineSchema).max(50).optional(),
    answers: z
      .array(
        z.strictObject({
          productId: z.string().min(1).max(120),
          modifierId: z.string().min(1).max(120),
          optionIds: z.array(z.string().min(1).max(120)).max(30),
        }),
      )
      .max(50)
      .optional(),
  })
  .refine(
    (pinned) =>
      (pinned.end !== 'abandon' && pinned.end !== 'question') ||
      !pinned.expectedCart?.length,
    'An abandon or question case ends with an empty cart.',
  );

function findDuplicate(values: string[]): string | undefined {
  return values.find((value, index) => values.indexOf(value) !== index);
}

export const generatorConfigSchema = z
  .strictObject({
    id: idSchema,
    seed: z.number().int(),
    cases: z.strictObject({
      sampled: z.number().int().min(0).max(1000),
      repeats: z.number().int().min(1).max(100).default(1),
    }),
    /** Replaces the computed turn limit of every goal. */
    maxTurns: z.number().int().min(1).max(100).optional(),
    locale: z.enum(supportedLocales),
    items: z.strictObject({
      sizes: z
        .array(
          z.strictObject({
            id: idSchema,
            lines: z
              .tuple([
                z.number().int().min(1).max(MAX_LINES),
                z.number().int().min(1).max(MAX_LINES),
              ])
              .refine(([min, max]) => min <= max, 'lines is [min, max].'),
            weight: weightSchema,
          }),
        )
        .min(1),
      qty: z
        .array(
          z.strictObject({
            value: z.number().int().min(1).max(99),
            weight: weightSchema,
          }),
        )
        .min(1)
        .default([
          { value: 1, weight: 1 },
          { value: 2, weight: 1 },
        ]),
    }),
    /** The rules drawn from, each once. Left out, the built-in ones. */
    rules: z.array(ruleSchema).default(() => [...BUILT_IN_RULES]),
    pinned: z.array(pinnedSchema).default([]),
    simulator: z
      .strictObject({ provider: z.string().min(1), model: z.string().min(1) })
      .optional(),
  })
  .superRefine((config, ctx) => {
    const lists: [string, string[]][] = [
      ['size', config.items.sizes.map((size) => size.id)],
      ['rule', config.rules.map((rule) => rule.id)],
      ['pinned case', config.pinned.map((pinned) => pinned.id)],
    ];

    for (const [kind, ids] of lists) {
      const duplicate = findDuplicate(ids);

      if (duplicate !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate ${kind} id: ${duplicate}`,
        });
      }
    }
  });

export type GeneratorConfigInput = z.input<typeof generatorConfigSchema>;
export type GeneratorConfig = z.output<typeof generatorConfigSchema>;
export type GeneratorPinned = GeneratorConfig['pinned'][number];

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`)
      .join(',')}}`;
  }

  return JSON.stringify(value);
}

export function hashGeneratorConfig(config: GeneratorConfig): string {
  return createHash('sha256')
    .update(stableStringify(config))
    .digest('hex')
    .slice(0, 12);
}
