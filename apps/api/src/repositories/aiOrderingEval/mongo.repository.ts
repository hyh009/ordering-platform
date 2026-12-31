import {
  AiOrderingEvalConversationMongoModel,
  AiOrderingEvalRunMongoModel,
} from '@src/models/aiOrderingEval/mongo';

import type {
  AiOrderingEvalConversationStatus,
  AiOrderingEvalStopReason,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalConversationSummary,
  AiOrderingEvalRunCounts,
  AiOrderingEvalRunEntity,
} from '@src/models/aiOrderingEval/model';
import type {
  AiOrderingEvalConversationRepository,
  AiOrderingEvalRunRepository,
} from '@src/repositories/aiOrderingEval/repository';

const runEntityKeys = [
  'id',
  'organizationId',
  'storeId',
  'status',
  'versionId',
  'guestVersion',
  'models',
  'turnBudget',
  'pickMode',
  'goals',
  'menu',
  'promptPreludes',
  'grading',
  'rerunOfRunId',
  'createdByUserId',
  'error',
  'startedAt',
  'finishedAt',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof AiOrderingEvalRunEntity)[];

const runEntityKeyCoverage: Record<
  Exclude<keyof AiOrderingEvalRunEntity, (typeof runEntityKeys)[number]>,
  never
> = {};

const conversationEntityKeys = [
  'id',
  'runId',
  'index',
  'goal',
  'status',
  'models',
  'brief',
  'turns',
  'invalidOutputs',
  'assistantRuns',
  'stopReason',
  'stopDetail',
  'finalOwnCart',
  'usage',
  'trace',
  'simulatorTrace',
  'grading',
  'gradingTranscript',
  'gradingKeptGuest',
  'gradingKeptAssistant',
  'error',
  'startedAt',
  'finishedAt',
  'createdAt',
  'updatedAt',
] as const satisfies readonly (keyof AiOrderingEvalConversationEntity)[];

const conversationEntityKeyCoverage: Record<
  Exclude<
    keyof AiOrderingEvalConversationEntity,
    (typeof conversationEntityKeys)[number]
  >,
  never
> = {};

const summaryKeys = [
  'id',
  'runId',
  'index',
  'goal',
  'status',
  'assistantRuns',
  'stopReason',
  'stopDetail',
  'finalOwnCart',
  'usage',
  'grading',
  'error',
  'startedAt',
  'finishedAt',
  'createdAt',
  'updatedAt',
  'turnCount',
] as const satisfies readonly (keyof AiOrderingEvalConversationSummary)[];

const summaryKeyCoverage: Record<
  Exclude<
    keyof AiOrderingEvalConversationSummary,
    (typeof summaryKeys)[number]
  >,
  never
> = {};

/** Keeps the listed keys that hold a value: an absent optional stays absent. */
function pick<T>(doc: object, keys: readonly string[]): T {
  const record = doc as Record<string, unknown>;

  return Object.fromEntries(
    keys.flatMap((key) =>
      record[key] === undefined || record[key] === null
        ? []
        : [[key, record[key]]],
    ),
  ) as T;
}

function toRunEntity(doc: object): AiOrderingEvalRunEntity {
  void runEntityKeyCoverage;
  const entity = pick<AiOrderingEvalRunEntity>(doc, runEntityKeys);

  return { ...entity, promptPreludes: entity.promptPreludes ?? [] };
}

function toConversationEntity(doc: object): AiOrderingEvalConversationEntity {
  void conversationEntityKeyCoverage;
  const entity = pick<AiOrderingEvalConversationEntity>(
    doc,
    conversationEntityKeys,
  );

  return {
    ...entity,
    turns: entity.turns ?? [],
    invalidOutputs: entity.invalidOutputs ?? [],
    finalOwnCart: entity.finalOwnCart ?? [],
  };
}

export const aiOrderingEvalRunMongoRepository: AiOrderingEvalRunRepository = {
  async create(input) {
    const doc = await AiOrderingEvalRunMongoModel.create({
      ...input,
      promptPreludes: [],
    });

    return toRunEntity(doc.toObject());
  },

  async findById(runId) {
    const doc = await AiOrderingEvalRunMongoModel.findOne({ id: runId }).lean();

    return doc ? toRunEntity(doc) : null;
  },

  async list({ skip, limit }) {
    const docs = await AiOrderingEvalRunMongoModel.find()
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    return docs.map(toRunEntity);
  },

  async count() {
    return AiOrderingEvalRunMongoModel.countDocuments();
  },

  async update(runId, update, whenStatus) {
    const doc = await AiOrderingEvalRunMongoModel.findOneAndUpdate(
      { id: runId, status: { $in: whenStatus } },
      { $set: update },
      { new: true, runValidators: true },
    ).lean();

    return doc ? toRunEntity(doc) : null;
  },

  async addPromptPreludes(runId, preludes) {
    // One conditional push per prelude: the hash check and the push are the
    // same write, so two conversations adding the same prelude keep one.
    for (const prelude of preludes) {
      await AiOrderingEvalRunMongoModel.updateOne(
        { id: runId, 'promptPreludes.hash': { $ne: prelude.hash } },
        { $push: { promptPreludes: prelude } },
      );
    }
  },

  async interruptActive(now) {
    const active = await AiOrderingEvalRunMongoModel.find(
      { status: { $in: ['pending', 'running'] } },
      { id: 1 },
    ).lean();
    const ids = active.map((doc) => doc.id);

    if (ids.length > 0) {
      await AiOrderingEvalRunMongoModel.updateMany(
        { id: { $in: ids }, status: { $in: ['pending', 'running'] } },
        { $set: { status: 'interrupted', finishedAt: now } },
      );
    }

    return ids;
  },

  async startGrading(runId, grading) {
    const result = await AiOrderingEvalRunMongoModel.updateOne(
      { id: runId, 'grading.status': { $ne: 'running' } },
      { $set: { grading } },
    );

    return result.matchedCount === 1;
  },

  async updateGrading(runId, grading) {
    const result = await AiOrderingEvalRunMongoModel.updateOne(
      // `startedAt` names the pass: a later one is not written into.
      {
        id: runId,
        'grading.status': 'running',
        'grading.startedAt': grading.startedAt,
      },
      { $set: { grading } },
    );

    return result.matchedCount === 1;
  },

  async interruptGrading(now) {
    const result = await AiOrderingEvalRunMongoModel.updateMany(
      { 'grading.status': 'running' },
      {
        $set: {
          'grading.status': 'interrupted',
          'grading.finishedAt': now,
        },
      },
    );

    return result.modifiedCount;
  },
};

export const aiOrderingEvalConversationMongoRepository: AiOrderingEvalConversationRepository =
  {
    async createMany(input) {
      await AiOrderingEvalConversationMongoModel.insertMany(
        input.map((conversation) => ({
          ...conversation,
          status: 'pending',
          turns: [],
          invalidOutputs: [],
          assistantRuns: 0,
          finalOwnCart: [],
        })),
      );
    },

    async listByRun(runId) {
      void summaryKeyCoverage;
      const docs = await AiOrderingEvalConversationMongoModel.aggregate<object>(
        [
          { $match: { runId } },
          { $sort: { index: 1 } },
          {
            $project: {
              _id: 0,
              ...Object.fromEntries(
                summaryKeys
                  .filter((key) => key !== 'turnCount')
                  .map((key) => [key, 1]),
              ),
              turnCount: { $size: { $ifNull: ['$turns', []] } },
            },
          },
        ],
      );

      return docs.map((doc) => {
        const summary = pick<AiOrderingEvalConversationSummary>(
          doc,
          summaryKeys,
        );

        return { ...summary, finalOwnCart: summary.finalOwnCart ?? [] };
      });
    },

    async findById({ runId, conversationId }) {
      const doc = await AiOrderingEvalConversationMongoModel.findOne({
        id: conversationId,
        runId,
      }).lean();

      return doc ? toConversationEntity(doc) : null;
    },

    async countByRun(runIds) {
      const rows = await AiOrderingEvalConversationMongoModel.aggregate<{
        _id: {
          runId: string;
          status: AiOrderingEvalConversationStatus;
          stopReason?: AiOrderingEvalStopReason | null;
        };
        count: number;
      }>([
        { $match: { runId: { $in: runIds } } },
        {
          $group: {
            _id: {
              runId: '$runId',
              status: '$status',
              stopReason: '$stopReason',
            },
            count: { $sum: 1 },
          },
        },
      ]);
      const counts = new Map<string, AiOrderingEvalRunCounts>();

      for (const { _id, count } of rows) {
        const forRun = counts.get(_id.runId) ?? { status: {}, stopReason: {} };
        forRun.status[_id.status] = (forRun.status[_id.status] ?? 0) + count;

        if (_id.stopReason) {
          forRun.stopReason[_id.stopReason] =
            (forRun.stopReason[_id.stopReason] ?? 0) + count;
        }

        counts.set(_id.runId, forRun);
      }

      return counts;
    },

    async markRunning(conversationId, startedAt) {
      const result = await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId, status: 'pending' },
        { $set: { status: 'running', startedAt } },
      );

      return result.modifiedCount === 1;
    },

    async appendTurn(conversationId, turn) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        { $push: { turns: turn } },
      );
    },

    async finish(conversationId, input) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId, status: 'running' },
        { $set: pick<object>(input, Object.keys(input)) },
      );
    },

    async fail(conversationId, error, finishedAt, partial = {}) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId, status: 'running' },
        {
          $set: {
            ...pick<object>(partial, Object.keys(partial)),
            status: 'failed',
            error,
            finishedAt,
          },
        },
      );
    },

    async setStatusByRun({ runIds, from, to, at }) {
      await AiOrderingEvalConversationMongoModel.updateMany(
        { runId: { $in: runIds }, status: from },
        { $set: { status: to, finishedAt: at } },
      );
    },

    async saveModelGrade(conversationId, latest, previous) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        {
          $set: {
            'grading.latest': latest,
            ...(previous ? { 'grading.previous': previous } : {}),
          },
          $unset: {
            'grading.failure': 1,
            gradingKeptGuest: 1,
            gradingKeptAssistant: 1,
          },
        },
      );
    },

    async saveKeptGuest(conversationId, keptGuest) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        { $set: { gradingKeptGuest: keptGuest } },
      );
    },

    async saveKeptAssistant(conversationId, keptAssistant) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        { $set: { gradingKeptAssistant: keptAssistant } },
      );
    },

    async saveGradeFailure(conversationId, failure) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        { $set: { 'grading.failure': failure } },
      );
    },

    async saveGradingTranscript(conversationId, gradingTranscript) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        { $set: { gradingTranscript } },
      );
    },

    async saveAdminGrade(conversationId, admin) {
      await AiOrderingEvalConversationMongoModel.updateOne(
        { id: conversationId },
        admin
          ? { $set: { 'grading.admin': admin } }
          : { $unset: { 'grading.admin': 1 } },
      );
    },
  };
