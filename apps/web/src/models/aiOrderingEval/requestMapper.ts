/** Form values to requests, and the choices the forms offer. */

import type {
  EvalGroupFormValues,
  EvalProblemFormValues,
  EvalRuleFormValues,
} from './formMapper';
import type {
  EvalGoalBatch,
  EvalGradingDetail,
  EvalGroup,
  EvalModelChoice,
  EvalPickMode,
  GenerateAiOrderingEvalGoalsRequest,
  SaveAiOrderingEvalGradeRequest,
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
  pickMode: EvalPickMode,
): StartAiOrderingEvalRunRequest {
  return { storeId: batch.storeId, goals: batch.goals, models, pickMode };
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

type EvalProblemRequest = SaveAiOrderingEvalGradeRequest['problems'][number];

// An empty field is not a number, and must not read as 0.
const turnNumber = (value: string) =>
  value.trim() ? Number(value) : Number.NaN;

export function fromEvalProblemForm(
  values: EvalProblemFormValues,
  hasLevels: boolean,
): EvalProblemRequest {
  const subject = values.subject.trim();

  return {
    type: values.type,
    ...(hasLevels ? { level: values.level } : {}),
    who: values.who,
    firstTurn: turnNumber(values.firstTurn),
    lastTurn: turnNumber(values.lastTurn),
    reason: values.reason.trim(),
    ...(subject ? { subject } : {}),
  };
}

/**
 * The result in use as a request: every save sends the whole result. Without
 * one — grading failed — an empty list and no word on the guest.
 */
export function toEvalGradeRequest(
  grading: EvalGradingDetail,
): SaveAiOrderingEvalGradeRequest {
  return {
    ...(grading.guestValid === undefined
      ? {}
      : { guestValid: grading.guestValid }),
    problems: (grading.problems ?? []).map(
      ({ points: _points, ...problem }) => {
        void _points;
        return problem;
      },
    ),
  };
}
