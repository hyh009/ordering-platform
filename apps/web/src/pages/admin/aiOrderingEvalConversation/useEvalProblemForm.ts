import { EMPTY_EVAL_PROBLEM_FORM } from '@/models/aiOrderingEval';
import { useFormState } from '@/shared/hooks/useFormState';

export function useEvalProblemForm() {
  return useFormState(EMPTY_EVAL_PROBLEM_FORM);
}
