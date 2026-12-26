/**
 * The shipped suite configs the admin API draws from: order sizes and
 * quantities. The JSON files are the only copy: the CLI reads them by path, and
 * the import here has `tsc` emit them beside the compiled code.
 */

import { generatorConfigSchema } from '@src/modules/aiOrdering/evaluation/generator/config';
import largeOrders from '@src/modules/aiOrdering/evaluation/generator/examples/largeOrders.json';
import smallOrders from '@src/modules/aiOrdering/evaluation/generator/examples/smallOrders.json';

import type {
  AiOrderingEvalGoalTemplate,
  AiOrderingEvalRule,
} from '@repo/shared';
import type { GeneratorConfig } from '@src/modules/aiOrdering/evaluation/generator/config';

const TEMPLATES: Record<AiOrderingEvalGoalTemplate, unknown> = {
  small_orders: smallOrders,
  large_orders: largeOrders,
};

export function templateConfig(
  template: AiOrderingEvalGoalTemplate,
  {
    seed,
    count,
    rules,
  }: { seed: number; count: number; rules: AiOrderingEvalRule[] },
): GeneratorConfig {
  return {
    ...generatorConfigSchema.parse(TEMPLATES[template]),
    seed,
    cases: { sampled: count, repeats: 1 },
    rules,
  };
}
