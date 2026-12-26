/**
 * What each goal tests, how many products it orders and how its guest says it:
 * tested rules are dealt evenly among those the menu allows, and order size
 * ranges and each style's values are spread evenly.
 */

import { aiOrderingEvalStyles } from '@repo/shared';
import { isChangeable } from '@src/modules/aiOrdering/evaluation/generator/catalog';
import {
  leastUsed,
  shuffle,
} from '@src/modules/aiOrdering/evaluation/generator/draw';

import type {
  AiOrderingEvalRule,
  AiOrderingEvalRuleAction,
  AiOrderingEvalStyle,
  AiOrderingEvalUncoveredReason,
} from '@repo/shared';
import type { Catalog } from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type { Random } from '@src/modules/aiOrdering/evaluation/generator/draw';
import type { SimulatorKnobs } from '@src/modules/aiOrdering/evaluation/simulator/types';

export const STYLES = Object.keys(
  aiOrderingEvalStyles,
) as AiOrderingEvalStyle[];

export const DEFAULT_KNOBS: SimulatorKnobs = {
  delivery: 'all_at_once',
  naming: 'exact',
  tone: 'polite',
  options: 'say_all',
};

/** A rule a goal tests: something to do, not a way or size of ordering. */
export type TestedRule = AiOrderingEvalRule & {
  action: Exclude<AiOrderingEvalRuleAction, { kind: 'style' | 'order_size' }>;
};

function isTested(rule: AiOrderingEvalRule): rule is TestedRule {
  return rule.action.kind !== 'style' && rule.action.kind !== 'order_size';
}

export type SizeRule = AiOrderingEvalRule & {
  action: Extract<AiOrderingEvalRuleAction, { kind: 'order_size' }>;
};

function isSize(rule: AiOrderingEvalRule): rule is SizeRule {
  return rule.action.kind === 'order_size';
}

/** Spreads the goals evenly over the selected order size rules. */
export function createSizeDrawer(rules: AiOrderingEvalRule[]) {
  const sizes = rules.filter(isSize);
  const used = new Map<string, number>();
  const seen = new Set<string>();

  return {
    draw(random: Random, tested: TestedRule | undefined): SizeRule | undefined {
      const uses = (rule: SizeRule) => used.get(rule.id) ?? 0;
      const seenWith = (rule: SizeRule) =>
        Number(seen.has(`${tested?.id}|${rule.id}`));
      const rule = shuffle(random, sizes).sort(
        (a, b) => uses(a) - uses(b) || seenWith(a) - seenWith(b),
      )[0];

      if (rule) {
        used.set(rule.id, uses(rule) + 1);
        seen.add(`${tested?.id}|${rule.id}`);
      }

      return rule;
    },
  };
}

/** Why no goal on this menu can test the rule; `undefined` if one can. */
function infeasibleReason(
  catalog: Catalog,
  { action }: TestedRule,
  includeSoldOut: boolean,
): AiOrderingEvalUncoveredReason | undefined {
  const { orderable, soldOutTargets } = catalog;

  // A sold-out goal can do without real lines; the others cannot.
  if (action.kind === 'sold_out') {
    if (!includeSoldOut) {
      return 'sold_out_not_included';
    }

    return soldOutTargets.length ? undefined : 'nothing_sold_out';
  }

  if (orderable.length === 0) {
    return 'menu_too_small';
  }

  return action.kind === 'instruction' &&
    action.needsOptions &&
    !orderable.some((product) => product.modifiers.some(isChangeable))
    ? 'no_changeable_option'
    : undefined;
}

/** Deals the tested rules evenly among those the menu allows. */
export function createRuleDealer(
  rules: AiOrderingEvalRule[],
  catalog: Catalog,
  includeSoldOut: boolean,
) {
  const tested = rules.filter(isTested);
  const reasons = new Map(
    tested.map((rule) => [
      rule.id,
      infeasibleReason(catalog, rule, includeSoldOut),
    ]),
  );
  const feasible = tested.filter((rule) => !reasons.get(rule.id));
  const dealt = new Map<string, number>();

  return {
    deal(random: Random): TestedRule | undefined {
      const rule = leastUsed(random, feasible, (r) => dealt.get(r.id) ?? 0)[0];

      if (rule) {
        dealt.set(rule.id, (dealt.get(rule.id) ?? 0) + 1);
      }

      return rule;
    },

    /** Why a tested rule is in no goal: a dealt one always is in its goal. */
    uncovered(ruleId: string): AiOrderingEvalUncoveredReason {
      return reasons.get(ruleId) ?? 'not_enough_goals';
    },
  };
}

const usageKey = (style: AiOrderingEvalStyle, value: string) =>
  `${style}:${value}`;

/** Draws each goal's knobs from the values the selected style rules name. */
export function createStyleDrawer(rules: AiOrderingEvalRule[]) {
  const values = Object.fromEntries(
    STYLES.map((style) => [
      style,
      [
        ...new Set(
          rules.flatMap(({ action }) =>
            action.kind === 'style' && action.style === style
              ? [action.value]
              : [],
          ),
        ),
      ],
    ]),
  ) as Record<AiOrderingEvalStyle, string[]>;
  const used = new Map<string, number>();
  const seen = new Set<string>();
  const drawn = new Set<string>();
  const uses = (style: AiOrderingEvalStyle, value: string) =>
    used.get(usageKey(style, value)) ?? 0;

  return {
    selected: STYLES.filter((style) => values[style].length),
    unselected: STYLES.filter((style) => !values[style].length),

    draw(random: Random, tested: TestedRule | undefined): SimulatorKnobs {
      const knobs: Record<AiOrderingEvalStyle, string> = { ...DEFAULT_KNOBS };

      for (const style of STYLES) {
        if (values[style].length) {
          const seenWith = (value: string) =>
            Number(seen.has(`${tested?.id}|${usageKey(style, value)}`));

          knobs[style] = shuffle(random, values[style]).sort(
            (a, b) =>
              uses(style, a) - uses(style, b) || seenWith(a) - seenWith(b),
          )[0]!;
        }

        drawn.add(usageKey(style, knobs[style]));
      }

      return knobs as SimulatorKnobs;
    },

    /** Counts a value the finished goal really uses. */
    commit(
      tested: TestedRule | undefined,
      style: AiOrderingEvalStyle,
      value: string,
    ): void {
      used.set(usageKey(style, value), uses(style, value) + 1);
      seen.add(`${tested?.id}|${usageKey(style, value)}`);
    },

    /** Why a style value is in no goal. */
    uncovered(
      style: AiOrderingEvalStyle,
      value: string,
    ): AiOrderingEvalUncoveredReason {
      return drawn.has(usageKey(style, value)) ? 'dropped' : 'not_enough_goals';
    },
  };
}
