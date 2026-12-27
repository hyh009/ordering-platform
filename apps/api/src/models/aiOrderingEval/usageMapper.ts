/** Stored token totals as DTOs, priced on the run's models. */

import { aiModelCostUsd } from '@src/modules/aiOrdering/evaluation/modelCost';
import { emptySimulatorUsageTotals } from '@src/modules/aiOrdering/evaluation/simulator/usage';

import type {
  AiOrderingEvalModelChoice,
  AiOrderingEvalRunUsageDto,
  AiOrderingEvalSideUsageDto,
  AiOrderingEvalUsageDto,
} from '@repo/shared';
import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalRunEntity,
} from '@src/models/aiOrderingEval/model';
import type {
  SimulatorUsage,
  SimulatorUsageTotals,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

function toSideDto(
  totals: SimulatorUsageTotals,
  choice: AiOrderingEvalModelChoice,
): AiOrderingEvalSideUsageDto {
  return {
    calls: totals.calls,
    callsWithoutUsage: totals.callsWithoutUsage,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    costUsd: aiModelCostUsd(`${choice.provider}/${choice.model}`, totals),
  };
}

export function toAiOrderingEvalUsageDto(
  usage: SimulatorUsage,
  models: AiOrderingEvalRunEntity['models'],
): AiOrderingEvalUsageDto {
  return {
    ...(usage.assistant
      ? { assistant: toSideDto(usage.assistant, models.assistant) }
      : {}),
    simulator: toSideDto(usage.simulator, models.simulator),
  };
}

function sumTotals(sides: SimulatorUsageTotals[]): SimulatorUsageTotals {
  return sides.reduce(
    (sum, side) => ({
      calls: sum.calls + side.calls,
      callsWithoutUsage: sum.callsWithoutUsage + side.callsWithoutUsage,
      inputTokens: sum.inputTokens + side.inputTokens,
      outputTokens: sum.outputTokens + side.outputTokens,
    }),
    emptySimulatorUsageTotals(),
  );
}

/** A run's sums; `undefined` when no conversation has usage. */
export function toAiOrderingEvalRunUsageDto(
  conversations: Pick<AiOrderingEvalConversationEntity, 'status' | 'usage'>[],
  models: AiOrderingEvalRunEntity['models'],
): AiOrderingEvalRunUsageDto | undefined {
  const recorded = conversations.flatMap(({ usage }) => (usage ? [usage] : []));

  if (recorded.length === 0) {
    return undefined;
  }

  const assistant = recorded.flatMap((usage) =>
    usage.assistant ? [usage.assistant] : [],
  );

  return {
    ...toAiOrderingEvalUsageDto(
      {
        simulator: sumTotals(recorded.map((usage) => usage.simulator)),
        ...(assistant.length > 0 ? { assistant: sumTotals(assistant) } : {}),
      },
      models,
    ),
    conversationsWithoutUsage: conversations.filter(
      ({ status, usage }) => status !== 'pending' && !usage,
    ).length,
  };
}
