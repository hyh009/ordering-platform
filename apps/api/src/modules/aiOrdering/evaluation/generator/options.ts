/**
 * How the options of a line are chosen, rotated so that every way of choosing
 * meets both "said up front" and "waits to be asked".
 */

import { availableOptions } from '@src/modules/aiOrdering/evaluation/generator/catalog';
import {
  leastUsed,
  pickOne,
  randomInt,
} from '@src/modules/aiOrdering/evaluation/generator/draw';

import type {
  CatalogModifier,
  CatalogOption,
  CatalogProduct,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type { Random } from '@src/modules/aiOrdering/evaluation/generator/draw';
import type { SimulatorKnobs } from '@src/modules/aiOrdering/evaluation/simulator/types';

export const OPTION_CHOICES = [
  'optional_none',
  'optional_one',
  'optional_max',
  'required_default',
  'required_non_default',
] as const;

export type OptionChoice = (typeof OPTION_CHOICES)[number];
export type SaidMode = SimulatorKnobs['options'];

export type LineChoice = {
  modifier: CatalogModifier;
  kind: OptionChoice;
  optionIds: string[];
};

/** The contract's cap on one line's and one answer's option ids. */
const MAX_OPTION_IDS = 30;

export type OptionUsage = {
  /** Committed uses of a choice said this way. */
  pairs: Map<string, number>;
  options: Map<string, number>;
};

export function pairKey(kind: OptionChoice, said: SaidMode): string {
  return `${kind}|${said}`;
}

function sameSet(a: CatalogOption[], b: CatalogOption[]): boolean {
  return a.length === b.length && a.every((option) => b.includes(option));
}

/** The sizes of a required selection that can differ from the defaults. */
function nonDefaultSizes(modifier: CatalogModifier): number[] {
  const available = availableOptions(modifier);
  const defaults = modifier.options.filter((option) => option.isDefault);
  const max = Math.min(modifier.maxSelect, available.length, MAX_OPTION_IDS);
  const sizes: number[] = [];

  for (let size = modifier.minSelect; size <= max; size += 1) {
    const onlyTheDefaults =
      size === available.length && sameSet(available, defaults);

    if (!onlyTheDefaults) {
      sizes.push(size);
    }
  }

  return sizes;
}

function defaultsAreValid(modifier: CatalogModifier): boolean {
  const defaults = modifier.options.filter((option) => option.isDefault);

  return (
    defaults.length >= modifier.minSelect &&
    defaults.length <= modifier.maxSelect &&
    defaults.every((option) => !option.isSoldOut)
  );
}

/** The ways this modifier can be chosen today. */
export function reachableChoices(modifier: CatalogModifier): OptionChoice[] {
  const available = availableOptions(modifier).length;

  if (modifier.minSelect === 0) {
    const max = Math.min(modifier.maxSelect, available);

    return [
      'optional_none',
      ...(max >= 1 ? (['optional_one'] as const) : []),
      ...(max >= 2 ? (['optional_max'] as const) : []),
    ];
  }

  return [
    ...(defaultsAreValid(modifier) ? (['required_default'] as const) : []),
    ...(nonDefaultSizes(modifier).length
      ? (['required_non_default'] as const)
      : []),
  ];
}

function selectOptions(
  random: Random,
  modifier: CatalogModifier,
  kind: OptionChoice,
  usage: OptionUsage,
): string[] {
  const uses = (option: CatalogOption) => usage.options.get(option.id) ?? 0;
  const available = leastUsed(random, availableOptions(modifier), uses);
  let selected: CatalogOption[];

  if (kind === 'optional_none') {
    selected = [];
  } else if (kind === 'optional_one') {
    selected = available.slice(0, 1);
  } else if (kind === 'optional_max') {
    selected = available.slice(0, Math.min(modifier.maxSelect, MAX_OPTION_IDS));
  } else if (kind === 'required_default') {
    selected = modifier.options.filter((option) => option.isDefault);
  } else {
    // Non-defaults first, so the selection differs from the defaults.
    selected = [...available]
      .sort((a, b) => Number(a.isDefault) - Number(b.isDefault))
      .slice(0, pickOne(random, nonDefaultSizes(modifier)));
  }

  for (const option of selected) {
    usage.options.set(option.id, uses(option) + 1);
  }

  return selected.map((option) => option.id);
}

/** Of the optional choices a guest does make, the share that takes the most. */
const OPTIONAL_MAX_SHARE = 0.3;

/**
 * The way furthest behind its share. A required choice splits evenly; an
 * optional one is left empty half the time, as most guests add nothing.
 */
function drawKind(
  random: Random,
  modifier: CatalogModifier,
  uses: (kind: OptionChoice) => number,
): OptionChoice | undefined {
  const reachable = reachableChoices(modifier);

  if (modifier.minSelect > 0 || reachable.length === 1) {
    return leastUsed(random, reachable, uses)[0];
  }

  const one = uses('optional_one');
  const max = uses('optional_max');
  const first = leastUsed(random, ['none', 'some'] as const, (side) =>
    side === 'none' ? uses('optional_none') : one + max,
  )[0];

  if (first === 'none') {
    return 'optional_none';
  }

  return reachable.includes('optional_max') &&
    max + 0.5 <= (one + max + 1) * OPTIONAL_MAX_SHARE
    ? 'optional_max'
    : 'optional_one';
}

/**
 * One choice per modifier of the product, preferring the pair furthest behind.
 * `pending` holds the pairs drawn for this goal and not yet committed.
 */
export function drawChoices(
  random: Random,
  product: CatalogProduct,
  said: SaidMode,
  usage: OptionUsage,
  pending: Map<string, number>,
): LineChoice[] {
  const choices: LineChoice[] = [];
  let optionCount = 0;

  for (const modifier of product.modifiers) {
    const uses = (kind: OptionChoice) => {
      const key = pairKey(kind, said);

      return (usage.pairs.get(key) ?? 0) + (pending.get(key) ?? 0);
    };
    const kind = drawKind(random, modifier, uses);

    if (!kind) {
      continue;
    }

    const optionIds = selectOptions(random, modifier, kind, usage).slice(
      0,
      MAX_OPTION_IDS - optionCount,
    );
    optionCount += optionIds.length;
    pending.set(
      pairKey(kind, said),
      (pending.get(pairKey(kind, said)) ?? 0) + 1,
    );
    choices.push({ modifier, kind, optionIds });
  }

  return choices;
}

export type GeneratorLine = {
  product: CatalogProduct;
  quantity: number;
  choices: LineChoice[];
};

export function drawQuantity(
  random: Random,
  quantities: readonly { value: number; weight: number }[],
): number {
  const total = quantities.reduce((sum, q) => sum + q.weight, 0);
  let remaining = random() * total;

  for (const quantity of quantities) {
    remaining -= quantity.weight;

    if (remaining < 0) {
      return quantity.value;
    }
  }

  return quantities[randomInt(random, 0, quantities.length - 1)]!.value;
}
