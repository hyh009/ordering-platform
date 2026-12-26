import { tDefault } from '@/app/i18n';
import { generateAiOrderingEvalGoalsRequestSchema } from '@/models/aiOrderingEval';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  toAdminFailure,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type { GenerateAiOrderingEvalGoalsRequest } from '@/models/aiOrderingEval';
import type { EvalStartRunActions } from './actions';

export type GenerateEvalGoalsResult =
  | { status: 'generated' }
  /** The batch was discarded or drawn again before this one arrived. */
  | { status: 'stale' }
  | (AdminCommandFailure & { fieldErrors?: { count?: string } });

export type EvalStartRunCommands = {
  loadModels(): Promise<{ status: 'loaded' } | AdminCommandFailure>;
  generateGoals(
    request: GenerateAiOrderingEvalGoalsRequest,
  ): Promise<GenerateEvalGoalsResult>;
  discardBatch(): void;
};

export function createEvalStartRunCommands(
  actions: EvalStartRunActions,
): EvalStartRunCommands {
  let latest = 0;

  return {
    async loadModels() {
      actions.modelsLoadStarted();

      try {
        actions.modelsLoadSucceeded(
          await adminAiOrderingEvalService.listModels(),
        );
        return { status: 'loaded' };
      } catch (error) {
        const failure = mapAdminApiError(error);

        actions.modelsLoadFailed(failure.message);
        return failure;
      }
    },

    async generateGoals(request) {
      const parsed =
        generateAiOrderingEvalGoalsRequestSchema.safeParse(request);

      if (!parsed.success) {
        const count = parsed.error.issues.some(
          (issue) => issue.path[0] === 'count',
        );

        return {
          ...toAdminFailure('invalid'),
          ...(count
            ? {
                fieldErrors: {
                  count: tDefault(
                    'admin.aiOrderingEval.form.countInvalid',
                    'Enter a whole number from 1 to 100.',
                  ),
                },
              }
            : {}),
        };
      }

      latest += 1;
      const sequence = latest;

      actions.generateStarted();

      try {
        const batch = await adminAiOrderingEvalService.generateGoals(
          parsed.data,
        );

        if (sequence !== latest) return { status: 'stale' };

        actions.generateSucceeded(batch);
        return { status: 'generated' };
      } catch (error) {
        if (sequence !== latest) return { status: 'stale' };

        actions.generateFailed();
        return mapAdminApiError(error);
      }
    },

    discardBatch() {
      latest += 1;
      actions.batchDiscarded();
    },
  };
}
