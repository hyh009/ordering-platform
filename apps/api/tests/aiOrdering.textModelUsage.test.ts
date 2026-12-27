import { ChatBedrockConverse } from '@langchain/aws';
import { AIMessage, HumanMessage } from '@langchain/core/messages';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import { ChatOpenAI } from '@langchain/openai';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBedrockConverseTextModel } from '../src/modules/aiOrdering/runtime/bedrockConverse.js';
import { createGeminiTextModel } from '../src/modules/aiOrdering/runtime/gemini.js';
import { createOpenAiCompatibleTextModel } from '../src/modules/aiOrdering/runtime/openaiCompatible.js';

// `invoke` is replaced on each chat class: nothing here reaches a provider.
const providers = [
  {
    name: 'gemini',
    chat: ChatGoogleGenerativeAI,
    create: () => createGeminiTextModel({ apiKey: 'k', model: 'm' }),
  },
  {
    name: 'openai compatible',
    chat: ChatOpenAI,
    create: () => createOpenAiCompatibleTextModel({ apiKey: 'k', model: 'm' }),
  },
  {
    name: 'bedrock converse',
    chat: ChatBedrockConverse,
    create: () =>
      createBedrockConverseTextModel({
        apiKey: 'k',
        region: 'us-east-1',
        model: 'm',
      }),
  },
];

describe.each(providers)('$name text model usage', ({ chat, create }) => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const answer = async (message: AIMessage) => {
    vi.spyOn(
      chat.prototype as unknown as { invoke: () => Promise<AIMessage> },
      'invoke',
    ).mockResolvedValue(message);

    return create().invoke([new HumanMessage('hi')]);
  };

  it('passes on what the call reported', async () => {
    const result = await answer(
      Object.assign(new AIMessage('ok'), {
        usage_metadata: {
          input_tokens: 10,
          output_tokens: 2,
          total_tokens: 12,
        },
      }),
    );

    expect(result).toEqual({
      content: 'ok',
      usage: { inputTokens: 10, outputTokens: 2 },
    });
  });

  it('leaves usage out when the call reported none', async () => {
    await expect(answer(new AIMessage('ok'))).resolves.toStrictEqual({
      content: 'ok',
    });
  });
});
