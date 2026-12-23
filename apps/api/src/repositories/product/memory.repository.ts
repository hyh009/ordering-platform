/**
 * Products held in memory, read from a fixed list. Reads return copies, as a
 * database would; there is no write side.
 */

import type { ProductEntity } from '@src/models/product/model';
import type { ProductRepository } from '@src/repositories/product/repository';

export type MemoryProductRepository = Pick<ProductRepository, 'findById'>;

export function createMemoryProductRepository(
  products: ProductEntity[],
): MemoryProductRepository {
  return {
    async findById(productId) {
      const product = products.find((entry) => entry.id === productId);

      return product ? structuredClone(product) : null;
    },
  };
}
