/**
 * The Bedrock InvokeModel half of the runtime, for OpenAI models.
 *
 * InvokeModel takes an OpenAI model's native body, which is the Chat Completions
 * request, and answers with a chat completion object. So this is the
 * OpenAI-compatible construction with one difference: the request goes to
 * `/model/{modelId}/invoke`. No streaming: that is a separate operation with a
 * binary event stream.
 *
 * Tool calling depends on the model. OpenAI serves function tools for its newer
 * reasoning models through the Responses API only, which InvokeModel does not
 * carry, so expect the provider to refuse the agent's tools for `gpt-6.2-sol`.
 * The refusal reaches the caller as it is.
 */

import {
  createOpenAiCompatibleChatModel,
  createOpenAiCompatibleTextModel,
} from '@src/modules/aiOrdering/runtime/openaiCompatible';

import type { AiOrderingTextModel } from '@src/modules/aiOrdering/runtime/model';

type BedrockInvokeModelInput = {
  apiKey: string;
  /** The `bedrock-runtime` origin of a region, with no path. */
  baseUrl?: string | undefined;
  model: string;
  temperature?: number;
};

/** GPT-6 models always reason, and refuse a `temperature` of their caller's. */
const FIXED_TEMPERATURE_MODEL = /(^|\.)openai\.gpt-6/;

/** The OpenAI client's request, sent to the model's InvokeModel path instead. */
function invokeModelFetch(model: string): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    url.pathname = `/model/${encodeURIComponent(model)}/invoke`;

    return fetch(url, init);
  };
}

function toOpenAiCompatibleInput(input: BedrockInvokeModelInput) {
  const { temperature, ...rest } = input;

  return {
    ...rest,
    ...(temperature !== undefined && !FIXED_TEMPERATURE_MODEL.test(input.model)
      ? { temperature }
      : {}),
    fetch: invokeModelFetch(input.model),
    disableStreaming: true,
  };
}

/** A plain-text model, with NO tools bound. */
export function createBedrockInvokeTextModel(
  input: BedrockInvokeModelInput,
): AiOrderingTextModel {
  return createOpenAiCompatibleTextModel(toOpenAiCompatibleInput(input));
}

/** The chat model the agent run drives. `createAgent` binds the tools. */
export function createBedrockInvokeChatModel(input: BedrockInvokeModelInput) {
  return createOpenAiCompatibleChatModel(toOpenAiCompatibleInput(input));
}
