import { AIMessage } from '@langchain/core/messages';
import { describe, expect, it } from 'vitest';

import { readAiOrderingTokenUsage } from '../src/modules/aiOrdering/runtime/tokenUsage.js';

const withUsage = (usage: Record<string, unknown>) => ({
  usage_metadata: usage,
});

describe('readAiOrderingTokenUsage', () => {
  it('reads the input and output tokens of a message', () => {
    const message = Object.assign(new AIMessage('hi'), {
      usage_metadata: {
        input_tokens: 100,
        output_tokens: 20,
        total_tokens: 120,
        input_token_details: { cache_read: 80 },
      },
    });

    expect(readAiOrderingTokenUsage(message)).toEqual({
      inputTokens: 100,
      outputTokens: 20,
    });
  });

  it('counts Gemini thinking tokens, which only the total holds, as output', () => {
    expect(
      readAiOrderingTokenUsage(
        withUsage({
          input_tokens: 100,
          output_tokens: 20,
          total_tokens: 170,
        }),
      ),
    ).toEqual({ inputTokens: 100, outputTokens: 70 });
  });

  it('keeps the output count when there is no usable total', () => {
    expect(
      readAiOrderingTokenUsage(
        withUsage({ input_tokens: 100, output_tokens: 20 }),
      ),
    ).toEqual({ inputTokens: 100, outputTokens: 20 });
  });

  it.each([
    ['no message', undefined],
    ['no metadata', new AIMessage('hi')],
    ['zeros', withUsage({ input_tokens: 0, output_tokens: 0 })],
    ['a missing count', withUsage({ input_tokens: 10 })],
    ['a count that is not a number', withUsage({ input_tokens: NaN })],
    [
      'an infinite count',
      withUsage({ input_tokens: 10, output_tokens: Infinity }),
    ],
  ])('reports no usage for %s', (_name, message) => {
    expect(readAiOrderingTokenUsage(message)).toBeUndefined();
  });
});
