import { aiOrderingEvalRuleMongoRepository } from '@src/repositories/aiOrderingEvalRule/mongo.repository';

import type {
  AiOrderingEvalGroupEntity,
  AiOrderingEvalRuleEntity,
  SaveAiOrderingEvalGroupInput,
  SaveAiOrderingEvalRuleInput,
} from '@src/models/aiOrderingEvalRule/model';

/**
 * Custom rules and groups. An id that is not one of its own is simply not
 * found. Lists are oldest first.
 */
export type AiOrderingEvalRuleRepository = {
  listRules(): Promise<AiOrderingEvalRuleEntity[]>;
  findRulesByIds(ids: string[]): Promise<AiOrderingEvalRuleEntity[]>;
  createRule(
    input: SaveAiOrderingEvalRuleInput,
  ): Promise<AiOrderingEvalRuleEntity>;
  updateRule(
    id: string,
    input: SaveAiOrderingEvalRuleInput,
  ): Promise<AiOrderingEvalRuleEntity | null>;
  deleteRule(id: string): Promise<boolean>;
  /** With `storeId`, the shared groups and that store's; without, all. */
  listGroups(filter: {
    storeId?: string | undefined;
  }): Promise<AiOrderingEvalGroupEntity[]>;
  findGroupsByIds(ids: string[]): Promise<AiOrderingEvalGroupEntity[]>;
  findGroupsByRuleId(ruleId: string): Promise<AiOrderingEvalGroupEntity[]>;
  createGroup(
    input: SaveAiOrderingEvalGroupInput,
  ): Promise<AiOrderingEvalGroupEntity>;
  /** Replaces the group; without `storeId` it becomes shared. */
  updateGroup(
    id: string,
    input: SaveAiOrderingEvalGroupInput,
  ): Promise<AiOrderingEvalGroupEntity | null>;
  deleteGroup(id: string): Promise<boolean>;
};

export const aiOrderingEvalRuleRepository: AiOrderingEvalRuleRepository =
  aiOrderingEvalRuleMongoRepository;
