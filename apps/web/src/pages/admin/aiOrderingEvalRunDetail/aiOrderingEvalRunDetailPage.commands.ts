import { createEvalRunDetailCommands } from '@/features/admin/aiOrderingEval/runs/detail/commands';
import { createEvalRunMutationCommands } from '@/features/admin/aiOrderingEval/runs/mutations/commands';

import type { EvalRunDetailActions } from '@/features/admin/aiOrderingEval/runs/detail/actions';
import type { EvalRunDetailCommands } from '@/features/admin/aiOrderingEval/runs/detail/commands';
import type { EvalRunMutationCommands } from '@/features/admin/aiOrderingEval/runs/mutations/commands';

export type AiOrderingEvalRunDetailPageCommands = EvalRunDetailCommands &
  Pick<EvalRunMutationCommands, 'rerunRun'> & {
    startGrading(
      runId: string,
      isStillShown: () => boolean,
    ): ReturnType<EvalRunMutationCommands['startGrading']>;
    /** `isStillShown` says whether the page still shows this run. */
    cancelRun(
      runId: string,
      isStillShown: () => boolean,
    ): ReturnType<EvalRunMutationCommands['cancelRun']>;
  };

export function createAiOrderingEvalRunDetailPageCommands(
  actions: EvalRunDetailActions,
): AiOrderingEvalRunDetailPageCommands {
  const detail = createEvalRunDetailCommands(actions);
  const mutations = createEvalRunMutationCommands();

  return {
    loadRun: detail.loadRun,
    refreshRun: detail.refreshRun,
    rerunRun: mutations.rerunRun,

    async startGrading(runId, isStillShown) {
      const result = await mutations.startGrading(runId);

      if (!isStillShown()) return result;

      // Shown before the read, which may fail: polling starts from this.
      if (result.status === 'started') {
        actions.gradingStarted(runId, result.grading);
      }

      // Read again either way: a refusal can mean one is already running.
      await detail.refreshRun(runId);
      return result;
    },

    async cancelRun(runId, isStillShown) {
      const result = await mutations.cancelRun(runId);

      // Read again either way: a refusal means the run has already stopped.
      // Not once the page has moved on: this read would supersede the load of
      // the run it shows now.
      if (isStillShown()) await detail.refreshRun(runId);
      return result;
    },
  };
}
