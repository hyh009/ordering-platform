import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type { EvalRunDetailActions } from './actions';

/** `stale`: a later read was started, so this one's answer was dropped. */
export type LoadEvalRunResult =
  | { status: 'loaded' }
  | { status: 'stale' }
  | AdminCommandFailure;

export type EvalRunDetailCommands = {
  loadRun(runId: string): Promise<LoadEvalRunResult>;
  /**
   * Reads the run again behind the page: no loading state, and a failure
   * leaves what is shown.
   */
  refreshRun(runId: string): Promise<LoadEvalRunResult>;
};

export function createEvalRunDetailCommands(
  actions: EvalRunDetailActions,
): EvalRunDetailCommands {
  let latest = 0;

  async function read(
    runId: string,
    onFailure: (message: string) => void,
  ): Promise<LoadEvalRunResult> {
    latest += 1;
    const sequence = latest;

    try {
      const run = await adminAiOrderingEvalService.getRun(runId);

      if (sequence !== latest) return { status: 'stale' };

      actions.loadSucceeded(run);
      return { status: 'loaded' };
    } catch (error) {
      if (sequence !== latest) return { status: 'stale' };

      const failure = mapAdminApiError(error);

      onFailure(failure.message);
      return failure;
    }
  }

  return {
    async loadRun(runId) {
      actions.loadStarted(runId);

      return read(runId, actions.loadFailed);
    },

    async refreshRun(runId) {
      return read(runId, () => undefined);
    },
  };
}
