import { getLocalizedText } from '@/models/metadata';

import type { EvalLocale, EvalMenu } from './types';

/** Names for the ids in an eval record, falling back to the id. */
export type EvalMenuNames = {
  product(id: string): string;
  modifier(id: string): string;
  option(id: string): string;
};

export function buildEvalMenuNames(
  menu: EvalMenu,
  locale: EvalLocale | undefined,
): EvalMenuNames {
  const products = new Map<string, string>();
  const modifiers = new Map<string, string>();
  const options = new Map<string, string>();

  for (const group of menu.groups) {
    for (const product of group.products) {
      products.set(product.id, getLocalizedText(product.name, locale));
    }
  }

  for (const modifier of menu.modifiers) {
    modifiers.set(modifier.id, getLocalizedText(modifier.name, locale));

    for (const option of modifier.options) {
      options.set(option.id, getLocalizedText(option.name, locale));
    }
  }

  return {
    product: (id) => products.get(id) || id,
    modifier: (id) => modifiers.get(id) || id,
    option: (id) => options.get(id) || id,
  };
}

export type EvalCartLineView = {
  name: string;
  quantity: number;
  options: string[];
};

export function toEvalCartLineViews(
  lines: { productId: string; quantity: number; optionIds?: string[] }[],
  names: EvalMenuNames,
): EvalCartLineView[] {
  return lines.map((line) => ({
    name: names.product(line.productId),
    quantity: line.quantity,
    options: (line.optionIds ?? []).map(names.option),
  }));
}
