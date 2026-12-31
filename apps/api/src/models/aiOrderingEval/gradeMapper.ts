/**
 * Stored gradings as the API reads them. Scores, counted points, agreement and
 * cost are all worked out here, from today's points.
 */

import { AI_ORDERING_EVAL_GRADING_MODEL } from '@src/modules/aiOrdering/evaluation/conversationGrading/model';
import { AI_ORDERING_EVAL_PROBLEM_TYPES } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';
import { renderStandard } from '@src/modules/aiOrdering/evaluation/conversationGrading/prompt';
import {
  assistantScore,
  gradesAgree,
  problemPoints,
} from '@src/modules/aiOrdering/evaluation/conversationGrading/score';
import { isAiOrderingEvalGradeable } from '@src/modules/aiOrdering/evaluation/grading';
import { aiModelCostUsd } from '@src/modules/aiOrdering/evaluation/modelCost';
import { AI_ORDERING_EVAL_GRADER_VERSION } from '@src/modules/aiOrdering/evaluation/versions';

import type {
  AiOrderingEvalConversationGradingDetailDto,
  AiOrderingEvalConversationGradingDto,
  AiOrderingEvalModelGradeDto,
  AiOrderingEvalProblemDto,
  AiOrderingEvalProblemTypeDto,
  AiOrderingEvalRunGradingDto,
  AiOrderingEvalSideUsageDto,
  AiOrderingEvalModelChoice,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalGradeResult,
  AiOrderingEvalModelGrade,
  AiOrderingEvalProblem,
  AiOrderingEvalRunEntity,
} from '@src/models/aiOrderingEval/model';
import type { SimulatorUsageTotals } from '@src/modules/aiOrdering/evaluation/simulator/types';

type GradedConversation = Pick<
  AiOrderingEvalConversationEntity,
  'status' | 'stopReason' | 'grading'
> & { turnCount: number };

export function toAiOrderingEvalProblemTypeDtos(): AiOrderingEvalProblemTypeDto[] {
  return AI_ORDERING_EVAL_PROBLEM_TYPES.map((type) => ({
    id: type.id,
    name: type.name,
    countedPer: type.countedPer,
    hasLevels: 'levels' in type.deduction,
  }));
}

function toProblemDtos(
  problems: AiOrderingEvalProblem[],
): AiOrderingEvalProblemDto[] {
  const points = problemPoints(problems, AI_ORDERING_EVAL_PROBLEM_TYPES);

  return problems.map((problem, index) => ({
    ...problem,
    points: points[index]!,
  }));
}

const score = (result: AiOrderingEvalGradeResult) =>
  assistantScore(result.problems, AI_ORDERING_EVAL_PROBLEM_TYPES);

function sideUsage(
  model: AiOrderingEvalModelChoice,
  totals: SimulatorUsageTotals,
): AiOrderingEvalSideUsageDto {
  return {
    calls: totals.calls,
    callsWithoutUsage: totals.callsWithoutUsage,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    costUsd: aiModelCostUsd(`${model.provider}/${model.model}`, totals),
  };
}

/**
 * Whether today's graders, grader version, model and standard graded it.
 * Points do not matter. A result with no grader version is not comparable.
 */
function isComparable(grade: AiOrderingEvalModelGrade): boolean {
  return (
    grade.splitGraders === true &&
    grade.graderVersion === AI_ORDERING_EVAL_GRADER_VERSION &&
    grade.model.provider === AI_ORDERING_EVAL_GRADING_MODEL.provider &&
    grade.model.model === AI_ORDERING_EVAL_GRADING_MODEL.model &&
    renderStandard(grade.standard) ===
      renderStandard(AI_ORDERING_EVAL_PROBLEM_TYPES)
  );
}

/** The result in use: the admin's, else the model's latest. */
function effectiveResult(
  conversation: GradedConversation,
): AiOrderingEvalGradeResult | undefined {
  return conversation.grading?.admin ?? conversation.grading?.latest;
}

/** The admin's word on the guest, else the model's. */
function guestValidInUse({ grading }: GradedConversation): boolean | undefined {
  return grading?.admin?.guestValid ?? grading?.latest?.guestValid;
}

const guestValidField = (guestValid: boolean | undefined) =>
  guestValid === undefined ? {} : { guestValid };

export function toAiOrderingEvalConversationGradingDto(
  conversation: GradedConversation,
): AiOrderingEvalConversationGradingDto {
  const gradeable = isAiOrderingEvalGradeable(conversation);
  const result = gradeable ? effectiveResult(conversation) : undefined;
  const error = conversation.grading?.failure?.error;

  return {
    status: !gradeable
      ? 'skipped'
      : result
        ? 'graded'
        : error
          ? 'failed'
          : 'not_graded',
    ...(result
      ? {
          score: score(result),
          ...guestValidField(guestValidInUse(conversation)),
        }
      : {}),
    changed: Boolean(conversation.grading?.admin),
    ...(error ? { error } : {}),
  };
}

function toModelGradeDto(
  grade: AiOrderingEvalModelGrade,
): AiOrderingEvalModelGradeDto {
  return {
    ...guestValidField(grade.guestValid),
    ...(grade.guestIssues ? { guestIssues: grade.guestIssues } : {}),
    ...(grade.guestReason ? { guestReason: grade.guestReason } : {}),
    score: score(grade),
    problems: toProblemDtos(grade.problems),
    model: { ...grade.model },
    ...(grade.graderVersion ? { graderVersion: grade.graderVersion } : {}),
    gradedAt: grade.gradedAt.toISOString(),
    ...(grade.usage
      ? {
          usage: sideUsage(grade.model, {
            calls: grade.calls ?? 1,
            callsWithoutUsage: 0,
            ...grade.usage,
          }),
        }
      : {}),
    comparable: isComparable(grade),
  };
}

export function toAiOrderingEvalConversationGradingDetailDto(
  conversation: GradedConversation,
): AiOrderingEvalConversationGradingDetailDto {
  const summary = toAiOrderingEvalConversationGradingDto(conversation);
  const result = effectiveResult(conversation);
  const latest = conversation.grading?.latest;

  return {
    ...summary,
    ...(summary.status === 'graded' && result
      ? {
          problems: toProblemDtos(result.problems),
          ...(result.guestIssues ? { guestIssues: result.guestIssues } : {}),
          ...(result.guestReason ? { guestReason: result.guestReason } : {}),
        }
      : {}),
    ...(latest ? { modelResult: toModelGradeDto(latest) } : {}),
  };
}

/** Of the changed conversations with a `which` result, how many it matches. */
function agreement(
  conversations: GradedConversation[],
  which: 'latest' | 'previous',
) {
  let agreed = 0;
  let compared = 0;

  for (const { grading } of conversations) {
    const model = grading?.[which];

    if (!grading?.admin || !model) continue;

    compared += 1;

    if (gradesAgree(grading.admin, model, AI_ORDERING_EVAL_PROBLEM_TYPES)) {
      agreed += 1;
    }
  }

  return { agreed, compared };
}

export function toAiOrderingEvalRunGradingDto(
  run: Pick<AiOrderingEvalRunEntity, 'grading'>,
  conversations: GradedConversation[],
): AiOrderingEvalRunGradingDto {
  const gradeable = conversations.filter(isAiOrderingEvalGradeable);
  const results = gradeable.flatMap((conversation) => {
    const result = effectiveResult(conversation);
    return result ? [result] : [];
  });
  const changedCount = gradeable.filter((c) => c.grading?.admin).length;
  const now = agreement(gradeable, 'latest');
  const last = agreement(gradeable, 'previous');
  const { grading } = run;
  const graderVersions = [
    ...new Set(
      gradeable.flatMap(({ grading }) =>
        grading?.latest ? [grading.latest.graderVersion ?? null] : [],
      ),
    ),
  ];

  return {
    status: grading?.status ?? 'not_graded',
    total: grading?.total ?? 0,
    done: grading?.done ?? 0,
    failed: grading?.failed ?? 0,
    averageScore:
      results.length > 0
        ? Math.round(
            (results.reduce((sum, result) => sum + score(result), 0) /
              results.length) *
              10,
          ) / 10
        : null,
    changedCount,
    ...(now.compared > 0
      ? { agreement: { now, ...(last.compared > 0 ? { last } : {}) } }
      : {}),
    notComparable: gradeable.some(
      (c) => c.grading?.latest && !isComparable(c.grading.latest),
    ),
    graderVersions,
    ...(grading
      ? {
          model: { ...grading.model },
          usage: sideUsage(grading.model, grading.usage),
        }
      : {}),
  };
}
