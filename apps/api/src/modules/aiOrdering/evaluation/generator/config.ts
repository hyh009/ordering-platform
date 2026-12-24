/**
 * The suite config: what a batch of goals is drawn from. Validated here until
 * the admin API accepts one and the schema moves to the shared contracts.
 */

import { createHash } from 'node:crypto';

import { aiOrderingEvalEndTypes, supportedLocales } from '@repo/shared';
import { z } from 'zod';

export const AI_ORDERING_EVAL_FEATURES = [
  'required_modifier',
  'multi_select',
  'no_modifiers',
  'similar_name',
  'sold_out_product',
  'sold_out_option',
] as const;

export type GeneratorFeature = (typeof AI_ORDERING_EVAL_FEATURES)[number];

/** An order of this many lines still fits the goal's step and cart limits. */
const MAX_LINES = 25;

const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\w-]+$/, 'Use letters, digits, "_" or "-".');
const weightSchema = z.number().positive();

const targetSchema = z.enum(['last', 'random']).default('last');

/** The platform's landmine primitives. Rules only refer to them. */
const opSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('clearAndRestart') }),
  z.strictObject({ op: z.literal('replaceItem'), target: targetSchema }),
  z.strictObject({ op: z.literal('removeItem'), target: targetSchema }),
  z.strictObject({
    op: z.literal('changeQuantity'),
    target: targetSchema,
    value: z
      .number()
      .int()
      .min(-98)
      .max(98)
      .refine((value) => value !== 0, 'value must not be 0.')
      .default(1),
  }),
  z
    .strictObject({
      op: z.literal('setQuantity'),
      target: targetSchema,
      /** What the item is first ordered at. Left out, the drawn quantity stays. */
      from: z.number().int().min(1).max(99).optional(),
      value: z.number().int().min(1).max(99).default(3),
    })
    .refine((op) => op.from !== op.value, 'from and value must differ.'),
  z.strictObject({ op: z.literal('changeOption'), target: targetSchema }),
  z.strictObject({ op: z.literal('insertQuestion') }),
]);

/** The knobs and end type a rule may set. A new kind of knob needs code. */
const ruleSettingsSchema = z.strictObject({
  delivery: z.enum(['all_at_once', 'one_by_one']).optional(),
  naming: z.enum(['exact', 'casual']).optional(),
  tone: z.enum(['polite', 'brief', 'chatty']).optional(),
  options: z.enum(['say_all', 'wait_to_be_asked']).optional(),
  endType: z.enum(aiOrderingEvalEndTypes).optional(),
});

const ruleSchema = z.strictObject({
  id: idSchema,
  weight: weightSchema.default(1),
  /** `feature:<id>` the menu must have for the rule to be picked. */
  requires: z
    .array(z.enum(AI_ORDERING_EVAL_FEATURES.map((f) => `feature:${f}`)))
    .optional(),
  set: ruleSettingsSchema.optional(),
  ops: z.array(opSchema).max(3).optional(),
});

const groupSchema = z.strictObject({
  id: idSchema,
  mode: z.enum(['random', 'balanced']),
  /** Balanced mode always follows the weights; this only says so. */
  balanceBy: z.literal('weight').optional(),
  pick: z.number().int().min(1).max(10).default(1),
  chance: z.number().min(0).max(1).default(1),
  tag: idSchema.optional(),
  rules: z.array(ruleSchema).min(1),
});

const constraintSchema = z.strictObject({
  when: z.string().min(1),
  excludes: z.array(z.string().min(1)).min(1),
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
    /** Chinese measure words; `match` is looked for in product and category names. */
    measureWords: z
      .strictObject({
        default: z.string().min(1).max(4).default('份'),
        rules: z
          .array(
            z.strictObject({
              match: z.string().min(1),
              word: z.string().min(1).max(4),
            }),
          )
          .default([]),
      })
      .default({ default: '份', rules: [] }),
    groups: z.array(groupSchema).default([]),
    constraints: z.array(constraintSchema).default([]),
    pinned: z.array(pinnedSchema).default([]),
    simulator: z
      .strictObject({ provider: z.string().min(1), model: z.string().min(1) })
      .optional(),
  })
  .superRefine((config, ctx) => {
    const lists: [string, string[]][] = [
      ['size', config.items.sizes.map((size) => size.id)],
      ['group', config.groups.map((group) => group.id)],
      [
        'rule',
        config.groups.flatMap((group) => group.rules.map((rule) => rule.id)),
      ],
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

    // A goal's rule list is capped by the contract.
    if (config.groups.reduce((sum, group) => sum + group.pick, 0) > 50) {
      ctx.addIssue({
        code: 'custom',
        message: 'Groups pick more than 50 rules.',
      });
    }

    const targets = config.constraints.flatMap((constraint) => [
      constraint.when,
      ...constraint.excludes,
    ]);

    for (const target of targets) {
      if (target.startsWith('feature:')) {
        const feature = target.slice('feature:'.length);

        if (
          !(AI_ORDERING_EVAL_FEATURES as readonly string[]).includes(feature)
        ) {
          ctx.addIssue({
            code: 'custom',
            message: `Unknown feature in a constraint: ${target}`,
          });
        }
      } else if (
        !config.groups.some((group) =>
          group.rules.some((rule) => matchesRule(target, group.id, rule.id)),
        )
      ) {
        ctx.addIssue({
          code: 'custom',
          message: `Constraint target matches no rule: ${target}`,
        });
      }
    }

    for (const constraint of config.constraints) {
      if (
        constraint.when.startsWith('feature:') &&
        constraint.excludes.some((target) => target.startsWith('feature:'))
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'A constraint cannot exclude a feature from a feature.',
        });
      }
    }
  });

/** `*` matches any run of characters, against `rule` or `group:rule`. */
export function matchesRule(
  target: string,
  groupId: string,
  ruleId: string,
): boolean {
  const pattern = new RegExp(
    `^${target
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  );

  return pattern.test(ruleId) || pattern.test(`${groupId}:${ruleId}`);
}

export type GeneratorConfigInput = z.input<typeof generatorConfigSchema>;
export type GeneratorConfig = z.output<typeof generatorConfigSchema>;
export type GeneratorGroup = GeneratorConfig['groups'][number];
export type GeneratorRule = GeneratorGroup['rules'][number];
export type GeneratorOp = NonNullable<GeneratorRule['ops']>[number];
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
