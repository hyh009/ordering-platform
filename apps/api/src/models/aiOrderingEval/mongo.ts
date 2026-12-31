import {
  aiOrderingEvalConversationStatuses,
  aiOrderingEvalPickModes,
  aiOrderingEvalRunStatuses,
  aiOrderingEvalStopReasons,
} from '@repo/shared';
import { model, models, Schema } from 'mongoose';

import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalRunEntity,
} from '@src/models/aiOrderingEval/model';
import type { Model } from 'mongoose';

// Goals, the menu, turns and traces are written by code that already holds
// them as typed values — the goals validated by the shared schema at the
// request boundary, the rest built by the simulator. A Mongoose sub-schema
// would be a second definition of each shape to drift from the first, so they
// are stored as Mixed.

const modelChoiceSchema = new Schema(
  {
    provider: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const aiOrderingEvalRunSchema = new Schema<AiOrderingEvalRunEntity>(
  {
    id: { type: String, required: true, trim: true },
    organizationId: { type: String, required: true, trim: true },
    storeId: { type: String, required: true, trim: true },
    status: {
      type: String,
      required: true,
      enum: aiOrderingEvalRunStatuses,
    },
    versionId: { type: String, required: true, trim: true },
    guestVersion: { type: String, trim: true },
    models: {
      type: new Schema(
        {
          assistant: { type: modelChoiceSchema, required: true },
          simulator: { type: modelChoiceSchema, required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    turnBudget: { type: Number, min: 1 },
    pickMode: { type: String, enum: aiOrderingEvalPickModes },
    goals: { type: Schema.Types.Mixed, required: true },
    menu: { type: Schema.Types.Mixed, required: true },
    promptPreludes: { type: Schema.Types.Mixed, default: () => [] },
    grading: { type: Schema.Types.Mixed },
    rerunOfRunId: { type: String, trim: true },
    createdByUserId: { type: String, required: true, trim: true },
    error: { type: String },
    startedAt: { type: Date },
    finishedAt: { type: Date },
  },
  {
    collection: 'aiOrderingEvalRuns',
    id: false,
    timestamps: true,
  },
);

// Every lookup goes through the public id.
aiOrderingEvalRunSchema.index({ id: 1 }, { unique: true });

// The run list, newest first.
aiOrderingEvalRunSchema.index({ createdAt: -1 });

const aiOrderingEvalConversationSchema =
  new Schema<AiOrderingEvalConversationEntity>(
    {
      id: { type: String, required: true, trim: true },
      runId: { type: String, required: true, trim: true },
      index: { type: Number, required: true, min: 0 },
      goal: { type: Schema.Types.Mixed, required: true },
      status: {
        type: String,
        required: true,
        enum: aiOrderingEvalConversationStatuses,
      },
      models: { type: Schema.Types.Mixed },
      brief: { type: String },
      // Arrays held in one Mixed field each, as the conversation model does:
      // typed Mongoose definitions do not accept an array of Mixed. A finished
      // turn is still one `$push`.
      turns: { type: Schema.Types.Mixed, default: () => [] },
      invalidOutputs: { type: Schema.Types.Mixed, default: () => [] },
      assistantRuns: { type: Number, required: true, min: 0, default: 0 },
      stopReason: { type: String, enum: aiOrderingEvalStopReasons },
      stopDetail: { type: String },
      finalOwnCart: { type: Schema.Types.Mixed, default: () => [] },
      usage: { type: Schema.Types.Mixed },
      trace: { type: Schema.Types.Mixed },
      simulatorTrace: { type: Schema.Types.Mixed },
      grading: { type: Schema.Types.Mixed },
      gradingTranscript: { type: Schema.Types.Mixed },
      gradingKeptGuest: { type: Schema.Types.Mixed },
      gradingKeptAssistant: { type: Schema.Types.Mixed },
      error: { type: String },
      startedAt: { type: Date },
      finishedAt: { type: Date },
    },
    {
      collection: 'aiOrderingEvalConversations',
      id: false,
      timestamps: true,
    },
  );

aiOrderingEvalConversationSchema.index({ id: 1 }, { unique: true });

// One run's conversations in goal order: the run detail, the status counts,
// and the restart sweep all read by run.
aiOrderingEvalConversationSchema.index({ runId: 1, index: 1 });

export const AiOrderingEvalRunMongoModel =
  (models.AiOrderingEvalRun as Model<AiOrderingEvalRunEntity> | undefined) ??
  model<AiOrderingEvalRunEntity>('AiOrderingEvalRun', aiOrderingEvalRunSchema);

export const AiOrderingEvalConversationMongoModel =
  (models.AiOrderingEvalConversation as
    | Model<AiOrderingEvalConversationEntity>
    | undefined) ??
  model<AiOrderingEvalConversationEntity>(
    'AiOrderingEvalConversation',
    aiOrderingEvalConversationSchema,
  );
