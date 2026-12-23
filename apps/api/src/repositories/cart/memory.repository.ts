/**
 * Carts held in memory.
 *
 * Same contract as the Mongo repository, so the real cart rules run on it:
 * a write with `expectedUpdatedAt` lands only if the cart has not changed
 * since, and every read returns a copy, as a database would.
 */

import type { CartEntity } from '@src/models/cart/model';
import type { CartRepository } from '@src/repositories/cart/repository';

export type MemoryCartRepository = Pick<CartRepository, 'findById' | 'update'>;

export function createMemoryCartRepository(input: {
  carts: CartEntity[];
  now: () => Date;
}): MemoryCartRepository {
  const stored = new Map(
    input.carts.map((cart) => [cart.id, structuredClone(cart)]),
  );

  return {
    async findById(cartId) {
      const cart = stored.get(cartId);

      return cart ? structuredClone(cart) : null;
    },

    async update(cartId, changes, options) {
      const current = stored.get(cartId);

      if (!current) {
        return null;
      }

      if (
        options?.expectedUpdatedAt !== undefined &&
        options.expectedUpdatedAt.getTime() !== current.updatedAt.getTime()
      ) {
        return null;
      }

      // Strictly after the last write, even on a frozen clock, so a stale
      // `expectedUpdatedAt` can never match a newer cart.
      const updatedAt = new Date(
        Math.max(input.now().getTime(), current.updatedAt.getTime() + 1),
      );

      const next: CartEntity = {
        ...current,
        ...Object.fromEntries(
          Object.entries(structuredClone(changes)).filter(
            ([, value]) => value !== undefined,
          ),
        ),
        updatedAt,
      };

      stored.set(cartId, next);

      return structuredClone(next);
    },
  };
}
