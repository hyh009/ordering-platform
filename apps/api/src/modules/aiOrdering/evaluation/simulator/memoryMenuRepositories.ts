/**
 * The product and modifier storage, read from one batch's snapshot.
 *
 * The snapshot is the menu the assistant sees, so the cart prices against the
 * same one. Reads return copies; there is no write side.
 */

import type { ProductEntity } from '@src/models/product/model';
import type { ProductModifierEntity } from '@src/models/productModifier/model';
import type { ProductRepository } from '@src/repositories/product/repository';
import type { ProductModifierRepository } from '@src/repositories/productModifier/repository';

export function createSimulatorMenuRepositories(input: {
  products: ProductEntity[];
  modifiers: ProductModifierEntity[];
}): {
  products: Pick<ProductRepository, 'findById'>;
  modifiers: Pick<ProductModifierRepository, 'listByStore'>;
} {
  return {
    products: {
      async findById(productId) {
        const product = input.products.find((entry) => entry.id === productId);

        return product ? structuredClone(product) : null;
      },
    },
    modifiers: {
      async listByStore({ storeId, isActive }) {
        return structuredClone(
          input.modifiers.filter(
            (modifier) =>
              modifier.storeId === storeId &&
              (isActive === undefined || modifier.isActive === isActive),
          ),
        );
      },
    },
  };
}
