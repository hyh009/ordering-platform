/**
 * How the guest's cart differs from what its goal expects, by id. Empty exactly
 * when the cart would grade `pass`.
 */

import {
  expectedFinalCart,
  resolveLines,
  sumLines,
} from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';

import type { PublicMenuDto } from '@repo/shared';
import type { ResolvedCartLine } from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorExpectedLine,
  SimulatorGoal,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** One modifier on which a cart line differs from the line it should be. */
type OptionDifference = {
  modifierId: string;
  wantedOptionIds: string[];
  haveOptionIds: string[];
};

export type GoalDiffLine = {
  productId: string;
  /** Of the cart line; of the goal line when it is `missing`. */
  optionIds: string[];
  /** The goal has this product on more than one line. */
  sharedProduct: boolean;
} & (
  | { kind: 'missing' | 'extra'; quantity: number }
  | { kind: 'quantity'; wanted: number; have: number }
  | ({ kind: 'option' } & OptionDifference)
);

/**
 * The cart a turn prompt is compared with, if it is to show a difference. Only
 * for a sampled goal that ends in a submitted order: a pinned script may have
 * the guest do anything on the way. With a `landmine` step the difference is
 * shown too, headed as what is left once that step is done (view.ts).
 */
export function shownGoalCart(
  goal: SimulatorGoal,
  menu: PublicMenuDto,
): ResolvedCartLine[] | undefined {
  const shown = goal.source === 'sampled' && goal.endType === 'complete';

  return shown ? expectedFinalCart(goal, menu) : undefined;
}

/**
 * The modifiers two lines of one product differ on, in the product's order.
 * `null` when they also differ by an option no modifier of the product has:
 * no modifier line could say that, so the two are not one line to change.
 */
function optionDifferences(
  wanted: ResolvedCartLine,
  have: ResolvedCartLine,
  menu: SimulatorMenu,
): OptionDifference[] | null {
  const modifiers = (
    menu.products.get(wanted.productId)?.modifierIds ?? []
  ).flatMap((id) => menu.modifiers.get(id) ?? []);
  const known = new Set(
    modifiers.flatMap((modifier) => modifier.options.map((o) => o.id)),
  );
  const unknown = (line: ResolvedCartLine) =>
    JSON.stringify(line.optionIds.filter((id) => !known.has(id)));

  if (unknown(wanted) !== unknown(have)) {
    return null;
  }

  return modifiers
    .map((modifier) => {
      const picked = (line: ResolvedCartLine) =>
        line.optionIds.filter((id) =>
          modifier.options.some((option) => option.id === id),
        );

      return {
        modifierId: modifier.id,
        wantedOptionIds: picked(wanted),
        haveOptionIds: picked(have),
      };
    })
    .filter(
      (difference) =>
        difference.wantedOptionIds.join() !== difference.haveOptionIds.join(),
    );
}

export function diffGoalCart(
  goalCart: ResolvedCartLine[],
  cart: SimulatorExpectedLine[],
  menu: SimulatorMenu,
): GoalDiffLine[] {
  const wanted = sumLines(goalCart);
  const got = sumLines(resolveLines(cart, menu));

  // Pairs the leftovers of one product, the most alike first. The sort is
  // stable, so ties go by goal order, then cart order.
  const candidates = [...wanted]
    .filter(([key]) => !got.has(key))
    .flatMap(([wantedKey, line]) =>
      [...got]
        .filter(
          ([key, have]) =>
            !wanted.has(key) && have.productId === line.productId,
        )
        .flatMap(([gotKey, have]) => {
          const differences = optionDifferences(line, have, menu);

          return differences ? [{ wantedKey, gotKey, have, differences }] : [];
        }),
    )
    .sort((a, b) => a.differences.length - b.differences.length);
  const pairs = new Map<string, (typeof candidates)[number]>();
  const paired = new Set<string>();

  for (const candidate of candidates) {
    if (!pairs.has(candidate.wantedKey) && !paired.has(candidate.gotKey)) {
      pairs.set(candidate.wantedKey, candidate);
      paired.add(candidate.gotKey);
    }
  }

  const sharedProduct = (productId: string) =>
    [...wanted.values()].filter((line) => line.productId === productId).length >
    1;
  const result: GoalDiffLine[] = [];

  for (const [key, line] of wanted) {
    const { productId } = line;
    const shared = sharedProduct(productId);
    const pair = pairs.get(key);
    const current = got.get(key) ?? pair?.have;

    if (!current) {
      result.push({
        kind: 'missing',
        productId,
        optionIds: line.optionIds,
        quantity: line.quantity,
        sharedProduct: shared,
      });
      continue;
    }

    const about = {
      productId,
      optionIds: current.optionIds,
      sharedProduct: shared,
    };

    for (const difference of pair?.differences ?? []) {
      result.push({ kind: 'option', ...about, ...difference });
    }

    if (current.quantity !== line.quantity) {
      result.push({
        kind: 'quantity',
        ...about,
        wanted: line.quantity,
        have: current.quantity,
      });
    }
  }

  for (const [key, line] of got) {
    if (!wanted.has(key) && !paired.has(key)) {
      result.push({
        kind: 'extra',
        productId: line.productId,
        optionIds: line.optionIds,
        quantity: line.quantity,
        sharedProduct: sharedProduct(line.productId),
      });
    }
  }

  return result;
}
