import { useFormState } from '@/shared/hooks/useFormState';

import type { EvalPickMode } from '@/models/aiOrderingEval';

export type EvalRunStartFormValues = {
  organizationId: string;
  storeId: string;
  count: string;
  includeSoldOut: boolean;
  /** `null` until a group is ticked or unticked: the built-in ones. */
  tickedGroupIds: string[] | null;
  /** `null` until a model is chosen: the server's default. */
  assistantKey: string | null;
  simulatorKey: string | null;
  pickMode: EvalPickMode;
};

/** `prefill` is the store a link to the page names. */
export function useEvalRunStartForm(prefill: {
  organizationId: string;
  storeId: string;
}) {
  return useFormState<EvalRunStartFormValues>({
    ...prefill,
    count: '20',
    includeSoldOut: true,
    tickedGroupIds: null,
    assistantKey: null,
    simulatorKey: null,
    pickMode: 'alternate',
  });
}
