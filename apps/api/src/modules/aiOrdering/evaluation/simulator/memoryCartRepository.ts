/**
 * The guest cart's storage, held in memory for one evaluation run.
 *
 * Same contract as the Mongo repository, so the real cart rules run on it:
 * a write with `expectedUpdatedAt` lands only if the cart has not changed
 * since, and every read returns a copy, as a database would.
 */

import type { CartEntity } from '@src/models/cart/model';
import type { CartRepository } from '@src/repositories/cart/repository';

export type SimulatorCartRepository = Pick<
  CartRepository,
  'findById' | 'update'
>;

export type SimulatorCartInput = {
  cartId: string;
  storeId: string;
  organizationId: string;
  participantId: string;
  serviceFeeRate: number;
  now: () => Date;
};

/**
 * The one cart a simulated conversation owns. Created directly, not through
 * create-cart, so the store-hours and join-code checks do not apply.
 */
export function createSimulatorCartEntity(
  input: SimulatorCartInput,
): CartEntity {
  const now = input.now();

  return {
    id: input.cartId,
    organizationId: input.organizationId,
    storeId: input.storeId,
    orderType: 'dine_in',
    checkoutMode: 'pay_later',
    status: 'active',
    participants: [
      { id: input.participantId, avatarKey: 'owl', joinedAt: now },
    ],
    items: [],
    subtotal: 0,
    serviceFeeRate: input.serviceFeeRate,
    serviceFeeAmount: 0,
    totalAmount: 0,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  };
}

export function createSimulatorMemoryCartRepository(input: {
  cart: CartEntity;
  now: () => Date;
}): SimulatorCartRepository {
  let stored = structuredClone(input.cart);

  return {
    async findById(cartId) {
      return cartId === stored.id ? structuredClone(stored) : null;
    },

    async update(cartId, changes, options) {
      if (cartId !== stored.id) {
        return null;
      }

      if (
        options?.expectedUpdatedAt !== undefined &&
        options.expectedUpdatedAt.getTime() !== stored.updatedAt.getTime()
      ) {
        return null;
      }

      // Strictly after the last write, even on a frozen clock, so a stale
      // `expectedUpdatedAt` can never match a newer cart.
      const updatedAt = new Date(
        Math.max(input.now().getTime(), stored.updatedAt.getTime() + 1),
      );

      stored = {
        ...stored,
        ...Object.fromEntries(
          Object.entries(structuredClone(changes)).filter(
            ([, value]) => value !== undefined,
          ),
        ),
        updatedAt,
      };

      return structuredClone(stored);
    },
  };
}
