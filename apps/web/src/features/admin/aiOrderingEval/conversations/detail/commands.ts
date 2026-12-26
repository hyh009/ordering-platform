import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type { EvalConversationDetailActions } from './actions';

export type EvalConversationDetailCommands = {
  /** `stale`: a later load was started, so this one's answer was dropped. */
  loadConversation(
    runId: string,
    conversationId: string,
  ): Promise<{ status: 'loaded' } | { status: 'stale' } | AdminCommandFailure>;
};

export function createEvalConversationDetailCommands(
  actions: EvalConversationDetailActions,
): EvalConversationDetailCommands {
  let latest = 0;

  return {
    async loadConversation(runId, conversationId) {
      latest += 1;
      const sequence = latest;

      actions.loadStarted();

      try {
        const [run, conversation] = await Promise.all([
          adminAiOrderingEvalService.getRun(runId),
          adminAiOrderingEvalService.getConversation(runId, conversationId),
        ]);

        if (sequence !== latest) return { status: 'stale' };

        actions.loadSucceeded({ run, conversation });
        return { status: 'loaded' };
      } catch (error) {
        if (sequence !== latest) return { status: 'stale' };

        const failure = mapAdminApiError(error);

        actions.loadFailed(failure.message);
        return failure;
      }
    },
  };
}
