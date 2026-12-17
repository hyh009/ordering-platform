import {
  createGeminiChatModel,
  createGeminiTextModel,
} from '@src/modules/aiOrdering/runtime/gemini';
import { toGeminiToolSchema } from '@src/modules/aiOrdering/runtime/geminiSchema';
import {
  createOpenAiCompatibleChatModel,
  createOpenAiCompatibleTextModel,
  toOpenAiCompatibleToolSchema,
} from '@src/modules/aiOrdering/runtime/openaiCompatible';

import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';

/**
 * The providers the assistant can run against.
 *
 * A provider and a model are ONE choice, not two: `gemini-3.5-flash-lite` exists
 * only behind Google. So the pair is selected together and recorded together on
 * every stored turn.
 *
 * That pair is deliberately NOT part of a prompt version. Replaying an old prompt
 * against a newer model is the point of versioning the prompt, and welding the
 * model into the version would make it impossible: you would have to forge a new
 * version, and then the comparison would carry two differences instead of one.
 * A run is one cell of (prompt version x provider+model).
 *
 * An id names one ROUTE to a model, not a vendor. Reaching Gemini through Vertex
 * instead of AI Studio would be a second id here, because the credential and the
 * construction differ even though the model does not. The converse also holds:
 * `ollama` and `bedrock-chat-completions` share one construction and are still two ids,
 * because they differ in credential and address.
 */
export const aiOrderingProviderIds = [
  'gemini',
  'ollama',
  'bedrock-chat-completions',
] as const;

export type AiOrderingProviderId = (typeof aiOrderingProviderIds)[number];

/** Where a route sends its calls, and with which credential. */
export type AiOrderingProviderConnection = {
  apiKey: string;
  /** Omitted when the provider's SDK already knows its own address. */
  baseUrl?: string;
};

/**
 * The environment values a route may read its connection from.
 *
 * Kept as a plain record rather than the parsed `env` so the routes can be
 * tested without booting the environment schema.
 */
export type AiOrderingProviderEnv = {
  GEMINI_API_KEY?: string | undefined;
  OLLAMA_BASE_URL?: string | undefined;
  BEDROCK_API_KEY?: string | undefined;
  BEDROCK_REGION?: string | undefined;
};

type ModelInput = {
  apiKey: string;
  baseUrl?: string | undefined;
  model: string;
  temperature?: number;
};

export type AiOrderingProviderAdapter = {
  /**
   * The route's connection, or `null` when the environment does not configure
   * it. `null` leaves the assistant off, exactly as a missing key always has.
   */
  readConnection(
    source: AiOrderingProviderEnv,
  ): AiOrderingProviderConnection | null;
  /**
   * The chat model the agent run drives. The agent binds the tools.
   *
   * `temperature` is the version's, on every path. It stays optional here
   * because the adapter is the wire layer and an omitted value means "the
   * provider's default"; nothing in this repository omits it.
   */
  createChatModel(input: ModelInput): unknown;
  /**
   * Rewrites a tool argument schema into this provider's dialect.
   *
   * Lives on the adapter because it is a wire-format concern: the schemas stay
   * written in zod and each provider says what its own parser needs.
   */
  toToolSchema(schema: unknown): Record<string, unknown>;
  /** A plain-text model, with NO tools bound. Used to rebuild the summary. */
  createTextModel(input: ModelInput): AiOrderingTextModel;
};

/** Ollama's OpenAI-compatible endpoint on its default port. */
const OLLAMA_DEFAULT_BASE_URL = 'http://localhost:11434/v1';

/**
 * Ollama ignores the key, but the OpenAI client refuses to send a request
 * without one, so the route supplies a fixed stand-in.
 */
const OLLAMA_PLACEHOLDER_API_KEY = 'ollama';

/**
 * Switches off the thinking pass of hybrid-reasoning models such as Qwen3.
 *
 * Ollama runs it by default, and on a local machine it costs more than the
 * answer: a one-line order measured 70s with it and 11.5s without, against a
 * 20s per-call budget. It is a request field rather than a prompt switch
 * (`/no_think`) so the prompt — and its fingerprint — stays identical across
 * providers.
 */
const OLLAMA_REQUEST_PARAMS = { reasoning_effort: 'none' };

const openAiCompatibleConstruction = {
  createChatModel: createOpenAiCompatibleChatModel,
  toToolSchema: (schema: unknown) =>
    toOpenAiCompatibleToolSchema(schema as never),
  createTextModel: createOpenAiCompatibleTextModel,
} satisfies Omit<AiOrderingProviderAdapter, 'readConnection'>;

const adapters: Record<AiOrderingProviderId, AiOrderingProviderAdapter> = {
  gemini: {
    readConnection: (source) =>
      source.GEMINI_API_KEY ? { apiKey: source.GEMINI_API_KEY } : null,
    createChatModel: createGeminiChatModel,
    toToolSchema: (schema) =>
      toGeminiToolSchema(schema as never) as Record<string, unknown>,
    createTextModel: createGeminiTextModel,
  },
  /**
   * A local Ollama server.
   *
   * The only route that is configured without a credential. The rule that a key
   * alone never switches the assistant on still holds — the version id does
   * that — and the reason for the rule, not routing guests to a metered
   * provider by accident, does not apply to a server on this machine.
   */
  ollama: {
    readConnection: (source) => ({
      apiKey: OLLAMA_PLACEHOLDER_API_KEY,
      baseUrl: source.OLLAMA_BASE_URL ?? OLLAMA_DEFAULT_BASE_URL,
    }),
    ...openAiCompatibleConstruction,
    createChatModel: (input) =>
      createOpenAiCompatibleChatModel({
        ...input,
        extraParams: OLLAMA_REQUEST_PARAMS,
      }),
    createTextModel: (input) =>
      createOpenAiCompatibleTextModel({
        ...input,
        extraParams: OLLAMA_REQUEST_PARAMS,
      }),
  },
  /**
   * Amazon Bedrock's OpenAI-compatible Chat Completions endpoint, with a
   * Bedrock API key.
   *
   * Only models whose Bedrock model card lists Chat Completions are reachable
   * this way. Models that only speak Converse, and IAM-role (SigV4) auth, need
   * a separate route.
   */
  'bedrock-chat-completions': {
    readConnection: (source) =>
      source.BEDROCK_API_KEY && source.BEDROCK_REGION
        ? {
            apiKey: source.BEDROCK_API_KEY,
            baseUrl: `https://bedrock-runtime.${source.BEDROCK_REGION}.amazonaws.com/openai/v1`,
          }
        : null,
    ...openAiCompatibleConstruction,
  },
};

/**
 * Resolves a provider id, or `null` when it names none.
 *
 * `null` rather than a throw, matching how an unknown version id is handled: a
 * misconfigured provider leaves the assistant off and the rest of the API serving
 * ordering, instead of stopping the process from booting.
 */
export function resolveAiOrderingProvider(
  id: string | undefined,
): { id: AiOrderingProviderId; adapter: AiOrderingProviderAdapter } | null {
  const match = aiOrderingProviderIds.find((candidate) => candidate === id);

  return match ? { id: match, adapter: adapters[match] } : null;
}

/**
 * The connection the named route reads from `source`, or `null` when the id
 * names no route or the route is not configured.
 */
export function readAiOrderingProviderConnection(
  id: string | undefined,
  source: AiOrderingProviderEnv,
): AiOrderingProviderConnection | null {
  return resolveAiOrderingProvider(id)?.adapter.readConnection(source) ?? null;
}
