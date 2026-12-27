import { describe, expect, it } from 'vitest';

import { buildEvalTraceView } from './traceView';

const promptPreludes = [
  {
    hash: 'hash-1',
    coreInstructions: 'CORE',
    tools: '[]',
    storeData: 'STORE',
    createdAt: '2026-12-23T00:00:00.000Z',
  },
];

const guestSent = [
  { role: 'system', ref: 'brief' as const },
  { role: 'human', content: 'screen' },
];

describe('buildEvalTraceView', () => {
  it('puts the guest before the assistant runs, in the order stored', () => {
    const run = (run: 'send' | 'decide') => ({
      turnNumber: 2,
      run,
      calls: [{ callNumber: 1, toolNames: ['propose'], messages: [] }],
    });

    const turns = buildEvalTraceView({
      trace: [run('decide'), run('send')],
      simulatorTrace: [
        { turnNumber: 2, calls: [{ callNumber: 1, messages: guestSent }] },
      ],
      invalidOutputs: [],
      promptPreludes,
      brief: 'BRIEF',
    });

    expect(turns).toHaveLength(1);
    expect(turns[0]?.steps.map((step) => step.kind)).toEqual([
      'guest',
      'decide',
      'send',
    ]);
  });

  it("keeps each call's usage, on both sides", () => {
    const usage = { inputTokens: 10, outputTokens: 2 };

    const [turn] = buildEvalTraceView({
      trace: [
        {
          turnNumber: 1,
          run: 'send',
          calls: [
            { callNumber: 1, toolNames: [], messages: [], usage },
            { callNumber: 2, toolNames: [], messages: [] },
          ],
        },
      ],
      simulatorTrace: [
        {
          turnNumber: 1,
          calls: [{ callNumber: 1, messages: guestSent, usage }],
        },
      ],
      invalidOutputs: [],
      promptPreludes,
      brief: 'BRIEF',
    });

    expect(
      turn?.steps.map((step) => step.calls.map((call) => call.usage)),
    ).toEqual([[usage], [usage, undefined]]);
  });

  it('labels what the guest is sent, with the brief in place', () => {
    const [turn] = buildEvalTraceView({
      trace: undefined,
      simulatorTrace: [
        {
          turnNumber: 1,
          calls: [
            {
              callNumber: 2,
              messages: [
                ...guestSent,
                { role: 'ai', content: 'bad' },
                { role: 'human', content: 'try again' },
              ],
            },
          ],
        },
      ],
      invalidOutputs: [],
      promptPreludes: [],
      brief: 'BRIEF',
    });
    const messages = turn?.steps[0]?.calls[0]?.messages;

    expect(messages?.map((message) => message.label)).toEqual([
      'guest_brief',
      'guest_screen',
      'guest_previous',
      'system_note',
    ]);
    expect(messages?.[0]?.stored).toEqual({ text: 'BRIEF' });
  });

  it('labels what the assistant is sent, with the stored texts in place', () => {
    const [turn] = buildEvalTraceView({
      trace: [
        {
          turnNumber: 1,
          run: 'send',
          calls: [
            {
              callNumber: 1,
              toolNames: [],
              messages: [
                {
                  role: 'human',
                  prelude: { hash: 'hash-1', part: 'core_instructions' },
                },
                {
                  role: 'human',
                  prelude: { hash: 'hash-1', part: 'store_data' },
                },
                {
                  role: 'human',
                  prelude: { hash: 'gone', part: 'store_data' },
                },
                { role: 'human', content: '## Guest message\nhi' },
                { role: 'ai', content: '' },
                { role: 'tool', content: 'refused', toolCallId: 'c1' },
              ],
              output: {
                role: 'ai',
                toolCalls: [{ name: 'propose', args: { quantity: 1 } }],
              },
            },
          ],
        },
      ],
      simulatorTrace: undefined,
      invalidOutputs: [],
      promptPreludes,
      brief: undefined,
    });
    const call = turn?.steps[0]?.calls[0];

    expect(call?.messages.map((message) => message.label)).toEqual([
      'assistant_instructions',
      'store_data',
      'store_data',
      'input',
      'assistant_previous',
      'tool_result',
    ]);
    expect(call?.messages.slice(0, 3).map((message) => message.stored)).toEqual(
      [{ text: 'CORE' }, { text: 'STORE' }, { text: undefined }],
    );
    expect(call?.output?.toolCalls).toEqual([
      { name: 'propose', args: '{\n  "quantity": 1\n}' },
    ]);
  });

  it('marks an unusable guest reply on its call, and keeps one with no call', () => {
    const invalid = (turnNumber: number, attempt: number) => ({
      turnNumber,
      attempt,
      raw: 'oops',
      error: `no message ${attempt}`,
    });

    const turns = buildEvalTraceView({
      trace: undefined,
      simulatorTrace: [
        {
          turnNumber: 1,
          calls: [
            { callNumber: 1, messages: guestSent },
            { callNumber: 2, messages: guestSent },
          ],
        },
      ],
      invalidOutputs: [invalid(1, 1), invalid(3, 1)],
      promptPreludes: [],
      brief: undefined,
    });

    expect(turns[0]?.steps[0]?.calls.map((call) => call.invalidReason)).toEqual(
      ['no message 1', undefined],
    );
    expect(turns[0]?.steps[0]).toMatchObject({ unmatched: [] });
    expect(turns[1]).toMatchObject({
      turnNumber: 3,
      steps: [{ kind: 'guest', calls: [], unmatched: [invalid(3, 1)] }],
    });
  });
});
