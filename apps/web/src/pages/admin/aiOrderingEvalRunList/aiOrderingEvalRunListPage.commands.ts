import { createEvalRunListCommands } from '@/features/admin/aiOrderingEval/runs/list/commands';

import type { EvalRunListActions } from '@/features/admin/aiOrderingEval/runs/list/actions';

export function createAiOrderingEvalRunListPageCommands(
  actions: EvalRunListActions,
) {
  return createEvalRunListCommands(actions);
}
