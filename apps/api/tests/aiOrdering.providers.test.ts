import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toOpenAiCompatibleToolSchema } from '../src/modules/aiOrdering/runtime/openaiCompatible.js';
import { readAiOrderingProviderConnection } from '../src/modules/aiOrdering/runtime/providers.js';

describe('AI ordering provider routes', () => {
  it('reads the gemini key, and nothing without it', () => {
    expect(
      readAiOrderingProviderConnection('gemini', { GEMINI_API_KEY: 'k' }),
    ).toEqual({ apiKey: 'k' });
    expect(readAiOrderingProviderConnection('gemini', {})).toBeNull();
  });

  it('points ollama at the local default unless told otherwise', () => {
    expect(readAiOrderingProviderConnection('ollama', {})?.baseUrl).toBe(
      'http://localhost:11434/v1',
    );
    expect(
      readAiOrderingProviderConnection('ollama', {
        OLLAMA_BASE_URL: 'http://gpu-box:11434/v1',
      })?.baseUrl,
    ).toBe('http://gpu-box:11434/v1');
  });

  it('builds the bedrock-runtime address from the region', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-chat-completions', {
        BEDROCK_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toEqual({
      apiKey: 'k',
      baseUrl: 'https://bedrock-runtime.us-west-2.amazonaws.com/openai/v1',
    });
  });

  it('leaves bedrock unconfigured when either the key or the region is missing', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-chat-completions', {
        BEDROCK_API_KEY: 'k',
      }),
    ).toBeNull();
    expect(
      readAiOrderingProviderConnection('bedrock-chat-completions', {
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toBeNull();
  });

  it('does not lend one route the credential of another', () => {
    // A Gemini key in the environment must not configure the Bedrock route.
    expect(
      readAiOrderingProviderConnection('bedrock-chat-completions', {
        GEMINI_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toBeNull();
  });

  it('reads nothing for an id that names no route', () => {
    expect(
      readAiOrderingProviderConnection('nobody', { GEMINI_API_KEY: 'k' }),
    ).toBeNull();
  });
});

describe('OpenAI-compatible tool schema', () => {
  it('keeps JSON Schema as zod renders it, minus the document keys', () => {
    const schema = toOpenAiCompatibleToolSchema(
      z.object({
        type: z.literal('add_item'),
        note: z.string().nullable(),
      }),
    );

    expect(schema).not.toHaveProperty('$schema');
    expect(schema.type).toBe('object');

    const properties = schema.properties as Record<string, unknown>;

    // Unlike the Gemini dialect, `const` and null branches are valid here.
    expect(properties.type).toMatchObject({ const: 'add_item' });
    expect(JSON.stringify(properties.note)).toContain('"null"');
  });
});
