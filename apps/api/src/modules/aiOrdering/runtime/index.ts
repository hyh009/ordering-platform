import { env } from '@src/config/env';
import { createAiOrderingSummaryCaller } from '@src/modules/aiOrdering/runtime/model';
import {
  readAiOrderingProviderConnection,
  resolveAiOrderingProvider,
} from '@src/modules/aiOrdering/runtime/providers';
import { resolveAiOrderingVersion } from '@src/modules/aiOrdering/versions';
import { logger } from '@src/utils/logger';

import type { AiOrderingProviderId } from '@src/modules/aiOrdering/runtime/providers';
import type { AiOrderingSummaryCaller } from '@src/modules/aiOrdering/summary';
import type { AiOrderingVersionConfig } from '@src/modules/aiOrdering/types';

export type AiOrderingRuntime = {
  config: AiOrderingVersionConfig;
  /** Recorded on every turn beside `modelName`: the two are one choice. */
  provider: AiOrderingProviderId;
  modelName: string;
  /** The chat model the agent run drives, and its tool-schema dialect. */
  createChatModel(): unknown;
  toToolSchema(schema: unknown): Record<string, unknown>;
  /**
   * Plain-text call used to rebuild the rolling summary.
   *
   * `deadlineAt` is the turn's overall deadline, so a summary rebuild cannot run
   * past it on its own per-call budget.
   */
  createSummaryCaller(deadlineAt?: number): AiOrderingSummaryCaller;
};

export type AiOrderingRuntimeSettings = {
  // `| undefined` is explicit because the project runs with
  // `exactOptionalPropertyTypes`, and the default argument reads env values that
  // are genuinely absent rather than merely unspecified.
  versionId?: string | undefined;
  provider?: string | undefined;
  apiKey?: string | undefined;
  /** Where the route sends its calls; absent for routes whose SDK knows. */
  baseUrl?: string | undefined;
  /** Set by routes whose SDK builds its own address from a region. */
  region?: string | undefined;
  modelName: string;
};

function readSettingsFromEnv(): AiOrderingRuntimeSettings {
  const connection = readAiOrderingProviderConnection(
    env.AI_ORDERING_PROVIDER,
    env,
  );

  return {
    versionId: env.AI_ORDERING_VERSION_ID,
    provider: env.AI_ORDERING_PROVIDER,
    // Each route reads its own credential, so a second provider never has to
    // be taught here.
    apiKey: connection?.apiKey,
    baseUrl: connection?.baseUrl,
    region: connection?.region,
    modelName: env.AI_ORDERING_MODEL,
  };
}

/**
 * Resolves the active runtime, or `null` when the assistant is off.
 *
 * Both halves are required, and neither implies the other:
 *
 * - No version id, or one that names no released version, means off. A
 *   misconfigured id never throws and never silently serves a different
 *   version's prompt.
 * - A provider id that names no provider also means off, for the same reason.
 * - A version id without an API key also means off, and is logged loudly. A
 *   deployment that believes the assistant is on while it is off is exactly the
 *   sort of thing discovered weeks later.
 *
 * The key alone can never switch the assistant on. Sending guest traffic to a
 * metered provider has to be a deliberate deployment decision, not a side effect
 * of a credential existing in the environment.
 */
export function resolveAiOrderingRuntime(
  settings: AiOrderingRuntimeSettings = readSettingsFromEnv(),
): AiOrderingRuntime | null {
  const config = resolveAiOrderingVersion(settings.versionId);

  if (!config) {
    return null;
  }

  const provider = resolveAiOrderingProvider(settings.provider);

  if (!provider) {
    logger.warn(
      { versionId: config.versionId, provider: settings.provider },
      'AI ordering is configured with an unknown provider; the assistant stays disabled',
    );

    return null;
  }

  const apiKey = settings.apiKey;

  if (!apiKey) {
    logger.warn(
      { versionId: config.versionId, provider: provider.id },
      'AI ordering version is configured but its provider route is not (no API key, or a missing setting such as the region); the assistant stays disabled',
    );

    return null;
  }

  const baseUrl = settings.baseUrl;
  const region = settings.region;

  return {
    config,
    provider: provider.id,
    modelName: settings.modelName,
    createChatModel: () =>
      provider.adapter.createChatModel({
        apiKey,
        baseUrl,
        region,
        model: settings.modelName,
        temperature: config.temperature,
      }),
    toToolSchema: (schema) => provider.adapter.toToolSchema(schema),
    createSummaryCaller: (deadlineAt?: number) =>
      createAiOrderingSummaryCaller({
        model: provider.adapter.createTextModel({
          apiKey,
          baseUrl,
          region,
          model: settings.modelName,
          // The summary feeds later turns, so a sampled one makes the whole
          // conversation irreproducible, not just the turn that wrote it.
          temperature: config.temperature,
        }),
        config,
        ...(deadlineAt !== undefined ? { deadlineAt } : {}),
      }),
  };
}

export function isAiOrderingEnabled(): boolean {
  return resolveAiOrderingRuntime() !== null;
}
