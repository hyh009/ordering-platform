import type { AiOrderingEvalRuleAction } from '@repo/shared';

// The custom rules and groups a super admin saved. The built-in ones ship in
// code and are never stored.

export type AiOrderingEvalRuleEntity = {
  id: string;
  name: string;
  action: AiOrderingEvalRuleAction;
  createdAt: Date;
  updatedAt: Date;
};

export type AiOrderingEvalGroupEntity = {
  id: string;
  name: string;
  ruleIds: string[];
  /** The only store that can use the group; absent, every store can. */
  storeId?: string;
  createdAt: Date;
  updatedAt: Date;
};

export type SaveAiOrderingEvalRuleInput = {
  name: string;
  action: AiOrderingEvalRuleAction;
};

export type SaveAiOrderingEvalGroupInput = {
  name: string;
  ruleIds: string[];
  storeId?: string;
};
