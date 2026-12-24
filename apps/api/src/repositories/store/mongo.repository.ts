import { randomUUID } from 'node:crypto';

import { StoreMongoModel } from '@src/models/store/mongo';
import { ConflictError } from '@src/utils/errors';
import { Error as MongooseError } from 'mongoose';

import type { StoreEntity } from '@src/models/store/model';
import type {
  CreateStoreInput,
  ListStoresByOrganizationInput,
  UpdateStoreInput,
} from '@src/repositories/store/repository';

const OPTIMISTIC_WRITE_ATTEMPTS = 3;

const storeEntityKeys = [
  'id',
  'organizationId',
  'profile',
  'locale',
  'operation',
  'assistant',
  'status',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof StoreEntity)[];

const storeEntityKeyCoverage: Record<
  Exclude<keyof StoreEntity, (typeof storeEntityKeys)[number]>,
  never
> = {};

function toStoreEntity(doc: StoreEntity): StoreEntity {
  void storeEntityKeyCoverage;

  return Object.fromEntries(
    storeEntityKeys.map((key) => [key, doc[key]]),
  ) as StoreEntity;
}

export const storeMongoRepository = {
  async create(input: CreateStoreInput) {
    const doc = new StoreMongoModel({
      id: `store-${randomUUID()}`,
      organizationId: input.organizationId,
      profile: input.profile,
      locale: input.locale,
      operation: input.operation,
      status: 'active',
    });

    await doc.save();
    return toStoreEntity(doc.toObject());
  },

  async findById(storeId: string) {
    const doc = await StoreMongoModel.findOne({ id: storeId })
      .lean<StoreEntity>()
      .exec();

    return doc ? toStoreEntity(doc) : null;
  },

  async findByIds(storeIds: string[]) {
    const docs = await StoreMongoModel.find({ id: { $in: storeIds } })
      .lean<StoreEntity[]>()
      .exec();

    return docs.map(toStoreEntity);
  },

  async listByOrganization(input: ListStoresByOrganizationInput) {
    const filter = { organizationId: input.organizationId };
    const sort = { createdAt: 1 as const, id: 1 as const };

    const [docs, total] = await Promise.all([
      StoreMongoModel.find(filter)
        .sort(sort)
        .skip(input.offset)
        .limit(input.limit)
        .lean<StoreEntity[]>()
        .exec(),
      StoreMongoModel.countDocuments(filter).exec(),
    ]);

    return {
      stores: docs.map(toStoreEntity),
      total,
    };
  },

  async update(storeId: string, input: UpdateStoreInput) {
    // Use findOne + save so that validators run on the full document.
    // findOneAndUpdate with runValidators: true does not bind `this` to the
    // document in subdocument validators, causing cross-field checks like
    // "supportedLocales must include defaultLocale" to always fail.
    //
    // Because this is read-modify-write, an optimistic lock guards it: the
    // schema's optimisticConcurrency makes a stale save throw VersionError. The
    // input patch is derived purely from `input` (not from the loaded doc), so
    // re-reading and re-applying on conflict is safe. See
    // docs/features/concurrency-control.md.
    for (let attempt = 1; ; attempt += 1) {
      const doc = await StoreMongoModel.findOne({ id: storeId }).exec();
      if (!doc) return null;

      if (input.profile?.displayName !== undefined)
        doc.profile.displayName = input.profile.displayName;
      if (input.profile?.description !== undefined)
        doc.profile.description = input.profile.description;
      // null clears the image (unset the path); a string sets it. doc.set is
      // used so unsetting is allowed under exactOptionalPropertyTypes.
      if (input.profile?.logoUrl !== undefined)
        doc.set('profile.logoUrl', input.profile.logoUrl ?? undefined);
      if (input.profile?.bannerUrl !== undefined)
        doc.set('profile.bannerUrl', input.profile.bannerUrl ?? undefined);

      if (input.locale?.defaultLocale !== undefined)
        doc.locale.defaultLocale = input.locale.defaultLocale;
      if (input.locale?.supportedLocales !== undefined)
        doc.locale.supportedLocales = input.locale.supportedLocales;

      if (input.operation?.businessHours !== undefined)
        doc.operation.businessHours = input.operation.businessHours;
      if (input.operation?.serviceFeeRate !== undefined)
        doc.operation.serviceFeeRate = input.operation.serviceFeeRate;
      if (input.operation?.orderModes !== undefined)
        doc.operation.orderModes = input.operation.orderModes;
      if (input.operation?.guestOrderingDurationMinutes !== undefined)
        doc.set(
          'operation.guestOrderingDurationMinutes',
          input.operation.guestOrderingDurationMinutes ?? undefined,
        );

      if (input.status !== undefined) doc.status = input.status;

      try {
        await doc.save();
        return toStoreEntity(doc.toObject());
      } catch (error) {
        const isVersionConflict = error instanceof MongooseError.VersionError;
        if (isVersionConflict && attempt < OPTIMISTIC_WRITE_ATTEMPTS) continue;
        if (isVersionConflict) {
          throw new ConflictError(
            'Store was modified concurrently, please retry',
          );
        }
        throw error;
      }
    }
  },
};
