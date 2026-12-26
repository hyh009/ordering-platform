import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type { EvalLibraryActions } from './actions';

export type EvalLibraryCommands = {
  /** With `storeId`, the groups that store can use; without, every group. */
  loadLibrary(
    storeId?: string,
  ): Promise<{ status: 'loaded' } | AdminCommandFailure>;
};

export function createEvalLibraryCommands(
  actions: EvalLibraryActions,
): EvalLibraryCommands {
  return {
    async loadLibrary(storeId) {
      actions.loadStarted();

      try {
        const [rules, groups] = await Promise.all([
          adminAiOrderingEvalService.listRules(),
          adminAiOrderingEvalService.listGroups(storeId),
        ]);

        actions.loadSucceeded({ rules, groups });
        return { status: 'loaded' };
      } catch (error) {
        const failure = mapAdminApiError(error);

        actions.loadFailed(failure.message);
        return failure;
      }
    },
  };
}
