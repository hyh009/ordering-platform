/**
 * The shipped suite configs the admin API draws from. The JSON files are the
 * only copy: the CLI reads them by path, and the import here has `tsc` emit
 * them beside the compiled code.
 */

import {
  generatorConfigSchema,
  matchesRule,
} from '@src/modules/aiOrdering/evaluation/generator/config';
import largeOrders from '@src/modules/aiOrdering/evaluation/generator/examples/largeOrders.json';
import smallOrders from '@src/modules/aiOrdering/evaluation/generator/examples/smallOrders.json';

import type { AiOrderingEvalGoalTemplate } from '@repo/shared';
import type { GeneratorConfig } from '@src/modules/aiOrdering/evaluation/generator/config';

const TEMPLATES: Record<AiOrderingEvalGoalTemplate, unknown> = {
  small_orders: smallOrders,
  large_orders: largeOrders,
};

/** Takes out the sold-out rule, and the constraints that only named it. */
function withoutSoldOut(config: GeneratorConfig): GeneratorConfig {
  const groups = config.groups.map((group) => ({
    ...group,
    rules: group.rules.filter((rule) => rule.set?.endType !== 'sold_out'),
  }));
  const matches = (target: string) =>
    groups.some((group) =>
      group.rules.some((rule) => matchesRule(target, group.id, rule.id)),
    );

  return {
    ...config,
    groups,
    constraints: config.constraints.flatMap((constraint) => {
      const excludes = constraint.excludes.filter(matches);

      return matches(constraint.when) && excludes.length
        ? [{ ...constraint, excludes }]
        : [];
    }),
  };
}

export function templateConfig(
  template: AiOrderingEvalGoalTemplate,
  {
    seed,
    count,
    includeSoldOut,
  }: { seed: number; count: number; includeSoldOut: boolean },
): GeneratorConfig {
  const config = generatorConfigSchema.parse(TEMPLATES[template]);
  const drawn = { ...config, seed, cases: { sampled: count, repeats: 1 } };

  return includeSoldOut ? drawn : withoutSoldOut(drawn);
}
