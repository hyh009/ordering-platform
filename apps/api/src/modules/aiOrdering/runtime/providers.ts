import {
  createBedrockConverseChatModel,
  createBedrockConverseTextModel,
  toBedrockConverseToolSchema,
} from '@src/modules/aiOrdering/runtime/bedrockConverse';
import {
  createBedrockInvokeChatModel,
  createBedrockInvokeTextModel,
} from '@src/modules/aiOrdering/runtime/bedrockInvoke';
import {
  createGeminiChatModel,
  createGeminiStructuredModel,
  createGeminiTextModel,
} from '@src/modules/aiOrdering/runtime/gemini';
import { toGeminiToolSchema } from '@src/modules/aiOrdering/runtime/geminiSchema';
import {
  createOpenAiCompatibleChatModel,
  createOpenAiCompatibleStructuredModel,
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
  'bedrock-converse',
  'bedrock-invoke',
  'bedrock-mantle',
] as const;

export type AiOrderingProviderId = (typeof aiOrderingProviderIds)[number];

/** Where a route sends its calls, and with which credential. */
export type AiOrderingProviderConnection = {
  apiKey: string;
  /** Omitted when the provider's SDK already knows its own address. */
  baseUrl?: string;
  /** Set by routes whose SDK builds its own address from a region. */
  region?: string;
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
  BEDROCK_RUNTIME_API_KEY?: string | undefined;
  BEDROCK_MANTLE_API_KEY?: string | undefined;
  BEDROCK_REGION?: string | undefined;
};

type ModelInput = {
  apiKey: string;
  baseUrl?: string | undefined;
  region?: string | undefined;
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
  /** A plain-text model, with NO tools bound. */
  createTextModel(input: ModelInput): AiOrderingTextModel;
  /**
   * A model that answers with JSON of the given schema, on routes that can
   * ask their provider for that. With no tools bound.
   */
  createStructuredModel?(
    input: ModelInput & { responseSchema: Record<string, unknown> },
  ): AiOrderingTextModel;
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

/**
 * A Converse client cannot be built without a region, and `readConnection`
 * guarantees one. A caller that skipped it gets a clear failure here instead
 * of the AWS SDK's own region lookup.
 */
function withRegion(input: ModelInput) {
  if (!input.region) {
    throw new Error('The bedrock-converse route needs a region.');
  }

  return { ...input, region: input.region };
}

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
    createStructuredModel: createGeminiStructuredModel,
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
      source.BEDROCK_RUNTIME_API_KEY && source.BEDROCK_REGION
        ? {
            apiKey: source.BEDROCK_RUNTIME_API_KEY,
            baseUrl: `https://bedrock-runtime.${source.BEDROCK_REGION}.amazonaws.com/openai/v1`,
          }
        : null,
    ...openAiCompatibleConstruction,
  },
  /**
   * Amazon Bedrock's native Converse API, with the same runtime API key as
   * `bedrock-chat-completions`.
   *
   * Reaches any Bedrock model with tool use, not just the OpenAI ones. The AWS
   * SDK builds the endpoint from the region, so there is no `baseUrl`. Some
   * models reject `temperature`; that is not special-cased here.
   *
   * The key is sent as a bearer token, which an organization can forbid on
   * `bedrock-runtime` alone (`bedrock:CallWithBearerToken`) while allowing it
   * on `bedrock-mantle`. Where that is the case this route needs IAM (SigV4)
   * credentials, which it does not read yet.
   */
  'bedrock-converse': {
    readConnection: (source) =>
      source.BEDROCK_RUNTIME_API_KEY && source.BEDROCK_REGION
        ? {
            apiKey: source.BEDROCK_RUNTIME_API_KEY,
            region: source.BEDROCK_REGION,
          }
        : null,
    createChatModel: (input) =>
      createBedrockConverseChatModel(withRegion(input)),
    toToolSchema: (schema) => toBedrockConverseToolSchema(schema as never),
    createTextModel: (input) =>
      createBedrockConverseTextModel(withRegion(input)),
  },
  /**
   * Amazon Bedrock's InvokeModel API on `bedrock-runtime`, for OpenAI models,
   * with the same runtime API key. See `bedrockInvoke.ts` for what it cannot
   * carry.
   */
  'bedrock-invoke': {
    readConnection: (source) =>
      source.BEDROCK_RUNTIME_API_KEY && source.BEDROCK_REGION
        ? {
            apiKey: source.BEDROCK_RUNTIME_API_KEY,
            baseUrl: `https://bedrock-runtime.${source.BEDROCK_REGION}.amazonaws.com`,
          }
        : null,
    createChatModel: createBedrockInvokeChatModel,
    toToolSchema: openAiCompatibleConstruction.toToolSchema,
    createTextModel: createBedrockInvokeTextModel,
  },
  /**
   * Amazon Bedrock's newer `bedrock-mantle` endpoint, through its
   * OpenAI-compatible Chat Completions API, with its own Bedrock API key.
   *
   * A separate endpoint from `bedrock-runtime` with its own bearer-token
   * permission (`bedrock-mantle:CallWithBearerToken`), so a key the runtime
   * endpoint refuses can still be accepted here. It serves the open-weight
   * models in OpenAI's wire format; Claude on Mantle speaks Anthropic's
   * Messages API instead and is not reachable through this route.
   */
  'bedrock-mantle': {
    readConnection: (source) =>
      source.BEDROCK_MANTLE_API_KEY && source.BEDROCK_REGION
        ? {
            apiKey: source.BEDROCK_MANTLE_API_KEY,
            baseUrl: `https://bedrock-mantle.${source.BEDROCK_REGION}.api.aws/v1`,
          }
        : null,
    ...openAiCompatibleConstruction,
    createStructuredModel: createOpenAiCompatibleStructuredModel,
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
