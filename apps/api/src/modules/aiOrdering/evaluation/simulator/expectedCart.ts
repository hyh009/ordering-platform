/**
 * Deciding a proposal by code, when the goal says what the cart should become.
 *
 * Code decides rather than the simulated guest because a model that accepts a
 * proposal carrying an unasked-for topping (the prototype's did) turns an
 * assistant defect into a passed conversation.
 */

import type { AiOrderingOperation, CartDto } from '@repo/shared';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorCartLine,
  SimulatorExpectedLine,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

export function ownCartLines(
  cart: CartDto,
  participantId: string,
): SimulatorCartLine[] {
  return cart.items
    .filter((item) => item.addedByParticipantId === participantId)
    .map((item) => ({
      itemId: item.id,
      productId: item.productId,
      quantity: item.quantity,
      optionIds: item.selectedOptions.map((option) => option.optionId).sort(),
    }));
}

/** The own cart as it would stand if every operation in the proposal applied. */
export function applyOperations(
  lines: SimulatorCartLine[],
  operations: AiOrderingOperation[],
): SimulatorCartLine[] {
  let next = lines.map((line) => ({ ...line }));

  for (const operation of operations) {
    if (operation.type === 'add_item') {
      next.push({
        itemId: operation.operationId,
        productId: operation.item.productId,
        quantity: operation.item.quantity,
        optionIds: (operation.item.selectedOptions ?? [])
          .map((option) => option.optionId)
          .sort(),
      });
    } else if (operation.type === 'update_own_item') {
      next = next.map((line) =>
        line.itemId === operation.itemId
          ? {
              ...line,
              quantity: operation.item.quantity ?? line.quantity,
              optionIds: operation.item.selectedOptions
                ? operation.item.selectedOptions
                    .map((option) => option.optionId)
                    .sort()
                : line.optionIds,
            }
          : line,
      );
    } else {
      next = next.filter((line) => line.itemId !== operation.itemId);
    }
  }

  return next;
}

function lineKey(
  menu: SimulatorMenu,
  productId: string,
  optionIds: string[],
): string {
  return `${productId}|${menu.effectiveOptionIds(productId, optionIds).join(',')}`;
}

function tally(
  menu: SimulatorMenu,
  lines: { productId: string; quantity: number; optionIds?: string[] }[],
): Map<string, number> {
  const totals = new Map<string, number>();

  for (const line of lines) {
    const key = lineKey(menu, line.productId, line.optionIds ?? []);
    totals.set(key, (totals.get(key) ?? 0) + line.quantity);
  }

  return totals;
}

export type ExpectedCartCheck =
  | { consistent: true }
  | { consistent: false; reason: string };

/**
 * Whether `lines` could still grow into `expected`: no line the expected cart
 * lacks, and no line with more than the expected quantity.
 *
 * Fewer is allowed, because a guest ordering one item per message reaches the
 * step's cart over several proposals.
 */
export function checkAgainstExpected(
  menu: SimulatorMenu,
  lines: SimulatorCartLine[],
  expected: SimulatorExpectedLine[],
): ExpectedCartCheck {
  const want = tally(menu, expected);
  const have = tally(menu, lines);

  for (const [key, quantity] of have) {
    const [productId = '', options = ''] = key.split('|');
    const label = [
      menu.productName(productId),
      ...options
        .split(',')
        .filter(Boolean)
        .map((id) => menu.optionName(id)),
    ].join(' ');
    const wanted = want.get(key);

    if (wanted === undefined) {
      return { consistent: false, reason: `not asked for: ${label}` };
    }

    if (quantity > wanted) {
      return {
        consistent: false,
        reason: `too many: ${label} x${quantity}, asked for x${wanted}`,
      };
    }
  }

  return { consistent: true };
}
