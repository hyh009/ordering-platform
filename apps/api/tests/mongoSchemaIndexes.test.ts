import { describe, expect, it } from 'vitest';

import { AiOrderingConversationMongoModel } from '../src/models/aiOrdering/mongo.js';
import {
  AiOrderingEvalConversationMongoModel,
  AiOrderingEvalRunMongoModel,
} from '../src/models/aiOrderingEval/mongo.js';
import { AllergenMongoModel } from '../src/models/allergen/mongo.js';
import { AuthSessionMongoModel } from '../src/models/authSession/mongo.js';
import { CartMongoModel } from '../src/models/cart/mongo.js';
import { CategoryMongoModel } from '../src/models/category/mongo.js';
import { DietaryMarkerMongoModel } from '../src/models/dietaryMarker/mongo.js';
import { OrderMongoModel } from '../src/models/order/mongo.js';
import { OrganizationMongoModel } from '../src/models/organization/mongo.js';
import { OrganizationMembershipMongoModel } from '../src/models/organizationMembership/mongo.js';
import { ProductMongoModel } from '../src/models/product/mongo.js';
import { ProductModifierMongoModel } from '../src/models/productModifier/mongo.js';
import { PromotionMongoModel } from '../src/models/promotion/mongo.js';
import { StoreMongoModel } from '../src/models/store/mongo.js';
import { TagMongoModel } from '../src/models/tag/mongo.js';
import { UserMongoModel } from '../src/models/user/mongo.js';

import type { Model } from 'mongoose';

const modelsWithPublicId = [
  AiOrderingConversationMongoModel,
  AiOrderingEvalConversationMongoModel,
  AiOrderingEvalRunMongoModel,
  AllergenMongoModel,
  AuthSessionMongoModel,
  CartMongoModel,
  CategoryMongoModel,
  DietaryMarkerMongoModel,
  OrderMongoModel,
  OrganizationMongoModel,
  OrganizationMembershipMongoModel,
  ProductMongoModel,
  ProductModifierMongoModel,
  PromotionMongoModel,
  StoreMongoModel,
  TagMongoModel,
  UserMongoModel,
] as const satisfies readonly Model<unknown>[];

function hasUniqueIndex(model: Model<unknown>, fields: Record<string, 1>) {
  return model.schema.indexes().some(([indexFields, options]) => {
    return (
      options?.unique === true &&
      JSON.stringify(indexFields) === JSON.stringify(fields)
    );
  });
}

function hasIndex(model: Model<unknown>, fields: Record<string, 1 | -1>) {
  return model.schema
    .indexes()
    .some(
      ([indexFields]) => JSON.stringify(indexFields) === JSON.stringify(fields),
    );
}

describe('Mongo schema indexes', () => {
  it('requires unique public ids for top-level documents', () => {
    for (const mongoModel of modelsWithPublicId) {
      expect(
        hasUniqueIndex(mongoModel, { id: 1 }),
        `${mongoModel.modelName} should define a unique id index`,
      ).toBe(true);
    }
  });

  it('requires unique organization slugs', () => {
    expect(hasUniqueIndex(OrganizationMongoModel, { slug: 1 })).toBe(true);
  });

  it('requires one AI ordering conversation per cart participant', () => {
    expect(
      hasUniqueIndex(AiOrderingConversationMongoModel, {
        storeId: 1,
        cartId: 1,
        participantId: 1,
      }),
    ).toBe(true);
  });

  it('indexes AI ordering conversations for the merchant review listing', () => {
    expect(
      hasIndex(AiOrderingConversationMongoModel, {
        storeId: 1,
        createdAt: -1,
      }),
    ).toBe(true);
  });

  it('indexes eval runs newest first and their conversations in goal order', () => {
    expect(hasIndex(AiOrderingEvalRunMongoModel, { createdAt: -1 })).toBe(true);
    expect(
      hasIndex(AiOrderingEvalConversationMongoModel, { runId: 1, index: 1 }),
    ).toBe(true);
  });

  it('keeps AI ordering conversations free of a TTL index', () => {
    // A conversation must outlive its cart: the cart self-deletes on a TTL
    // index, but retention is the whole point of the conversation collection.
    const hasExpiry = AiOrderingConversationMongoModel.schema
      .indexes()
      .some(([, options]) => options?.expireAfterSeconds !== undefined);

    expect(hasExpiry).toBe(false);
  });
});
