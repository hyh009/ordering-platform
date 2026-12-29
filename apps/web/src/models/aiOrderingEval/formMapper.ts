/** The values the eval forms start from. */

import type {
  EvalGroup,
  EvalProblem,
  EvalProblemLevel,
  EvalProblemSide,
  EvalRule,
  EvalRuleAction,
} from './types';

export type EvalProblemFormValues = {
  type: string;
  level: EvalProblemLevel;
  who: EvalProblemSide;
  firstTurn: string;
  lastTurn: string;
  /** A product id or `none`, or a kind's label, by the type. */
  subject: string;
  reason: string;
};

export const EMPTY_EVAL_PROBLEM_FORM: EvalProblemFormValues = {
  type: '',
  level: 'small',
  who: 'assistant',
  firstTurn: '1',
  lastTurn: '1',
  subject: '',
  reason: '',
};

export function toEvalProblemForm(problem: EvalProblem): EvalProblemFormValues {
  return {
    type: problem.type,
    level: problem.level ?? 'small',
    who: problem.who,
    firstTurn: String(problem.firstTurn),
    lastTurn: String(problem.lastTurn),
    subject: problem.subject ?? '',
    reason: problem.reason,
  };
}

/** The kinds a custom rule can have. */
export const CUSTOM_EVAL_RULE_KINDS = ['instruction', 'order_size'] as const;

export type CustomEvalRuleKind = (typeof CUSTOM_EVAL_RULE_KINDS)[number];

type CustomEvalRuleAction = Extract<
  EvalRuleAction,
  { kind: CustomEvalRuleKind }
>;

export function isCustomEvalRuleAction(
  action: EvalRuleAction,
): action is CustomEvalRuleAction {
  return (CUSTOM_EVAL_RULE_KINDS as readonly string[]).includes(action.kind);
}

export type EvalRuleFormValues = {
  name: string;
  kind: CustomEvalRuleKind;
  text: string;
  needsOptions: boolean;
  min: string;
  max: string;
};

export const EMPTY_EVAL_RULE_FORM: EvalRuleFormValues = {
  name: '',
  kind: 'instruction',
  text: '',
  needsOptions: false,
  min: '1',
  max: '2',
};

/** `null` for a kind that cannot be a custom rule. */
export function toEvalRuleFormValues({
  name,
  action,
}: Pick<EvalRule, 'name' | 'action'>): EvalRuleFormValues | null {
  if (!isCustomEvalRuleAction(action)) return null;

  return action.kind === 'instruction'
    ? {
        ...EMPTY_EVAL_RULE_FORM,
        name,
        text: action.text,
        needsOptions: action.needsOptions ?? false,
      }
    : {
        ...EMPTY_EVAL_RULE_FORM,
        name,
        kind: 'order_size',
        min: String(action.min),
        max: String(action.max),
      };
}

export type EvalGroupFormValues = {
  name: string;
  ruleIds: string[];
  scope: 'shared' | 'store';
  organizationId: string;
  storeId: string;
};

export const EMPTY_EVAL_GROUP_FORM: EvalGroupFormValues = {
  name: '',
  ruleIds: [],
  scope: 'shared',
  organizationId: '',
  storeId: '',
};

export function toEvalGroupFormValues({
  name,
  ruleIds,
  storeId,
  organizationId,
}: Pick<
  EvalGroup,
  'name' | 'ruleIds' | 'storeId' | 'organizationId'
>): EvalGroupFormValues {
  return {
    name,
    ruleIds: [...ruleIds],
    scope: storeId ? 'store' : 'shared',
    organizationId: organizationId ?? '',
    storeId: storeId ?? '',
  };
}
