import type {
  EvalConversationDetail,
  EvalConversationSummary,
  EvalGoalBatch,
  EvalGroup,
  EvalModels,
  EvalRule,
  EvalRunDetail,
  EvalRunSummary,
  GenerateAiOrderingEvalGoalsSuccessResponse,
} from './types';

function deserializeRunSummary(dto: EvalRunSummary): EvalRunSummary {
  return {
    id: dto.id,
    organizationId: dto.organizationId,
    storeId: dto.storeId,
    storeName: dto.storeName,
    status: dto.status,
    versionId: dto.versionId,
    guestVersion: dto.guestVersion,
    models: dto.models,
    turnBudget: dto.turnBudget,
    pickMode: dto.pickMode,
    goalCount: dto.goalCount,
    counts: dto.counts,
    stopReasonCounts: dto.stopReasonCounts,
    rerunOfRunId: dto.rerunOfRunId,
    createdByUserId: dto.createdByUserId,
    error: dto.error,
    startedAt: dto.startedAt,
    finishedAt: dto.finishedAt,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

function deserializeConversationSummary(
  dto: EvalConversationSummary,
): EvalConversationSummary {
  return {
    id: dto.id,
    runId: dto.runId,
    index: dto.index,
    goalId: dto.goalId,
    locale: dto.locale,
    status: dto.status,
    stopReason: dto.stopReason,
    stopDetail: dto.stopDetail,
    assistantRuns: dto.assistantRuns,
    turnCount: dto.turnCount,
    cartGrade: dto.cartGrade,
    grading: dto.grading,
    error: dto.error,
    startedAt: dto.startedAt,
    finishedAt: dto.finishedAt,
    usage: dto.usage,
  };
}

export const aiOrderingEvalModel = {
  deserializeRunSummary,

  deserializeRunDetail(dto: EvalRunDetail): EvalRunDetail {
    return {
      ...deserializeRunSummary(dto),
      goals: dto.goals,
      menu: dto.menu,
      promptPreludes: dto.promptPreludes,
      conversations: dto.conversations.map(deserializeConversationSummary),
      usage: dto.usage,
      grading: dto.grading,
      problemTypes: dto.problemTypes,
    };
  },

  deserializeConversationDetail(
    dto: EvalConversationDetail,
  ): EvalConversationDetail {
    return {
      ...deserializeConversationSummary(dto),
      grading: dto.grading,
      gradingTranscript: dto.gradingTranscript,
      goal: dto.goal,
      seed: dto.seed,
      models: dto.models,
      brief: dto.brief,
      turns: dto.turns,
      invalidOutputs: dto.invalidOutputs,
      finalOwnCart: dto.finalOwnCart,
      expectedFinalCart: dto.expectedFinalCart,
      trace: dto.trace,
      simulatorTrace: dto.simulatorTrace,
    };
  },

  deserializeModels(dto: EvalModels): EvalModels {
    return { models: dto.models, defaults: dto.defaults };
  },

  deserializeGoalBatch(
    storeId: string,
    dto: GenerateAiOrderingEvalGoalsSuccessResponse['data'],
  ): EvalGoalBatch {
    return {
      storeId,
      goals: dto.goals,
      coverage: dto.coverage,
      menu: dto.menu,
    };
  },

  deserializeRule(dto: EvalRule): EvalRule {
    return {
      id: dto.id,
      name: dto.name,
      action: dto.action,
      builtIn: dto.builtIn,
    };
  },

  deserializeGroup(dto: EvalGroup): EvalGroup {
    return {
      id: dto.id,
      name: dto.name,
      ruleIds: dto.ruleIds,
      storeId: dto.storeId,
      storeName: dto.storeName,
      organizationId: dto.organizationId,
      builtIn: dto.builtIn,
    };
  },
};
