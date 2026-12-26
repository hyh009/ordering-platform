import { createEvalConversationDetailCommands } from '@/features/admin/aiOrderingEval/conversations/detail/commands';

import type { EvalConversationDetailActions } from '@/features/admin/aiOrderingEval/conversations/detail/actions';

export function createAiOrderingEvalConversationPageCommands(
  actions: EvalConversationDetailActions,
) {
  return createEvalConversationDetailCommands(actions);
}
