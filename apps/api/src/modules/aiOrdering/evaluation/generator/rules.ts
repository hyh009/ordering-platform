/** Picking rules from groups: preconditions and exclusions first, then the draw. */

import { isChangeable } from '@src/modules/aiOrdering/evaluation/generator/catalog';
import { matchesRule } from '@src/modules/aiOrdering/evaluation/generator/config';
import {
  createBalancer,
  weightedOne,
} from '@src/modules/aiOrdering/evaluation/generator/draw';

import type {
  Catalog,
  CatalogProduct,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type {
  GeneratorConfig,
  GeneratorFeature,
  GeneratorGroup,
  GeneratorOp,
  GeneratorRule,
} from '@src/modules/aiOrdering/evaluation/generator/config';
import type { Random } from '@src/modules/aiOrdering/evaluation/generator/draw';
import type { SimulatorGoal } from '@src/modules/aiOrdering/evaluation/simulator/types';

/** The contract's cap on a goal's steps. */
const MAX_STEPS = 30;

export type PickedRule = { group: GeneratorGroup; rule: GeneratorRule };

/** What a goal has collected so far. */
export type GoalDraft = {
  picked: PickedRule[];
  settings: Partial<SimulatorGoal['knobs']> & {
    endType?: SimulatorGoal['endType'];
  };
  /** Real cart lines the goal will order; undefined before the size draw. */
  lines?: number;
};

export function draftOps(picked: PickedRule[]): GeneratorOp[] {
  return picked.flatMap((p) => p.rule.ops ?? []);
}

function excludedBy(
  config: GeneratorConfig,
  a: PickedRule,
  b: string | PickedRule,
): boolean {
  const matches = (target: string, value: string | PickedRule) =>
    typeof value === 'string'
      ? target === `feature:${value}`
      : matchesRule(target, value.group.id, value.rule.id);

  return config.constraints.some(
    ({ when, excludes }) =>
      (matches(when, a) && excludes.some((t) => matches(t, b))) ||
      (matches(when, b) && excludes.some((t) => matches(t, a))),
  );
}

/** Orderable products the picked rules allow. */
export function productPool(
  config: GeneratorConfig,
  catalog: Catalog,
  picked: PickedRule[],
): CatalogProduct[] {
  return catalog.orderable.filter(
    (product) =>
      !picked.some((rule) =>
        [...product.features].some((feature) =>
          excludedBy(config, rule, feature),
        ),
      ),
  );
}

function canApplyOps(
  catalog: Catalog,
  pool: CatalogProduct[],
  lines: number,
  ops: GeneratorOp[],
): boolean {
  if (ops.length === 0) {
    return true;
  }

  const destructive = ops.filter(
    (op) => op.op === 'removeItem' || op.op === 'clearAndRestart',
  ).length;
  const replacements = ops.filter((op) => op.op === 'replaceItem').length;
  const count = Math.min(lines, pool.length);

  return (
    count >= 1 &&
    count >= destructive + 1 &&
    // Each `from` needs a line of its own.
    count >= ops.filter((op) => op.op === 'setQuantity' && op.from).length &&
    // Every line one step, every op one, and room for a sold-out try and an end.
    count + ops.length + 2 <= MAX_STEPS &&
    (replacements === 0 || pool.length >= count + replacements) &&
    (!ops.some((op) => op.op === 'changeOption') ||
      pool.some((product) => product.modifiers.some(isChangeable)))
  );
}

function isEligible(
  config: GeneratorConfig,
  catalog: Catalog,
  draft: GoalDraft,
  candidate: PickedRule,
): boolean {
  const { rule } = candidate;
  const settings: GoalDraft['settings'] = { ...draft.settings };

  for (const [knob, value] of Object.entries(rule.set ?? {})) {
    const current = settings[knob as keyof GoalDraft['settings']];

    if (current !== undefined && current !== value) {
      return false;
    }

    Object.assign(settings, { [knob]: value });
  }

  if (
    rule.requires?.some(
      (target) =>
        !catalog.features.has(
          target.slice('feature:'.length) as GeneratorFeature,
        ),
    ) ||
    draft.picked.some((other) => excludedBy(config, candidate, other))
  ) {
    return false;
  }

  const picked = [...draft.picked, candidate];
  const ops = draftOps(picked);

  // A disruption means "after this item", so it needs one item per message.
  if (ops.length && settings.delivery === 'all_at_once') {
    return false;
  }

  if (settings.endType === 'question') {
    return ops.length === 0 && catalog.orderable.length > 0;
  }

  const pool = productPool(config, catalog, picked);

  if (settings.endType === 'sold_out' && catalog.soldOutTargets.length === 0) {
    return false;
  }

  // A sold-out goal can do without real lines; the others cannot.
  if (pool.length === 0 && settings.endType !== 'sold_out') {
    return false;
  }

  return draft.lines === undefined
    ? true
    : canApplyOps(catalog, pool, draft.lines, ops);
}

export type GroupPicker = (
  random: Random,
  group: GeneratorGroup,
  draft: GoalDraft,
) => void;

export function createGroupPicker(
  config: GeneratorConfig,
  catalog: Catalog,
): GroupPicker {
  const balancers = new Map(
    config.groups.map((group) => [group.id, createBalancer()]),
  );

  return (random, group, draft) => {
    if (random() >= group.chance) {
      return;
    }

    const eligible = (rule: GeneratorRule) =>
      isEligible(config, catalog, draft, { group, rule });
    const add = (rule: GeneratorRule) => {
      draft.picked.push({ group, rule });
      Object.assign(draft.settings, rule.set);
    };
    const candidates = group.rules.filter(eligible);

    if (candidates.length === 0) {
      return;
    }

    if (group.mode === 'balanced') {
      balancers.get(group.id)!(random, candidates, group.pick, (rule) => {
        // Checked again: an earlier pick of this round may rule it out.
        if (!eligible(rule)) {
          return false;
        }

        add(rule);
        return true;
      });
      return;
    }

    let remaining = candidates;

    for (let count = 0; count < group.pick && remaining.length; count += 1) {
      const rule = weightedOne(random, remaining);
      add(rule);
      remaining = remaining.filter((r) => r !== rule && eligible(r));
    }
  };
}

/** End types first, then disruptions, then the rest: each narrows the next. */
export function groupOrder(groups: GeneratorGroup[]): {
  endGroups: GeneratorGroup[];
  otherGroups: GeneratorGroup[];
} {
  const setsEnd = (group: GeneratorGroup) =>
    group.rules.some((rule) => rule.set?.endType !== undefined);
  const disrupts = (group: GeneratorGroup) =>
    group.rules.some((rule) => rule.ops?.length);

  return {
    endGroups: groups.filter(setsEnd),
    otherGroups: groups
      .filter((group) => !setsEnd(group))
      .sort((a, b) => Number(disrupts(b)) - Number(disrupts(a))),
  };
}
