import { apiJson } from '@/api';
import { adminAiOrderingEvalPaths } from '@/api/paths/aiOrdering.paths';
import { aiOrderingEvalModel } from '@/models/aiOrderingEval';

import type {
  CancelAiOrderingEvalRunSuccessResponse,
  DeleteAiOrderingEvalGroupSuccessResponse,
  DeleteAiOrderingEvalRuleSuccessResponse,
  EvalConversationDetail,
  EvalGoalBatch,
  EvalGroup,
  EvalModels,
  EvalRule,
  EvalRunDetail,
  EvalRunGrading,
  EvalRunSummary,
  GenerateAiOrderingEvalGoalsRequest,
  GenerateAiOrderingEvalGoalsSuccessResponse,
  GetAiOrderingEvalConversationSuccessResponse,
  GetAiOrderingEvalRunSuccessResponse,
  ListAiOrderingEvalGroupsSuccessResponse,
  ListAiOrderingEvalModelsSuccessResponse,
  ListAiOrderingEvalRulesSuccessResponse,
  ListAiOrderingEvalRunsSuccessResponse,
  SaveAiOrderingEvalGradeRequest,
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalGroupSuccessResponse,
  StartAiOrderingEvalGradingSuccessResponse,
  SaveAiOrderingEvalRuleRequest,
  SaveAiOrderingEvalRuleSuccessResponse,
  StartAiOrderingEvalRunRequest,
  StartAiOrderingEvalRunSuccessResponse,
} from '@/models/aiOrderingEval';

export const adminAiOrderingEvalService = {
  async listRuns(input: {
    page: number;
    pageSize: number;
  }): Promise<{ runs: EvalRunSummary[]; total: number }> {
    const params = new URLSearchParams({
      page: String(input.page),
      pageSize: String(input.pageSize),
    });
    const response = await apiJson<ListAiOrderingEvalRunsSuccessResponse>(
      `${adminAiOrderingEvalPaths.runs}?${params.toString()}`,
    );
    const { runs, total } = response.data;

    return {
      runs: runs.map(aiOrderingEvalModel.deserializeRunSummary),
      total,
    };
  },

  async listModels(): Promise<EvalModels> {
    const response = await apiJson<ListAiOrderingEvalModelsSuccessResponse>(
      adminAiOrderingEvalPaths.models,
    );

    return aiOrderingEvalModel.deserializeModels(response.data);
  },

  async generateGoals(
    request: GenerateAiOrderingEvalGoalsRequest,
  ): Promise<EvalGoalBatch> {
    const response = await apiJson<GenerateAiOrderingEvalGoalsSuccessResponse>(
      adminAiOrderingEvalPaths.goals,
      { body: JSON.stringify(request), method: 'POST' },
    );

    return aiOrderingEvalModel.deserializeGoalBatch(
      request.storeId,
      response.data,
    );
  },

  async startRun(
    request: StartAiOrderingEvalRunRequest,
  ): Promise<EvalRunSummary> {
    const response = await apiJson<StartAiOrderingEvalRunSuccessResponse>(
      adminAiOrderingEvalPaths.runs,
      { body: JSON.stringify(request), method: 'POST' },
    );

    return aiOrderingEvalModel.deserializeRunSummary(response.data.run);
  },

  async getRun(runId: string): Promise<EvalRunDetail> {
    const response = await apiJson<GetAiOrderingEvalRunSuccessResponse>(
      adminAiOrderingEvalPaths.run(runId),
    );

    return aiOrderingEvalModel.deserializeRunDetail(response.data.run);
  },

  async cancelRun(runId: string): Promise<EvalRunSummary> {
    const response = await apiJson<CancelAiOrderingEvalRunSuccessResponse>(
      adminAiOrderingEvalPaths.cancel(runId),
      { method: 'POST' },
    );

    return aiOrderingEvalModel.deserializeRunSummary(response.data.run);
  },

  async rerunRun(runId: string): Promise<EvalRunSummary> {
    const response = await apiJson<StartAiOrderingEvalRunSuccessResponse>(
      adminAiOrderingEvalPaths.rerun(runId),
      { method: 'POST' },
    );

    return aiOrderingEvalModel.deserializeRunSummary(response.data.run);
  },

  async getConversation(
    runId: string,
    conversationId: string,
  ): Promise<EvalConversationDetail> {
    const response =
      await apiJson<GetAiOrderingEvalConversationSuccessResponse>(
        adminAiOrderingEvalPaths.conversation(runId, conversationId),
      );

    return aiOrderingEvalModel.deserializeConversationDetail(
      response.data.conversation,
    );
  },

  /** Progress is read with the run. */
  async startGrading(runId: string): Promise<EvalRunGrading> {
    const response = await apiJson<StartAiOrderingEvalGradingSuccessResponse>(
      adminAiOrderingEvalPaths.grading(runId),
      { method: 'POST' },
    );

    return response.data.grading;
  },

  async saveGrade(
    runId: string,
    conversationId: string,
    request: SaveAiOrderingEvalGradeRequest,
  ): Promise<EvalConversationDetail> {
    const response =
      await apiJson<GetAiOrderingEvalConversationSuccessResponse>(
        adminAiOrderingEvalPaths.conversationGrading(runId, conversationId),
        { body: JSON.stringify(request), method: 'PUT' },
      );

    return aiOrderingEvalModel.deserializeConversationDetail(
      response.data.conversation,
    );
  },

  /** Back to the model's result. */
  async clearGrade(
    runId: string,
    conversationId: string,
  ): Promise<EvalConversationDetail> {
    const response =
      await apiJson<GetAiOrderingEvalConversationSuccessResponse>(
        adminAiOrderingEvalPaths.conversationGrading(runId, conversationId),
        { method: 'DELETE' },
      );

    return aiOrderingEvalModel.deserializeConversationDetail(
      response.data.conversation,
    );
  },

  async listRules(): Promise<EvalRule[]> {
    const response = await apiJson<ListAiOrderingEvalRulesSuccessResponse>(
      adminAiOrderingEvalPaths.rules,
    );

    return response.data.rules.map(aiOrderingEvalModel.deserializeRule);
  },

  /** With `storeId`, what that store can use; without, every group. */
  async listGroups(storeId?: string): Promise<EvalGroup[]> {
    const query = storeId
      ? `?${new URLSearchParams({ storeId }).toString()}`
      : '';
    const response = await apiJson<ListAiOrderingEvalGroupsSuccessResponse>(
      `${adminAiOrderingEvalPaths.groups}${query}`,
    );

    return response.data.groups.map(aiOrderingEvalModel.deserializeGroup);
  },

  /** Without `ruleId` a rule is created, with it replaced. */
  async saveRule(
    request: SaveAiOrderingEvalRuleRequest,
    ruleId?: string,
  ): Promise<EvalRule> {
    const response = await apiJson<SaveAiOrderingEvalRuleSuccessResponse>(
      ruleId
        ? adminAiOrderingEvalPaths.rule(ruleId)
        : adminAiOrderingEvalPaths.rules,
      { body: JSON.stringify(request), method: ruleId ? 'PUT' : 'POST' },
    );

    return aiOrderingEvalModel.deserializeRule(response.data.rule);
  },

  async deleteRule(ruleId: string): Promise<void> {
    await apiJson<DeleteAiOrderingEvalRuleSuccessResponse>(
      adminAiOrderingEvalPaths.rule(ruleId),
      { method: 'DELETE' },
    );
  },

  /** Without `groupId` a group is created, with it replaced. */
  async saveGroup(
    request: SaveAiOrderingEvalGroupRequest,
    groupId?: string,
  ): Promise<EvalGroup> {
    const response = await apiJson<SaveAiOrderingEvalGroupSuccessResponse>(
      groupId
        ? adminAiOrderingEvalPaths.group(groupId)
        : adminAiOrderingEvalPaths.groups,
      { body: JSON.stringify(request), method: groupId ? 'PUT' : 'POST' },
    );

    return aiOrderingEvalModel.deserializeGroup(response.data.group);
  },

  async deleteGroup(groupId: string): Promise<void> {
    await apiJson<DeleteAiOrderingEvalGroupSuccessResponse>(
      adminAiOrderingEvalPaths.group(groupId),
      { method: 'DELETE' },
    );
  },
};
