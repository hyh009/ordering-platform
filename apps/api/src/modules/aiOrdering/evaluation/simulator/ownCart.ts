/**
 * The guest's own cart lines, read from the cart the port returns. The cart is
 * shared by a table, so other participants' lines are left out.
 */

import type { CartDto } from '@repo/shared';
import type { SimulatorCartLine } from '@src/modules/aiOrdering/evaluation/simulator/types';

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
