import { model, models, Schema } from 'mongoose';

import type {
  AiOrderingEvalGroupEntity,
  AiOrderingEvalRuleEntity,
} from '@src/models/aiOrderingEvalRule/model';
import type { Model } from 'mongoose';

// The public id of both is Mongo's own `_id`, so neither needs an index of its
// own.

const aiOrderingEvalRuleSchema = new Schema<AiOrderingEvalRuleEntity>(
  {
    name: { type: String, required: true, trim: true },
    // Validated by the shared schema at the request boundary; a sub-schema
    // would be a second definition of the action to drift from the first.
    action: { type: Schema.Types.Mixed, required: true },
  },
  {
    collection: 'aiOrderingEvalRules',
    id: false,
    timestamps: true,
  },
);

const aiOrderingEvalGroupSchema = new Schema<AiOrderingEvalGroupEntity>(
  {
    name: { type: String, required: true, trim: true },
    ruleIds: { type: [String], required: true },
    storeId: { type: String, trim: true },
  },
  {
    collection: 'aiOrderingEvalGroups',
    id: false,
    timestamps: true,
  },
);

export const AiOrderingEvalRuleMongoModel =
  (models.AiOrderingEvalRule as Model<AiOrderingEvalRuleEntity> | undefined) ??
  model<AiOrderingEvalRuleEntity>(
    'AiOrderingEvalRule',
    aiOrderingEvalRuleSchema,
  );

export const AiOrderingEvalGroupMongoModel =
  (models.AiOrderingEvalGroup as
    | Model<AiOrderingEvalGroupEntity>
    | undefined) ??
  model<AiOrderingEvalGroupEntity>(
    'AiOrderingEvalGroup',
    aiOrderingEvalGroupSchema,
  );
