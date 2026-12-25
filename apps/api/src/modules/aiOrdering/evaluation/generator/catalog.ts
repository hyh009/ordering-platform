/**
 * The menu as the generator reads it: each product once, what can be ordered,
 * and what is sold out.
 */

import { localizedName } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type { PublicMenuDto, SupportedLocale } from '@repo/shared';

export type CatalogModifier = PublicMenuDto['modifiers'][number];
export type CatalogOption = CatalogModifier['options'][number];

export type CatalogProduct = {
  id: string;
  name: string;
  isSoldOut: boolean;
  modifiers: CatalogModifier[];
  orderable: boolean;
};

export type SoldOutTarget =
  | { kind: 'product'; key: string; product: CatalogProduct }
  | {
      kind: 'option';
      key: string;
      product: CatalogProduct;
      modifier: CatalogModifier;
      option: CatalogOption;
    };

export type Catalog = {
  locale: SupportedLocale;
  products: CatalogProduct[];
  byId: Map<string, CatalogProduct>;
  orderable: CatalogProduct[];
  soldOutTargets: SoldOutTarget[];
  optionName(modifier: CatalogModifier, optionId: string): string;
  modifierName(modifier: CatalogModifier): string;
};

export function availableOptions(modifier: CatalogModifier): CatalogOption[] {
  return modifier.options.filter((option) => !option.isSoldOut);
}

/** Whether a valid selection still exists for a required choice. */
function canBeSatisfied(modifier: CatalogModifier): boolean {
  return (
    modifier.minSelect === 0 ||
    (modifier.maxSelect >= modifier.minSelect &&
      availableOptions(modifier).length >= modifier.minSelect)
  );
}

/**
 * A single-choice required modifier with something to change to. Adding and
 * removing toppings is not something a landmine does.
 */
export function isChangeable(modifier: CatalogModifier): boolean {
  return (
    modifier.minSelect === 1 &&
    modifier.maxSelect === 1 &&
    availableOptions(modifier).length >= 2
  );
}

export function createCatalog(
  menu: PublicMenuDto,
  locale: SupportedLocale,
): Catalog {
  const modifiers = new Map(menu.modifiers.map((m) => [m.id, m]));
  const byId = new Map<string, CatalogProduct>();

  // A product can sit in several groups; it is listed once.
  for (const group of menu.groups) {
    for (const product of group.products) {
      if (byId.has(product.id)) {
        continue;
      }

      const own = product.modifierIds
        .map((id) => modifiers.get(id))
        .filter((m): m is CatalogModifier => m !== undefined);

      byId.set(product.id, {
        id: product.id,
        name: localizedName(product.name, locale) || product.id,
        isSoldOut: product.isSoldOut,
        modifiers: own,
        orderable: !product.isSoldOut && own.every(canBeSatisfied),
      });
    }
  }

  const products = [...byId.values()];
  const soldOutTargets: SoldOutTarget[] = [];

  for (const product of products) {
    if (product.isSoldOut) {
      soldOutTargets.push({ kind: 'product', key: product.id, product });
    }

    if (!product.orderable) {
      continue;
    }

    for (const modifier of product.modifiers) {
      for (const option of modifier.options) {
        if (option.isSoldOut) {
          soldOutTargets.push({
            kind: 'option',
            key: `${product.id}/${option.id}`,
            product,
            modifier,
            option,
          });
        }
      }
    }
  }

  return {
    locale,
    products,
    byId,
    orderable: products.filter((product) => product.orderable),
    soldOutTargets,
    optionName: (modifier, optionId) =>
      localizedName(
        modifier.options.find((option) => option.id === optionId)?.name,
        locale,
      ) || optionId,
    modifierName: (modifier) =>
      localizedName(modifier.name, locale) || modifier.id,
  };
}
