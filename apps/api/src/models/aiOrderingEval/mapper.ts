import { toAiOrderingPromptPreludeDtos } from '@src/models/aiOrdering/mapper';

import type {
  AiOrderingEvalConversationDetailDto,
  AiOrderingEvalConversationSummaryDto,
  AiOrderingEvalRunDetailDto,
  AiOrderingEvalRunSummaryDto,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalConversationSummary,
  AiOrderingEvalRunEntity,
  AiOrderingEvalStatusCounts,
} from '@src/models/aiOrderingEval/model';

const iso = (value: Date | undefined) => value?.toISOString();

export function toAiOrderingEvalRunSummaryDto(
  run: AiOrderingEvalRunEntity,
  counts: AiOrderingEvalStatusCounts,
): AiOrderingEvalRunSummaryDto {
  const startedAt = iso(run.startedAt);
  const finishedAt = iso(run.finishedAt);

  return {
    id: run.id,
    organizationId: run.organizationId,
    storeId: run.storeId,
    status: run.status,
    versionId: run.versionId,
    models: {
      assistant: { ...run.models.assistant },
      simulator: { ...run.models.simulator },
    },
    ...(run.turnBudget !== undefined ? { turnBudget: run.turnBudget } : {}),
    goalCount: run.goals.length,
    counts: { ...counts },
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
  conversation: AiOrderingEvalConversationSummary,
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
    ...(conversation.error ? { error: conversation.error } : {}),
    ...(startedAt ? { startedAt } : {}),
    ...(finishedAt ? { finishedAt } : {}),
  };
}

export function toAiOrderingEvalRunDetailDto(
  run: AiOrderingEvalRunEntity,
  counts: AiOrderingEvalStatusCounts,
  conversations: AiOrderingEvalConversationSummary[],
): AiOrderingEvalRunDetailDto {
  return {
    ...toAiOrderingEvalRunSummaryDto(run, counts),
    goals: run.goals,
    menu: run.menu,
    promptPreludes: toAiOrderingPromptPreludeDtos(run.promptPreludes),
    conversations: conversations.map(toAiOrderingEvalConversationSummaryDto),
  };
}

/**
 * The full record, trace included. Only the platform's own read calls this; a
 * merchant-facing read would drop `trace`.
 */
export function toAiOrderingEvalConversationDetailDto(
  conversation: AiOrderingEvalConversationEntity,
): AiOrderingEvalConversationDetailDto {
  return {
    ...toAiOrderingEvalConversationSummaryDto({
      ...conversation,
      turnCount: conversation.turns.length,
    }),
    goal: conversation.goal,
    seed: conversation.goal.seed,
    models: { ...conversation.models },
    ...(conversation.brief !== undefined ? { brief: conversation.brief } : {}),
    turns: conversation.turns,
    invalidOutputs: conversation.invalidOutputs,
    finalOwnCart: conversation.finalOwnCart,
    ...(conversation.trace ? { trace: conversation.trace } : {}),
    ...(conversation.simulatorTrace
      ? { simulatorTrace: conversation.simulatorTrace }
      : {}),
  };
}
