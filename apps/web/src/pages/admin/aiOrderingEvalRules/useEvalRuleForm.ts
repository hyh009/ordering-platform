import { EMPTY_EVAL_RULE_FORM } from '@/models/aiOrderingEval';
import { useFormState } from '@/shared/hooks/useFormState';

export function useEvalRuleForm() {
  return useFormState(EMPTY_EVAL_RULE_FORM);
}
