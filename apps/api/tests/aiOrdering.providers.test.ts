import { ChatBedrockConverse } from '@langchain/aws';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toOpenAiCompatibleToolSchema } from '../src/modules/aiOrdering/runtime/openaiCompatible.js';
import {
  readAiOrderingProviderConnection,
  resolveAiOrderingProvider,
} from '../src/modules/aiOrdering/runtime/providers.js';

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

  it('sends the mantle route to the bedrock-mantle endpoint of the region', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-mantle', {
        BEDROCK_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toEqual({
      apiKey: 'k',
      baseUrl: 'https://bedrock-mantle.us-west-2.api.aws/v1',
    });
  });

  it('leaves the mantle route unconfigured when either the key or the region is missing', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-mantle', {
        BEDROCK_API_KEY: 'k',
      }),
    ).toBeNull();
    expect(
      readAiOrderingProviderConnection('bedrock-mantle', {
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toBeNull();
  });

  it('reads the same Bedrock key and region for the converse route, with no address', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-converse', {
        BEDROCK_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toEqual({ apiKey: 'k', region: 'us-west-2' });
  });

  it('leaves the converse route unconfigured when either the key or the region is missing', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-converse', {
        BEDROCK_API_KEY: 'k',
      }),
    ).toBeNull();
    expect(
      readAiOrderingProviderConnection('bedrock-converse', {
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

describe('Bedrock Converse adapter', () => {
  const adapter = resolveAiOrderingProvider('bedrock-converse')?.adapter;

  it('builds a Converse chat model for the named model, region, and temperature', () => {
    const model = adapter?.createChatModel({
      apiKey: 'k',
      region: 'us-west-2',
      model: 'openai.gpt-oss-20b-1:0',
      temperature: 0,
    });

    expect(model).toBeInstanceOf(ChatBedrockConverse);
    expect(model).toMatchObject({
      model: 'openai.gpt-oss-20b-1:0',
      region: 'us-west-2',
      temperature: 0,
      // The key authenticates as a bearer token, not as IAM credentials.
      bedrockBearerToken: 'k',
    });
  });

  it('refuses to build without a region rather than guessing one', () => {
    expect(() =>
      adapter?.createChatModel({ apiKey: 'k', model: 'm' }),
    ).toThrow(/region/);
  });

  it('renders tool schemas as plain JSON Schema', () => {
    const schema = adapter?.toToolSchema(
      z.object({ type: z.literal('add_item') }),
    );

    expect(schema).not.toHaveProperty('$schema');
    expect(schema?.type).toBe('object');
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
