/**
 * Pinned cases: scripted by hand, checked against the menu the batch uses so
 * that a menu change marks them instead of breaking or failing them.
 */

import { availableOptions } from '@src/modules/aiOrdering/evaluation/generator/catalog';

import type {
  Catalog,
  CatalogModifier,
  CatalogProduct,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type { GeneratorPinned } from '@src/modules/aiOrdering/evaluation/generator/config';

export type PinnedCheck = {
  id: string;
  status: 'ok' | 'needs_update';
  reasons: string[];
};

function checkSelection(
  catalog: Catalog,
  product: CatalogProduct,
  modifier: CatalogModifier,
  optionIds: string[],
): string[] {
  const name = `${product.name} / ${catalog.modifierName(modifier)}`;
  const reasons = optionIds
    .filter((id) =>
      modifier.options.some((option) => option.id === id && option.isSoldOut),
    )
    .map((id) => `${name}: ${catalog.optionName(modifier, id)} is sold out`);

  if (
    optionIds.length < modifier.minSelect ||
    optionIds.length > modifier.maxSelect
  ) {
    reasons.push(
      `${name}: needs ${modifier.minSelect} to ${modifier.maxSelect} options, has ${optionIds.length}`,
    );
  }

  return reasons;
}

export function checkPinned(
  catalog: Catalog,
  pinned: GeneratorPinned,
): PinnedCheck {
  const reasons: string[] = [];
  const answers = pinned.answers ?? [];

  const findProduct = (productId: string) => {
    const product = catalog.byId.get(productId);

    if (!product) {
      reasons.push(`product ${productId} is not on the menu`);
    } else if (product.isSoldOut) {
      reasons.push(`${product.name} is sold out`);
    }

    return product;
  };

  for (const line of pinned.expectedCart ?? []) {
    const product = findProduct(line.productId);

    if (!product) {
      continue;
    }

    for (const optionId of line.optionIds) {
      const known = product.modifiers.some((m) =>
        m.options.some((option) => option.id === optionId),
      );

      if (!known) {
        reasons.push(`${product.name} has no option ${optionId}`);
      }
    }

    for (const modifier of product.modifiers) {
      const chosen = line.optionIds.filter((id) =>
        modifier.options.some((option) => option.id === id),
      );
      const answered = answers.find(
        (a) => a.productId === product.id && a.modifierId === modifier.id,
      );

      if (chosen.length) {
        reasons.push(...checkSelection(catalog, product, modifier, chosen));
      } else if (!answered && modifier.minSelect > 0) {
        // Left unchosen, the defaults fill it; without them the case is stale.
        const defaults = availableOptions(modifier).filter((o) => o.isDefault);

        if (defaults.length < modifier.minSelect) {
          reasons.push(
            `${product.name} now requires ${catalog.modifierName(modifier)}`,
          );
        }
      }
    }
  }

  for (const answer of answers) {
    const product = findProduct(answer.productId);

    if (!product) {
      continue;
    }

    const modifier = product.modifiers.find((m) => m.id === answer.modifierId);

    if (!modifier) {
      reasons.push(`${product.name} has no modifier ${answer.modifierId}`);
      continue;
    }

    for (const optionId of answer.optionIds) {
      if (!modifier.options.some((option) => option.id === optionId)) {
        reasons.push(`${product.name} has no option ${optionId}`);
      }
    }

    reasons.push(
      ...checkSelection(catalog, product, modifier, answer.optionIds),
    );
  }

  return {
    id: pinned.id,
    status: reasons.length ? 'needs_update' : 'ok',
    reasons: [...new Set(reasons)],
  };
}
