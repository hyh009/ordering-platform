/**
 * The menu as the simulator's code side reads it: names for what the guest sees,
 * ids for what the record and the expected cart compare.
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
