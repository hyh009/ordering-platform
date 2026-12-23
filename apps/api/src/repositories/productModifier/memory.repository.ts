/**
 * Product modifiers held in memory, read from a fixed list. Reads return
 * copies, as a database would; there is no write side.
 */

import type { ProductModifierEntity } from '@src/models/productModifier/model';
import type { ProductModifierRepository } from '@src/repositories/productModifier/repository';

export type MemoryProductModifierRepository = Pick<
  ProductModifierRepository,
  'listByStore'
>;

export function createMemoryProductModifierRepository(
  modifiers: ProductModifierEntity[],
): MemoryProductModifierRepository {
  return {
    async listByStore({ storeId, isActive }) {
      return structuredClone(
        modifiers.filter(
          (modifier) =>
            modifier.storeId === storeId &&
            (isActive === undefined || modifier.isActive === isActive),
        ),
      );
    },
  };
}
