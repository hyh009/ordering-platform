import { tDefault } from '@/app/i18n';
import {
  AI_ORDERING_EVAL_GRADE_LIMITS,
  saveAiOrderingEvalGradeRequestSchema,
} from '@/models/aiOrderingEval';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';
import {
  mapAdminApiError,
  toAdminFailure,
  type AdminCommandFailure,
} from '@/services/utils/adminApiError';

import type {
  EvalConversationDetail,
  SaveAiOrderingEvalGradeRequest,
} from '@/models/aiOrderingEval';

export type EvalGradeField =
  keyof SaveAiOrderingEvalGradeRequest['problems'][number];

/** By the path of the field in the request. */
export type EvalGradeFieldErrors = Partial<
  Record<`problems.${number}.${EvalGradeField}`, string>
>;

export type SaveEvalGradeResult =
  | { status: 'saved'; conversation: EvalConversationDetail }
  | (AdminCommandFailure & { fieldErrors?: EvalGradeFieldErrors });

export type EvalConversationMutationCommands = {
  saveGrade(
    runId: string,
    conversationId: string,
    request: SaveAiOrderingEvalGradeRequest,
  ): Promise<SaveEvalGradeResult>;
  /** Back to the model's result. */
  clearGrade(
    runId: string,
    conversationId: string,
  ): Promise<SaveEvalGradeResult>;
};

const { turnNumber, reasonLength, subjectLength } =
  AI_ORDERING_EVAL_GRADE_LIMITS;

function fieldMessage(field: EvalGradeField): string {
  switch (field) {
    case 'firstTurn':
      return tDefault(
        'admin.aiOrderingEval.grading.form.firstTurnInvalid',
        'Enter a turn from 1 to {{max}}.',
        { max: turnNumber },
      );
    case 'lastTurn':
      return tDefault(
        'admin.aiOrderingEval.grading.form.lastTurnInvalid',
        'Enter a turn from the first turn to {{max}}.',
        { max: turnNumber },
      );
    case 'reason':
      return tDefault(
        'admin.aiOrderingEval.grading.form.reasonTooLong',
        'Keep the reason within {{max}} characters.',
        { max: reasonLength },
      );
    case 'subject':
      return tDefault(
        'admin.aiOrderingEval.grading.form.kindTooLong',
        'Keep the name within {{max}} characters.',
        { max: subjectLength },
      );
    default:
      return tDefault(
        'admin.aiOrderingEval.grading.form.choose',
        'Choose a value.',
      );
  }
}

function invalid(issues: { path: PropertyKey[] }[]) {
  const fieldErrors: EvalGradeFieldErrors = {};

  for (const { path } of issues) {
    const [list, index, field] = path;

    if (list === 'problems' && typeof index === 'number' && field) {
      const name = field as EvalGradeField;
      fieldErrors[`problems.${index}.${name}`] = fieldMessage(name);
    }
  }

  return { ...toAdminFailure('invalid'), fieldErrors };
}

export function createEvalConversationMutationCommands(): EvalConversationMutationCommands {
  return {
    async saveGrade(runId, conversationId, request) {
      const parsed = saveAiOrderingEvalGradeRequestSchema.safeParse(request);

      if (!parsed.success) return invalid(parsed.error.issues);

      try {
        const conversation = await adminAiOrderingEvalService.saveGrade(
          runId,
          conversationId,
          parsed.data,
        );

        return { status: 'saved', conversation };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },

    async clearGrade(runId, conversationId) {
      try {
        const conversation = await adminAiOrderingEvalService.clearGrade(
          runId,
          conversationId,
        );

        return { status: 'saved', conversation };
      } catch (error) {
        return mapAdminApiError(error);
      }
    },
  };
}
