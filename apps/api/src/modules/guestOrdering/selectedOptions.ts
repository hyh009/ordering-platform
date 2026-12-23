/**
 * Checks a line's option selections against the product's modifiers and
 * snapshots what was chosen.
 *
 * Pure and typed on the shape both menus share, so the guest cart (stored
 * modifiers) and the evaluation cart (the public menu) enforce one rule set.
 */

import { ERROR_CODES } from '@src/utils/errorCode';
import { BadRequestError } from '@src/utils/errors';

import type { CartItemInput } from '@repo/shared';
import type { SelectedModifierOptionSnapshot } from '@src/models/cart/model';

/**
 * A modifier as either menu holds it. `isActive` is absent on the public menu,
 * which lists active options only.
 */
export type SelectableModifier = {
  id: string;
  name: SelectedModifierOptionSnapshot['modifierName'];
  minSelect: number;
  maxSelect: number;
  options: {
    id: string;
    name: SelectedModifierOptionSnapshot['optionName'];
    priceAdjustment: number;
    isSoldOut: boolean;
    isActive?: boolean;
  }[];
};

/** `modifiers` are the product's own; every one is checked for its bounds. */
export function buildSelectedOptionSnapshots(
  modifiers: SelectableModifier[],
  selectedOptions: CartItemInput['selectedOptions'],
): SelectedModifierOptionSnapshot[] {
  const selections = selectedOptions ?? [];
  const modifierById = new Map(
    modifiers.map((modifier) => [modifier.id, modifier]),
  );

  const invalidSelection = (reason: string, details?: unknown) =>
    new BadRequestError(
      reason,
      ERROR_CODES.MODIFIER_SELECTION_INVALID,
      details,
    );

  const snapshots: SelectedModifierOptionSnapshot[] = [];
  const countByModifier = new Map<string, number>();

  for (const selection of selections) {
    const modifier = modifierById.get(selection.modifierId);
    if (!modifier) {
      throw invalidSelection('Unknown modifier for this product', {
        modifierId: selection.modifierId,
      });
    }

    const option = modifier.options.find(
      (candidate) => candidate.id === selection.optionId,
    );
    if (!option || option.isActive === false) {
      throw invalidSelection('Unknown modifier option', {
        modifierId: selection.modifierId,
        optionId: selection.optionId,
      });
    }

    if (option.isSoldOut) {
      throw invalidSelection('Modifier option is sold out', {
        modifierId: selection.modifierId,
        optionId: selection.optionId,
        reason: 'option_sold_out',
      });
    }

    countByModifier.set(
      selection.modifierId,
      (countByModifier.get(selection.modifierId) ?? 0) + 1,
    );

    snapshots.push({
      modifierId: modifier.id,
      modifierName: modifier.name,
      optionId: option.id,
      optionName: option.name,
      priceAdjustment: option.priceAdjustment,
    });
  }

  for (const modifier of modifiers) {
    const count = countByModifier.get(modifier.id) ?? 0;
    if (count < modifier.minSelect || count > modifier.maxSelect) {
      throw invalidSelection('Modifier selection count is out of bounds', {
        modifierId: modifier.id,
        minSelect: modifier.minSelect,
        maxSelect: modifier.maxSelect,
        selected: count,
      });
    }
  }

  return snapshots;
}
