/**
 * The menu as the generator reads it: each product once, what can be ordered,
 * and the features constraints and preconditions refer to.
 */

import { localizedName } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type { PublicMenuDto, SupportedLocale } from '@repo/shared';
import type { GeneratorFeature } from '@src/modules/aiOrdering/evaluation/generator/config';

export type CatalogModifier = PublicMenuDto['modifiers'][number];
export type CatalogOption = CatalogModifier['options'][number];

export type CatalogProduct = {
  id: string;
  name: string;
  categoryName: string;
  isSoldOut: boolean;
  modifiers: CatalogModifier[];
  orderable: boolean;
  features: Set<GeneratorFeature>;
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
  features: Set<GeneratorFeature>;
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

/** Half of the shorter name is shared: characters in Chinese, words in English. */
function similarNames(a: string, b: string, locale: SupportedLocale): boolean {
  const parts = (name: string): string[] => [
    ...new Set(
      locale === 'en'
        ? name.toLowerCase().split(/\s+/).filter(Boolean)
        : Array.from(name.replace(/\s+/g, '')),
    ),
  ];
  const left = parts(a);
  const right = new Set(parts(b));
  const shorter = Math.min(left.length, right.size);
  const shared = left.filter((part) => right.has(part)).length;

  return shorter >= 2 && shared * 2 >= shorter;
}

export function createCatalog(
  menu: PublicMenuDto,
  locale: SupportedLocale,
): Catalog {
  const modifiers = new Map(menu.modifiers.map((m) => [m.id, m]));
  const byId = new Map<string, CatalogProduct>();

  // A product can sit in several groups; the first one names its category.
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
        categoryName: localizedName(group.category?.name, locale),
        isSoldOut: product.isSoldOut,
        modifiers: own,
        orderable: !product.isSoldOut && own.every(canBeSatisfied),
        features: new Set(),
      });
    }
  }

  const products = [...byId.values()];
  const soldOutTargets: SoldOutTarget[] = [];

  for (const product of products) {
    const { features } = product;

    if (product.modifiers.length === 0) {
      features.add('no_modifiers');
    }

    if (product.modifiers.some((m) => m.minSelect > 0)) {
      features.add('required_modifier');
    }

    if (product.modifiers.some((m) => m.maxSelect > 1)) {
      features.add('multi_select');
    }

    if (
      products.some(
        (other) =>
          other !== product && similarNames(product.name, other.name, locale),
      )
    ) {
      features.add('similar_name');
    }

    if (product.isSoldOut) {
      features.add('sold_out_product');
      soldOutTargets.push({ kind: 'product', key: product.id, product });
    }

    for (const modifier of product.modifiers) {
      for (const option of modifier.options) {
        if (!option.isSoldOut) {
          continue;
        }

        features.add('sold_out_option');

        if (product.orderable) {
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
    features: new Set(products.flatMap((product) => [...product.features])),
    optionName: (modifier, optionId) =>
      localizedName(
        modifier.options.find((option) => option.id === optionId)?.name,
        locale,
      ) || optionId,
    modifierName: (modifier) =>
      localizedName(modifier.name, locale) || modifier.id,
  };
}
