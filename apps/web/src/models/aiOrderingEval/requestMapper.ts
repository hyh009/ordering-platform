/** Form values to requests, and the choices the forms offer. */

import type { EvalGroupFormValues, EvalRuleFormValues } from './formMapper';
import type {
  EvalGoalBatch,
  EvalGroup,
  EvalModelChoice,
  GenerateAiOrderingEvalGoalsRequest,
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalRuleRequest,
  StartAiOrderingEvalRunRequest,
} from './types';

export type GenerateEvalGoalsFormValues = {
  storeId: string;
  count: string;
  includeSoldOut: boolean;
  groupIds: string[];
};

export function toGenerateEvalGoalsRequest({
  storeId,
  count,
  includeSoldOut,
  groupIds,
}: GenerateEvalGoalsFormValues): GenerateAiOrderingEvalGoalsRequest {
  return {
    storeId,
    // An empty field is not a number, and must not read as 0 or the default.
    count: count.trim() ? Number(count) : Number.NaN,
    includeSoldOut,
    groupIds,
  };
}

/** The goals on screen as they are, for the store they were drawn from. */
export function toStartEvalRunRequest(
  batch: EvalGoalBatch,
  models: { assistant: EvalModelChoice; simulator: EvalModelChoice },
): StartAiOrderingEvalRunRequest {
  return { storeId: batch.storeId, goals: batch.goals, models };
}

export const toEvalModelKey = ({ provider, model }: EvalModelChoice) =>
  `${provider}/${model}`;

/** The groups ticked before the user touches any. */
export function toDefaultEvalGroupIds(groups: EvalGroup[]): string[] {
  return groups.filter((group) => group.builtIn).map((group) => group.id);
}

/** The ticks that hold for another store: its own groups do not. */
export function keepSharedEvalGroupIds(
  groupIds: string[],
  groups: EvalGroup[],
): string[] {
  const own = new Set(
    groups.filter((group) => group.storeId).map((group) => group.id),
  );

  return groupIds.filter((id) => !own.has(id));
}

export function toSaveEvalRuleRequest(
  values: EvalRuleFormValues,
): SaveAiOrderingEvalRuleRequest {
  return {
    name: values.name,
    action:
      values.kind === 'instruction'
        ? {
            kind: 'instruction',
            text: values.text,
            ...(values.needsOptions ? { needsOptions: true } : {}),
          }
        : {
            kind: 'order_size',
            min: Number(values.min),
            max: Number(values.max),
          },
  };
}

export function toSaveEvalGroupRequest({
  name,
  ruleIds,
  scope,
  storeId,
}: EvalGroupFormValues): SaveAiOrderingEvalGroupRequest {
  return {
    name,
    ruleIds,
    // An empty store id is refused: a one-store group needs its store.
    ...(scope === 'store' ? { storeId } : {}),
  };
}
