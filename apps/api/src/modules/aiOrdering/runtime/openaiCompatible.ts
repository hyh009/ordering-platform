/**
 * The OpenAI-compatible half of the runtime: constructing the chat model for
 * any route that speaks the OpenAI Chat Completions wire format.
 *
 * Several routes share this one construction and differ only in where they
 * point and which credential they carry: a local Ollama server, Amazon
 * Bedrock's `/openai/v1` endpoint, and any other server that implements Chat
 * Completions. Each of those is still its own provider id in `providers.ts`,
 * because a route is a (credential, address) pair, not a wire format.
 *
 * Chat Completions only. `ChatOpenAI` can also route to OpenAI's Responses API,
 * which none of these servers implement, so that is switched off explicitly
 * rather than left to the library's per-model default.
 */

import { ChatOpenAI } from '@langchain/openai';
import { readAiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';
import { z } from 'zod';

import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';

type OpenAiCompatibleModelInput = {
  apiKey: string;
  baseUrl?: string | undefined;
  model: string;
  temperature?: number;
  /**
   * Request-body fields one route needs and the others must not send, such as
   * Ollama's `reasoning_effort: 'none'`. Passed through unchanged.
   */
  extraParams?: Record<string, unknown>;
  /** Replaces the HTTP call, for a route whose path is not Chat Completions'. */
  fetch?: typeof fetch;
  disableStreaming?: boolean;
};

function createChat(input: OpenAiCompatibleModelInput) {
  return new ChatOpenAI({
    apiKey: input.apiKey,
    model: input.model,
    useResponsesApi: false,
    ...(input.extraParams !== undefined
      ? { modelKwargs: input.extraParams }
      : {}),
    ...(input.baseUrl !== undefined
      ? {
          configuration: {
            baseURL: input.baseUrl,
            ...(input.fetch !== undefined ? { fetch: input.fetch } : {}),
          },
        }
      : {}),
    ...(input.disableStreaming !== undefined
      ? { disableStreaming: input.disableStreaming }
      : {}),
    ...(input.temperature !== undefined
      ? { temperature: input.temperature }
      : {}),
  });
}

/**
 * A plain-text model, with NO tools bound. See `createGeminiTextModel` for why
 * leaving the tools off matters.
 */
export function createOpenAiCompatibleTextModel(
  input: OpenAiCompatibleModelInput,
): AiOrderingTextModel {
  const chat = createChat(input);

  return {
    async invoke(messages, options) {
      const result = await chat.invoke(messages, options);
      const usage = readAiOrderingTokenUsage(result);

      return { content: result.content, ...(usage ? { usage } : {}) };
    },
  };
}

/**
 * A text model that asks for JSON of `responseSchema` with Chat Completions'
 * `response_format`. Not `strict`: strict mode refuses optional fields, so the
 * caller checks the answer itself.
 */
export function createOpenAiCompatibleStructuredModel({
  responseSchema,
  ...input
}: OpenAiCompatibleModelInput & {
  responseSchema: Record<string, unknown>;
}): AiOrderingTextModel {
  return createOpenAiCompatibleTextModel({
    ...input,
    extraParams: {
      ...input.extraParams,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'answer', schema: responseSchema },
      },
    },
  });
}

/** The chat model the agent run drives. `createAgent` binds the tools. */
export function createOpenAiCompatibleChatModel(
  input: OpenAiCompatibleModelInput,
) {
  return createChat(input);
}

/** Keys that describe the schema document rather than the value it accepts. */
const DOCUMENT_KEYS = new Set(['$schema', '$id', '$comment']);

/**
 * Renders a zod schema as the JSON Schema a Chat Completions `parameters` field
 * takes.
 *
 * Unlike Gemini's OpenAPI subset, this dialect is JSON Schema itself, so the
 * only rewrite is dropping the keys that describe the document. `const`,
 * `oneOf` and `null` branches go through as zod renders them.
 */
export function toOpenAiCompatibleToolSchema(
  schema: z.ZodType,
): Record<string, unknown> {
  const rendered = z.toJSONSchema(schema, { io: 'input' }) as Record<
    string,
    unknown
  >;

  return Object.fromEntries(
    Object.entries(rendered).filter(([key]) => !DOCUMENT_KEYS.has(key)),
  );
}
