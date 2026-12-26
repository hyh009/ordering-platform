import {
  AiOrderingEvalGroupMongoModel,
  AiOrderingEvalRuleMongoModel,
} from '@src/models/aiOrderingEvalRule/mongo';

import type {
  AiOrderingEvalGroupEntity,
  AiOrderingEvalRuleEntity,
} from '@src/models/aiOrderingEvalRule/model';
import type { AiOrderingEvalRuleRepository } from '@src/repositories/aiOrderingEvalRule/repository';

type Stored<Entity> = Omit<Entity, 'id'> & { _id: unknown };

const ruleEntityKeyCoverage: Record<
  Exclude<
    keyof AiOrderingEvalRuleEntity,
    'id' | 'name' | 'action' | 'createdAt' | 'updatedAt'
  >,
  never
> = {};

const groupEntityKeyCoverage: Record<
  Exclude<
    keyof AiOrderingEvalGroupEntity,
    'id' | 'name' | 'ruleIds' | 'storeId' | 'createdAt' | 'updatedAt'
  >,
  never
> = {};

function toRuleEntity(
  rule: Stored<AiOrderingEvalRuleEntity>,
): AiOrderingEvalRuleEntity {
  void ruleEntityKeyCoverage;

  return {
    id: String(rule._id),
    name: rule.name,
    action: rule.action,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

function toGroupEntity(
  group: Stored<AiOrderingEvalGroupEntity>,
): AiOrderingEvalGroupEntity {
  void groupEntityKeyCoverage;

  return {
    id: String(group._id),
    name: group.name,
    ruleIds: [...group.ruleIds],
    ...(group.storeId ? { storeId: group.storeId } : {}),
    createdAt: group.createdAt,
    updatedAt: group.updatedAt,
  };
}

/** Mongo throws on an id it could not have made, such as a built-in's. */
const isMongoId = (id: string) => /^[0-9a-f]{24}$/i.test(id);

export const aiOrderingEvalRuleMongoRepository: AiOrderingEvalRuleRepository = {
  async listRules() {
    const rules = await AiOrderingEvalRuleMongoModel.find({})
      .sort({ _id: 1 })
      .lean<Stored<AiOrderingEvalRuleEntity>[]>()
      .exec();

    return rules.map(toRuleEntity);
  },

  async findRulesByIds(ids) {
    const rules = await AiOrderingEvalRuleMongoModel.find({
      _id: { $in: ids.filter(isMongoId) },
    })
      .lean<Stored<AiOrderingEvalRuleEntity>[]>()
      .exec();

    return rules.map(toRuleEntity);
  },

  async createRule(input) {
    const rule = await AiOrderingEvalRuleMongoModel.create(input);

    return toRuleEntity(
      rule.toObject() as unknown as Stored<AiOrderingEvalRuleEntity>,
    );
  },

  async updateRule(id, input) {
    if (!isMongoId(id)) {
      return null;
    }

    const rule = await AiOrderingEvalRuleMongoModel.findByIdAndUpdate(
      id,
      { $set: input },
      { new: true, runValidators: true },
    )
      .lean<Stored<AiOrderingEvalRuleEntity>>()
      .exec();

    return rule ? toRuleEntity(rule) : null;
  },

  async deleteRule(id) {
    if (!isMongoId(id)) {
      return false;
    }

    return Boolean(
      await AiOrderingEvalRuleMongoModel.findByIdAndDelete(id).exec(),
    );
  },

  async listGroups({ storeId }) {
    const groups = await AiOrderingEvalGroupMongoModel.find(
      // `null` also matches a group with no store: a shared one.
      storeId ? { storeId: { $in: [storeId, null] } } : {},
    )
      .sort({ _id: 1 })
      .lean<Stored<AiOrderingEvalGroupEntity>[]>()
      .exec();

    return groups.map(toGroupEntity);
  },

  async findGroupsByIds(ids) {
    const groups = await AiOrderingEvalGroupMongoModel.find({
      _id: { $in: ids.filter(isMongoId) },
    })
      .lean<Stored<AiOrderingEvalGroupEntity>[]>()
      .exec();

    return groups.map(toGroupEntity);
  },

  async findGroupsByRuleId(ruleId) {
    const groups = await AiOrderingEvalGroupMongoModel.find({
      ruleIds: ruleId,
    })
      .sort({ _id: 1 })
      .lean<Stored<AiOrderingEvalGroupEntity>[]>()
      .exec();

    return groups.map(toGroupEntity);
  },

  async createGroup(input) {
    const group = await AiOrderingEvalGroupMongoModel.create(input);

    return toGroupEntity(
      group.toObject() as unknown as Stored<AiOrderingEvalGroupEntity>,
    );
  },

  async updateGroup(id, input) {
    if (!isMongoId(id)) {
      return null;
    }

    const group = await AiOrderingEvalGroupMongoModel.findByIdAndUpdate(
      id,
      {
        $set: input,
        ...(input.storeId ? {} : { $unset: { storeId: 1 } }),
      },
      { new: true, runValidators: true },
    )
      .lean<Stored<AiOrderingEvalGroupEntity>>()
      .exec();

    return group ? toGroupEntity(group) : null;
  },

  async deleteGroup(id) {
    if (!isMongoId(id)) {
      return false;
    }

    return Boolean(
      await AiOrderingEvalGroupMongoModel.findByIdAndDelete(id).exec(),
    );
  },
};
