import type {
  AiOrderingEvalCartGrade,
  AiOrderingEvalConversationDetailDto,
  AiOrderingEvalConversationStatus,
  AiOrderingEvalConversationSummaryDto,
  AiOrderingEvalGoal,
  AiOrderingEvalGoalCoverageDto,
  AiOrderingEvalGraderTranscriptDto,
  AiOrderingEvalGroupDto,
  AiOrderingEvalModelChoice,
  AiOrderingEvalRuleAction,
  AiOrderingEvalRuleDto,
  AiOrderingEvalRunDetailDto,
  AiOrderingEvalRunStatus,
  AiOrderingEvalRunSummaryDto,
  AiOrderingEvalPickMode,
  AiOrderingEvalStopReason,
  AiOrderingEvalTurnDto,
  AiOrderingEvalUncoveredReason,
  AiOrderingResponse,
  ListAiOrderingEvalModelsSuccessResponse,
  PublicMenuDto,
  SupportedLocale,
} from '@repo/shared';

export type EvalRunSummary = AiOrderingEvalRunSummaryDto;
export type EvalRunDetail = AiOrderingEvalRunDetailDto;
export type EvalRunStatus = AiOrderingEvalRunStatus;
export type EvalPickMode = AiOrderingEvalPickMode;
export type EvalConversationSummary = AiOrderingEvalConversationSummaryDto;
export type EvalConversationDetail = AiOrderingEvalConversationDetailDto;
export type EvalConversationStatus = AiOrderingEvalConversationStatus;
export type EvalStopReason = AiOrderingEvalStopReason;
export type EvalCartGrade = AiOrderingEvalCartGrade;
export type EvalRunGrading = AiOrderingEvalRunDetailDto['grading'];
export type EvalConversationGrading =
  AiOrderingEvalConversationSummaryDto['grading'];
export type EvalGradingDetail = AiOrderingEvalConversationDetailDto['grading'];
export type EvalGraderTranscript = AiOrderingEvalGraderTranscriptDto;
export type EvalGuestIssue = NonNullable<
  EvalGradingDetail['guestIssues']
>[number];
export type EvalProblem = NonNullable<EvalGradingDetail['problems']>[number];
export type EvalProblemType =
  AiOrderingEvalRunDetailDto['problemTypes'][number];
export type EvalProblemLevel = NonNullable<EvalProblem['level']>;
export type EvalProblemSide = EvalProblem['who'];
export type EvalGoal = AiOrderingEvalGoal;
export type EvalTurn = AiOrderingEvalTurnDto;
export type EvalUsage = NonNullable<
  AiOrderingEvalConversationSummaryDto['usage']
>;
export type EvalSideUsage = EvalUsage['simulator'];
export type EvalCallUsage = NonNullable<
  NonNullable<
    AiOrderingEvalConversationDetailDto['trace']
  >[number]['calls'][number]['usage']
>;
export type EvalAssistantResponse = AiOrderingResponse;
export type EvalMenu = PublicMenuDto;
export type EvalLocale = SupportedLocale;
export type EvalPromptPrelude =
  AiOrderingEvalRunDetailDto['promptPreludes'][number];
export type EvalModelChoice = AiOrderingEvalModelChoice;
export type EvalModels = ListAiOrderingEvalModelsSuccessResponse['data'];
export type EvalRule = AiOrderingEvalRuleDto;
export type EvalRuleAction = AiOrderingEvalRuleAction;
export type EvalGroup = AiOrderingEvalGroupDto;
export type EvalCoverage = AiOrderingEvalGoalCoverageDto;
export type EvalUncoveredReason = AiOrderingEvalUncoveredReason;

/** A drawn batch, with the store it was drawn for. */
export type EvalGoalBatch = {
  storeId: string;
  goals: EvalGoal[];
  coverage: EvalCoverage;
  menu: EvalMenu;
};

export type {
  CancelAiOrderingEvalRunSuccessResponse,
  DeleteAiOrderingEvalGroupSuccessResponse,
  DeleteAiOrderingEvalRuleSuccessResponse,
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
} from '@repo/shared';
