import { startAiOrderingEvalRunRequestSchema } from '@/models/aiOrderingEval';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  toAdminFailure,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type {
  EvalRunGrading,
  StartAiOrderingEvalRunRequest,
} from '@/models/aiOrderingEval';

export type StartEvalRunResult =
  | { status: 'started'; runId: string }
  | AdminCommandFailure;

export type EvalRunMutationCommands = {
  startRun(request: StartAiOrderingEvalRunRequest): Promise<StartEvalRunResult>;
  cancelRun(
    runId: string,
  ): Promise<{ status: 'cancelled' } | AdminCommandFailure>;
  rerunRun(runId: string): Promise<StartEvalRunResult>;
  startGrading(
    runId: string,
  ): Promise<
    { status: 'started'; grading: EvalRunGrading } | AdminCommandFailure
  >;
};

export function createEvalRunMutationCommands(): EvalRunMutationCommands {
  return {
    async startRun(request) {
      const parsed = startAiOrderingEvalRunRequestSchema.safeParse(request);

      if (!parsed.success) return toAdminFailure('invalid');

      try {
        const run = await adminAiOrderingEvalService.startRun(parsed.data);

        return { status: 'started', runId: run.id };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },

    async cancelRun(runId) {
      try {
        await adminAiOrderingEvalService.cancelRun(runId);
        return { status: 'cancelled' };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },

    async startGrading(runId) {
      try {
        const grading = await adminAiOrderingEvalService.startGrading(runId);

        return { status: 'started', grading };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },

    async rerunRun(runId) {
      try {
        const run = await adminAiOrderingEvalService.rerunRun(runId);

        return { status: 'started', runId: run.id };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },
  };
}
