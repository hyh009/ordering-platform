import { createEvalLibraryCommands } from '@/features/admin/aiOrderingEval/library/list/commands';
import { createEvalRunMutationCommands } from '@/features/admin/aiOrderingEval/runs/mutations/commands';
import { createEvalStartRunCommands } from '@/features/admin/aiOrderingEval/startRun/commands';
import { toStartEvalRunRequest } from '@/models/aiOrderingEval';

import type { EvalLibraryActions } from '@/features/admin/aiOrderingEval/library/list/actions';
import type { StartEvalRunResult } from '@/features/admin/aiOrderingEval/runs/mutations/commands';
import type { EvalStartRunActions } from '@/features/admin/aiOrderingEval/startRun/actions';
import type { EvalStartRunCommands } from '@/features/admin/aiOrderingEval/startRun/commands';
import type {
  EvalGoalBatch,
  EvalModelChoice,
  EvalPickMode,
} from '@/models/aiOrderingEval';

export type AiOrderingEvalRunStartPageCommands = EvalStartRunCommands & {
  /** Starts a run with the batch's goals as they are. */
  startRun(
    batch: EvalGoalBatch,
    models: { assistant: EvalModelChoice; simulator: EvalModelChoice },
    pickMode: EvalPickMode,
  ): Promise<StartEvalRunResult>;
};

export function createAiOrderingEvalRunStartPageCommands(
  actions: EvalStartRunActions,
): AiOrderingEvalRunStartPageCommands {
  const mutations = createEvalRunMutationCommands();

  return {
    ...createEvalStartRunCommands(actions),

    startRun(batch, models, pickMode) {
      return mutations.startRun(toStartEvalRunRequest(batch, models, pickMode));
    },
  };
}

/** The groups one store can use: made again for each store chosen. */
export function createAiOrderingEvalRunStartLibraryCommands(
  actions: EvalLibraryActions,
) {
  return createEvalLibraryCommands(actions);
}
