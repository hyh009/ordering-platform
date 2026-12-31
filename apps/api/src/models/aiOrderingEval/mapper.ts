import { toAiOrderingPromptPreludeDtos } from '@src/models/aiOrdering/mapper';
import {
  toAiOrderingEvalConversationGradingDetailDto,
  toAiOrderingEvalConversationGradingDto,
  toAiOrderingEvalProblemTypeDtos,
  toAiOrderingEvalRunGradingDto,
} from '@src/models/aiOrderingEval/gradeMapper';
import {
  toAiOrderingEvalRunUsageDto,
  toAiOrderingEvalUsageDto,
} from '@src/models/aiOrderingEval/usageMapper';

import type {
  AiOrderingEvalCartGrade,
  AiOrderingEvalConversationDetailDto,
  AiOrderingEvalConversationSummaryDto,
  AiOrderingEvalRunDetailDto,
  AiOrderingEvalRunSummaryDto,
  LocalizedStringDto,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalConversationSummary,
  AiOrderingEvalRunEntity,
  AiOrderingEvalStatusCounts,
  AiOrderingEvalStopReasonCounts,
} from '@src/models/aiOrderingEval/model';
import type { SimulatorExpectedLine } from '@src/modules/aiOrdering/evaluation/simulator/types';

const iso = (value: Date | undefined) => value?.toISOString();

/** What a run summary holds that is worked out when it is read. */
export type AiOrderingEvalRunReadFacts = {
  counts: AiOrderingEvalStatusCounts;
  stopReasonCounts: AiOrderingEvalStopReasonCounts;
  storeName?: LocalizedStringDto | undefined;
};

export function toAiOrderingEvalRunSummaryDto(
  run: AiOrderingEvalRunEntity,
  { counts, stopReasonCounts, storeName }: AiOrderingEvalRunReadFacts,
): AiOrderingEvalRunSummaryDto {
  const startedAt = iso(run.startedAt);
  const finishedAt = iso(run.finishedAt);

  return {
    id: run.id,
    organizationId: run.organizationId,
    storeId: run.storeId,
    status: run.status,
    versionId: run.versionId,
    ...(run.guestVersion ? { guestVersion: run.guestVersion } : {}),
    models: {
      assistant: { ...run.models.assistant },
      simulator: { ...run.models.simulator },
    },
    ...(run.turnBudget !== undefined ? { turnBudget: run.turnBudget } : {}),
    ...(run.pickMode ? { pickMode: run.pickMode } : {}),
    goalCount: run.goals.length,
    counts: { ...counts },
    stopReasonCounts: { ...stopReasonCounts },
    ...(storeName ? { storeName: { ...storeName } } : {}),
    ...(run.rerunOfRunId ? { rerunOfRunId: run.rerunOfRunId } : {}),
    createdByUserId: run.createdByUserId,
    ...(run.error ? { error: run.error } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

export function toAiOrderingEvalConversationSummaryDto(
  conversation: Omit<AiOrderingEvalConversationSummary, 'finalOwnCart'>,
  cartGrade: AiOrderingEvalCartGrade,
  /** What the usage is priced on; one run's conversations share them. */
  runModels: AiOrderingEvalRunEntity['models'],
): AiOrderingEvalConversationSummaryDto {
  const startedAt = iso(conversation.startedAt);
  const finishedAt = iso(conversation.finishedAt);

  return {
    id: conversation.id,
    runId: conversation.runId,
    index: conversation.index,
    goalId: conversation.goal.id,
    locale: conversation.goal.locale,
    status: conversation.status,
    ...(conversation.stopReason ? { stopReason: conversation.stopReason } : {}),
    ...(conversation.stopDetail ? { stopDetail: conversation.stopDetail } : {}),
    assistantRuns: conversation.assistantRuns,
    turnCount: conversation.turnCount,
    cartGrade,
    grading: toAiOrderingEvalConversationGradingDto(conversation),
    ...(conversation.error ? { error: conversation.error } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
    ...(conversation.usage
      ? { usage: toAiOrderingEvalUsageDto(conversation.usage, runModels) }
      : {}),
  };
}

export function toAiOrderingEvalRunDetailDto(
  run: AiOrderingEvalRunEntity,
  facts: AiOrderingEvalRunReadFacts,
  conversations: {
    conversation: AiOrderingEvalConversationSummary;
    cartGrade: AiOrderingEvalCartGrade;
  }[],
): AiOrderingEvalRunDetailDto {
  const usage = toAiOrderingEvalRunUsageDto(
    conversations.map(({ conversation }) => conversation),
    run.models,
  );

  return {
    ...toAiOrderingEvalRunSummaryDto(run, facts),
    ...(usage ? { usage } : {}),
    goals: run.goals,
    menu: run.menu,
    promptPreludes: toAiOrderingPromptPreludeDtos(run.promptPreludes),
    conversations: conversations.map(({ conversation, cartGrade }) =>
      toAiOrderingEvalConversationSummaryDto(
        conversation,
        cartGrade,
        run.models,
      ),
    ),
    grading: toAiOrderingEvalRunGradingDto(
      run,
      conversations.map(({ conversation }) => conversation),
    ),
    problemTypes: toAiOrderingEvalProblemTypeDtos(),
  };
}

/**
 * The full record, trace included. Only the platform's own read calls this; a
 * merchant-facing read would drop `trace`.
 */
export function toAiOrderingEvalConversationDetailDto(
  conversation: AiOrderingEvalConversationEntity,
  grading: {
    cartGrade: AiOrderingEvalCartGrade;
    expectedFinalCart?: Required<SimulatorExpectedLine>[] | undefined;
    runModels: AiOrderingEvalRunEntity['models'];
  },
): AiOrderingEvalConversationDetailDto {
  return {
    ...toAiOrderingEvalConversationSummaryDto(
      { ...conversation, turnCount: conversation.turns.length },
      grading.cartGrade,
      grading.runModels,
    ),
    grading: toAiOrderingEvalConversationGradingDetailDto({
      ...conversation,
      turnCount: conversation.turns.length,
    }),
    ...(conversation.gradingTranscript
      ? {
          gradingTranscript: {
            ...conversation.gradingTranscript,
            at: conversation.gradingTranscript.at.toISOString(),
          },
        }
      : {}),
    goal: conversation.goal,
    seed: conversation.goal.seed,
    models: { ...conversation.models },
    ...(conversation.brief !== undefined ? { brief: conversation.brief } : {}),
    turns: conversation.turns,
    invalidOutputs: conversation.invalidOutputs,
    finalOwnCart: conversation.finalOwnCart,
    ...(grading.expectedFinalCart
      ? {
          expectedFinalCart: grading.expectedFinalCart.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            optionIds: [...line.optionIds],
          })),
        }
      : {}),
    ...(conversation.trace ? { trace: conversation.trace } : {}),
    ...(conversation.simulatorTrace
      ? { simulatorTrace: conversation.simulatorTrace }
      : {}),
  };
}
