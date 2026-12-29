/**
 * The model that grades eval conversations. Changing it is an edit of the one
 * constant; give the new model a price in `modelPrices.ts`.
 */

import { resolveAiOrderingProvider } from '@src/modules/aiOrdering/runtime/providers';

import type { AiOrderingEvalModelChoice } from '@repo/shared';
import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';
import type { AiOrderingProviderEnv } from '@src/modules/aiOrdering/runtime/providers';

export const AI_ORDERING_EVAL_GRADING_MODEL: AiOrderingEvalModelChoice = {
  provider: 'bedrock-mantle',
  model: 'openai.gpt-oss-120b',
};

/**
 * The grading model, asked for JSON of `responseSchema` where its route can
 * ask for that; `null` when the route is not configured.
 */
export function createGradingModel(
  source: AiOrderingProviderEnv,
  responseSchema: Record<string, unknown>,
): AiOrderingTextModel | null {
  const { provider, model } = AI_ORDERING_EVAL_GRADING_MODEL;
  const adapter = resolveAiOrderingProvider(provider)?.adapter;
  const connection = adapter?.readConnection(source);

  if (!adapter || !connection) return null;

  return adapter.createStructuredModel
    ? adapter.createStructuredModel({ ...connection, model, responseSchema })
    : adapter.createTextModel({ ...connection, model });
}
