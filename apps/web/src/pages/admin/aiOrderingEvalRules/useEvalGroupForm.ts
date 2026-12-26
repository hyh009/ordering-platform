import { EMPTY_EVAL_GROUP_FORM } from '@/models/aiOrderingEval';
import { useFormState } from '@/shared/hooks/useFormState';

export function useEvalGroupForm() {
  return useFormState(EMPTY_EVAL_GROUP_FORM);
}
