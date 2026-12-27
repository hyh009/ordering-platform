import { describe, expect, it, vi } from 'vitest';

import { AI_ORDERING_V1_2026_09_30 } from '../src/modules/aiOrdering/versions/index.js';

/**
 * The version's sampling temperature reaches every provider call.
 *
 * Checked rather than trusted because the gap it closes was invisible: the
 * evaluation harness pinned temperature 0 while production left it unset and
 * took Gemini's default, so every suite score described a configuration that
 * was never served. Nothing failed — the two paths simply disagreed, and only
 * reading both constructors side by side showed it.
 *
 * The adapter is mocked to record what it was handed. The alternative is
 * reading the field back off a constructed LangChain model, which asserts that
 * one vendor's class keeps one property name.
 */
describe('AI ordering temperature reaches the provider', () => {
  async function resolveWithRecordedTemperatures() {
    const chatCalls: (number | undefined)[] = [];

    vi.resetModules();
    vi.doMock('@src/modules/aiOrdering/runtime/providers', () => ({
      aiOrderingProviderIds: ['gemini'],
      resolveAiOrderingProvider: () => ({
        id: 'gemini',
        adapter: {
          createChatModel: (input: { temperature?: number }) => {
            chatCalls.push(input.temperature);

            return {};
          },
          toToolSchema: (schema: unknown) => schema as Record<string, unknown>,
        },
      }),
    }));

    const { resolveAiOrderingRuntime } = await import(
      '../src/modules/aiOrdering/runtime/index.js'
    );

    const runtime = resolveAiOrderingRuntime({
      versionId: AI_ORDERING_V1_2026_09_30.versionId,
      provider: 'gemini',
      apiKey: 'a-key-that-exists',
      modelName: 'gemini-3.5-flash-lite',
    });

    return { runtime, chatCalls };
  }

  it('passes the version temperature to the model that answers a turn', async () => {
    const { runtime, chatCalls } = await resolveWithRecordedTemperatures();

    runtime?.createChatModel();

    expect(chatCalls).toEqual([AI_ORDERING_V1_2026_09_30.temperature]);

    vi.doUnmock('@src/modules/aiOrdering/runtime/providers');
    vi.resetModules();
  });
});
