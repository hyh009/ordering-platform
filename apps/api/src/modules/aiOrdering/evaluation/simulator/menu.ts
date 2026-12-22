/**
 * The menu as the simulator's code side reads it: names for what the guest sees,
 * ids for what the record and the expected cart compare.
 *
 * The simulated guest only ever sees names. Mapping its names back to ids is
 * code's job, and a name code cannot map is the guest drifting, not the
 * assistant failing.
 */

import type {
  LocalizedStringDto,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';

type MenuProduct = PublicMenuDto['groups'][number]['products'][number];
type MenuModifier = PublicMenuDto['modifiers'][number];

export type SimulatorMenu = {
  locale: SupportedLocale;
  products: Map<string, MenuProduct>;
  modifiers: Map<string, MenuModifier>;
  productName(productId: string): string;
  optionName(optionId: string): string;
  modifierName(modifierId: string): string;
  /** `null` when no product, or more than one, answers to the name. */
  findProductId(name: string): string | null;
  /** Option ids on `productId` answering to `name`, or `null`. */
  findOptionId(productId: string, name: string): string | null;
  /**
   * The option set a line effectively carries: what was chosen, with each
   * required modifier left unchosen filled by its defaults. Sorted.
   */
  effectiveOptionIds(productId: string, optionIds: string[]): string[];
};

export function localizedName(
  name: LocalizedStringDto | undefined,
  locale: SupportedLocale,
): string {
  return name?.[locale] ?? name?.['zh-TW'] ?? name?.en ?? '';
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/\s+/g, '');
}

function allNames(name: LocalizedStringDto | undefined): string[] {
  return Object.values(name ?? {})
    .filter((value): value is string => typeof value === 'string')
    .map(normalizeName)
    .filter((value) => value.length > 0);
}

/**
 * The single candidate whose name matches exactly, else the single candidate
 * whose name contains the asked name or is contained in it.
 *
 * Substring matching is what lets "奶茶" find 珍珠奶茶; requiring a single
 * candidate is what keeps it from guessing between two drinks.
 */
function matchByName<T>(
  candidates: T[],
  namesOf: (candidate: T) => string[],
  asked: string,
): T | null {
  const target = normalizeName(asked);

  if (!target) {
    return null;
  }

  const exact = candidates.filter((candidate) =>
    namesOf(candidate).includes(target),
  );

  if (exact.length === 1) {
    return exact[0] ?? null;
  }

  if (exact.length > 1) {
    return null;
  }

  const partial = candidates.filter((candidate) =>
    namesOf(candidate).some(
      (name) => name.includes(target) || target.includes(name),
    ),
  );

  return partial.length === 1 ? (partial[0] ?? null) : null;
}

export function createSimulatorMenu(
  menu: PublicMenuDto,
  locale: SupportedLocale,
): SimulatorMenu {
  const products = new Map<string, MenuProduct>();
  const modifiers = new Map<string, MenuModifier>();
  const optionNames = new Map<string, string>();

  for (const group of menu.groups) {
    for (const product of group.products) {
      products.set(product.id, product);
    }
  }

  for (const modifier of menu.modifiers) {
    modifiers.set(modifier.id, modifier);

    for (const option of modifier.options) {
      optionNames.set(option.id, localizedName(option.name, locale));
    }
  }

  const productModifiers = (productId: string): MenuModifier[] =>
    (products.get(productId)?.modifierIds ?? [])
      .map((id) => modifiers.get(id))
      .filter((modifier): modifier is MenuModifier => modifier !== undefined);

  return {
    locale,
    products,
    modifiers,
    productName: (productId) =>
      localizedName(products.get(productId)?.name, locale) || productId,
    optionName: (optionId) => optionNames.get(optionId) ?? optionId,
    modifierName: (modifierId) =>
      localizedName(modifiers.get(modifierId)?.name, locale) || modifierId,
    findProductId(name) {
      return (
        matchByName([...products.values()], (p) => allNames(p.name), name)
          ?.id ?? null
      );
    },
    findOptionId(productId, name) {
      const options = productModifiers(productId).flatMap(
        (modifier) => modifier.options,
      );

      return matchByName(options, (o) => allNames(o.name), name)?.id ?? null;
    },
    effectiveOptionIds(productId, optionIds) {
      const chosen = new Set(optionIds);
      const result = new Set(optionIds);

      for (const modifier of productModifiers(productId)) {
        const hasChoice = modifier.options.some((o) => chosen.has(o.id));

        if (!hasChoice && modifier.minSelect > 0) {
          for (const option of modifier.options) {
            if (option.isDefault) {
              result.add(option.id);
            }
          }
        }
      }

      return [...result].sort();
    },
  };
}
