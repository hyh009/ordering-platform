/**
 * The Bedrock Converse half of the runtime: constructing the chat model for
 * Amazon Bedrock's native Converse API.
 *
 * Converse is the one API every Bedrock model with tool use shares (Claude,
 * Nova, Llama, Mistral, ...), unlike the OpenAI-compatible endpoint, which only
 * serves OpenAI models. It is a separate route from `bedrock-chat-completions`
 * because the construction differs, even though the credential is the same.
 */

import { ChatBedrockConverse } from '@langchain/aws';
import { toOpenAiCompatibleToolSchema } from '@src/modules/aiOrdering/runtime/openaiCompatible';
import { readAiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';

import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';
import type { z } from 'zod';

type BedrockConverseModelInput = {
  /** A Bedrock API key (bearer token), not an IAM access key pair. */
  apiKey: string;
  region: string;
  model: string;
  temperature?: number;
};

function createChat(input: BedrockConverseModelInput) {
  return new ChatBedrockConverse({
    model: input.model,
    region: input.region,
    // Passed explicitly so the key never has to be exported as
    // `AWS_BEARER_TOKEN_BEDROCK`, which the AWS SDK would then apply process-wide.
    bedrockBearerToken: input.apiKey,
    ...(input.temperature !== undefined
      ? { temperature: input.temperature }
      : {}),
  });
}

/**
 * A plain-text model, with NO tools bound. See `createGeminiTextModel` for why
 * leaving the tools off matters.
 */
export function createBedrockConverseTextModel(
  input: BedrockConverseModelInput,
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

/** The chat model the agent run drives. `createAgent` binds the tools. */
export function createBedrockConverseChatModel(
  input: BedrockConverseModelInput,
) {
  return createChat(input);
}

/**
 * Converse takes a tool's `inputSchema` as plain JSON Schema, the same dialect
 * the Chat Completions adapter already renders, so it is reused rather than
 * duplicated.
 */
export function toBedrockConverseToolSchema(
  schema: z.ZodType,
): Record<string, unknown> {
  return toOpenAiCompatibleToolSchema(schema);
}
