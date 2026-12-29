import { createEvalConversationDetailCommands } from '@/features/admin/aiOrderingEval/conversations/detail/commands';
import { createEvalConversationMutationCommands } from '@/features/admin/aiOrderingEval/conversations/mutations/commands';

import type { EvalConversationDetailActions } from '@/features/admin/aiOrderingEval/conversations/detail/actions';
import type {
  EvalConversationMutationCommands,
  SaveEvalGradeResult,
} from '@/features/admin/aiOrderingEval/conversations/mutations/commands';

export function createAiOrderingEvalConversationPageCommands(
  actions: EvalConversationDetailActions,
) {
  const mutations = createEvalConversationMutationCommands();

  /** Puts what a save answered with on the page. */
  async function applied(
    saving: Promise<SaveEvalGradeResult>,
  ): Promise<SaveEvalGradeResult> {
    const result = await saving;

    if (result.status === 'saved') {
      actions.conversationUpdated(result.conversation);
    }

    return result;
  }

  const saveGrade: EvalConversationMutationCommands['saveGrade'] = (...input) =>
    applied(mutations.saveGrade(...input));
  const clearGrade: EvalConversationMutationCommands['clearGrade'] = (
    ...input
  ) => applied(mutations.clearGrade(...input));

  return {
    ...createEvalConversationDetailCommands(actions),
    saveGrade,
    clearGrade,
  };
}
