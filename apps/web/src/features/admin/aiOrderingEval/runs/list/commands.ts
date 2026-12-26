import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type { EvalRunListActions } from './actions';

export type EvalRunListCommands = {
  /** `stale`: a later page was asked for, so this answer was dropped. */
  loadRuns(input: {
    page: number;
    pageSize: number;
  }): Promise<{ status: 'loaded' } | { status: 'stale' } | AdminCommandFailure>;
};

export function createEvalRunListCommands(
  actions: EvalRunListActions,
): EvalRunListCommands {
  let latest = 0;

  return {
    async loadRuns(input) {
      latest += 1;
      const sequence = latest;

      actions.loadStarted();

      try {
        const result = await adminAiOrderingEvalService.listRuns(input);

        if (sequence !== latest) return { status: 'stale' };

        actions.loadSucceeded(result);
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
