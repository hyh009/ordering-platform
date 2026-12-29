import { createServer } from 'node:http';

import { ChatBedrockConverse } from '@langchain/aws';
import { HumanMessage } from '@langchain/core/messages';
import { ChatOpenAI } from '@langchain/openai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toOpenAiCompatibleToolSchema } from '../src/modules/aiOrdering/runtime/openaiCompatible.js';
import {
  readAiOrderingProviderConnection,
  resolveAiOrderingProvider,
} from '../src/modules/aiOrdering/runtime/providers.js';

import type { AddressInfo } from 'node:net';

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
        BEDROCK_RUNTIME_API_KEY: 'k',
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
        BEDROCK_RUNTIME_API_KEY: 'k',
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
        BEDROCK_MANTLE_API_KEY: 'k',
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
        BEDROCK_MANTLE_API_KEY: 'k',
      }),
    ).toBeNull();
    expect(
      readAiOrderingProviderConnection('bedrock-mantle', {
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toBeNull();
  });

  it('reads the runtime key and region for the converse route, with no address', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-converse', {
        BEDROCK_RUNTIME_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toEqual({ apiKey: 'k', region: 'us-west-2' });
  });

  it('leaves the converse route unconfigured when either the key or the region is missing', () => {
    expect(
      readAiOrderingProviderConnection('bedrock-converse', {
        BEDROCK_RUNTIME_API_KEY: 'k',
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
    expect(() => adapter?.createChatModel({ apiKey: 'k', model: 'm' })).toThrow(
      /region/,
    );
  });

  it('renders tool schemas as plain JSON Schema', () => {
    const schema = adapter?.toToolSchema(
      z.object({ type: z.literal('add_item') }),
    );

    expect(schema).not.toHaveProperty('$schema');
    expect(schema?.type).toBe('object');
  });
});

describe('OpenAI-compatible text model', () => {
  it("puts a call's seed and temperature 0 in the request body", async () => {
    const bodies: Record<string, unknown>[] = [];
    const server = createServer((request, response) => {
      let text = '';
      request.on('data', (chunk) => (text += String(chunk)));
      request.on('end', () => {
        bodies.push(JSON.parse(text) as Record<string, unknown>);
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            id: 'c1',
            object: 'chat.completion',
            created: 0,
            model: 'm',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'ok' },
                finish_reason: 'stop',
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );

    try {
      const { port } = server.address() as AddressInfo;
      const model = resolveAiOrderingProvider(
        'bedrock-mantle',
      )!.adapter.createTextModel({
        apiKey: 'k',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        model: 'openai.gpt-oss-120b',
        temperature: 0,
      });

      await model.invoke([new HumanMessage('hi')], { seed: 4321 });
    } finally {
      server.close();
    }

    expect(bodies).toEqual([
      expect.objectContaining({ seed: 4321, temperature: 0 }),
    ]);
  });

  it('asks the mantle route for JSON of the given schema, and returns even broken JSON as written after one call', async () => {
    const brokenJson = '{\n{"ok":true}';
    const bodies: Record<string, unknown>[] = [];
    const server = createServer((request, response) => {
      let text = '';
      request.on('data', (chunk) => (text += String(chunk)));
      request.on('end', () => {
        bodies.push(JSON.parse(text) as Record<string, unknown>);
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            id: 'c1',
            object: 'chat.completion',
            created: 0,
            model: 'm',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: brokenJson },
                finish_reason: 'stop',
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const responseSchema = {
      type: 'object',
      properties: { ok: { type: 'boolean' }, note: { type: 'string' } },
      required: ['ok'],
    };

    try {
      const { port } = server.address() as AddressInfo;
      const { adapter } = resolveAiOrderingProvider('bedrock-mantle')!;
      const model = adapter.createStructuredModel!({
        apiKey: 'k',
        baseUrl: `http://127.0.0.1:${port}/v1`,
        model: 'openai.gpt-oss-120b',
        responseSchema,
      });

      await expect(
        model.invoke([new HumanMessage('hi')]),
      ).resolves.toMatchObject({ content: brokenJson });
    } finally {
      server.close();
    }

    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'answer', strict: true, schema: responseSchema },
    });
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

describe('Bedrock InvokeModel adapter', () => {
  const adapter = resolveAiOrderingProvider('bedrock-invoke')!.adapter;

  it('reads the runtime key and builds the bedrock-runtime origin', () => {
    expect(
      adapter.readConnection({
        BEDROCK_RUNTIME_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toEqual({
      apiKey: 'k',
      baseUrl: 'https://bedrock-runtime.us-west-2.amazonaws.com',
    });
    expect(
      adapter.readConnection({
        BEDROCK_MANTLE_API_KEY: 'k',
        BEDROCK_REGION: 'us-west-2',
      }),
    ).toBeNull();
  });

  /** Runs `call` against a local server and returns what the server was sent. */
  async function capture(
    call: (baseUrl: string) => Promise<unknown>,
    message: Record<string, unknown>,
  ) {
    const requests: {
      url: string | undefined;
      authorization: string | undefined;
      body: Record<string, unknown>;
    }[] = [];
    const server = createServer((request, response) => {
      let text = '';
      request.on('data', (chunk) => (text += String(chunk)));
      request.on('end', () => {
        requests.push({
          url: request.url,
          authorization: request.headers.authorization,
          body: JSON.parse(text) as Record<string, unknown>,
        });
        response.setHeader('content-type', 'application/json');
        response.end(
          JSON.stringify({
            id: 'c1',
            object: 'chat.completion',
            created: 0,
            model: 'm',
            choices: [{ index: 0, message, finish_reason: 'stop' }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );

    try {
      const { port } = server.address() as AddressInfo;
      const result = await call(`http://127.0.0.1:${port}`);

      return { requests, result };
    } finally {
      server.close();
    }
  }

  it("posts the text model's call to the invoke path, without temperature for GPT-6", async () => {
    const { requests } = await capture(
      (baseUrl) =>
        adapter
          .createTextModel({
            apiKey: 'k',
            baseUrl,
            model: 'global.openai.gpt-6.2-sol',
            temperature: 0,
          })
          .invoke([new HumanMessage('hi')]),
      { role: 'assistant', content: 'ok' },
    );

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('/model/global.openai.gpt-6.2-sol/invoke');
    expect(requests[0]?.authorization).toBe('Bearer k');
    expect(requests[0]?.body).toMatchObject({ stream: false });
    expect(requests[0]?.body).not.toHaveProperty('temperature');
  });

  it('keeps temperature for a model that takes one', async () => {
    const { requests } = await capture(
      (baseUrl) =>
        adapter
          .createTextModel({
            apiKey: 'k',
            baseUrl,
            model: 'openai.gpt-oss-20b-1:0',
            temperature: 0,
          })
          .invoke([new HumanMessage('hi')]),
      { role: 'assistant', content: 'ok' },
    );

    expect(requests[0]?.url).toBe('/model/openai.gpt-oss-20b-1%3A0/invoke');
    expect(requests[0]?.body).toMatchObject({ temperature: 0 });
  });

  it('sends bound tools and reads a tool call back', async () => {
    const { requests, result } = await capture(
      (baseUrl) => {
        const chat = adapter.createChatModel({
          apiKey: 'k',
          baseUrl,
          model: 'global.openai.gpt-6.2-sol',
        }) as ChatOpenAI;

        return chat
          .bindTools([
            {
              type: 'function',
              function: { name: 'add_item', parameters: { type: 'object' } },
            },
          ])
          .invoke([new HumanMessage('hi')]);
      },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 't1',
            type: 'function',
            function: { name: 'add_item', arguments: '{}' },
          },
        ],
      },
    );

    expect(requests[0]?.url).toBe('/model/global.openai.gpt-6.2-sol/invoke');
    expect(requests[0]?.body.tools).toHaveLength(1);
    expect(result).toMatchObject({
      tool_calls: [{ name: 'add_item', args: {} }],
    });
  });
});
