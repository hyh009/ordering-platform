import { describe, expect, it } from 'vitest';

import {
  compactAiOrderingEvalGuestTrace,
  compactAiOrderingEvalTrace,
} from '../src/models/aiOrderingEval/model.js';

import type { AiOrderingPromptPrelude } from '../src/models/aiOrdering/model.js';
import type {
  SimulatorAssistantRunTrace,
  SimulatorGuestTurnTrace,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';

const prelude: AiOrderingPromptPrelude = {
  hash: 'hash-1',
  coreInstructions: 'CORE INSTRUCTIONS',
  tools: '[]',
  storeData: 'STORE DATA',
  createdAt: new Date('2026-12-23T00:00:00.000Z'),
};

const traceOf = (...contents: string[]): SimulatorAssistantRunTrace[] => [
  {
    turnNumber: 1,
    run: 'send',
    calls: [
      {
        callNumber: 1,
        toolNames: [],
        messages: contents.map((content) => ({ role: 'human', content })),
      },
    ],
  },
];

describe('compactAiOrderingEvalTrace', () => {
  it('replaces messages equal to a prelude part and counts them', () => {
    const result = compactAiOrderingEvalTrace(
      traceOf('CORE INSTRUCTIONS', 'STORE DATA', '一碗白飯'),
      [prelude],
    );

    expect(result.replaced).toBe(2);
    expect(result.calls).toBe(1);
    expect(result.trace[0]?.calls[0]?.messages).toEqual([
      { role: 'human', prelude: { hash: 'hash-1', part: 'core_instructions' } },
      { role: 'human', prelude: { hash: 'hash-1', part: 'store_data' } },
      { role: 'human', content: '一碗白飯' },
    ]);
  });

  it('replaces nothing when no message equals a prelude part', () => {
    const result = compactAiOrderingEvalTrace(
      traceOf('CORE INSTRUCTIONS v2', '一碗白飯'),
      [prelude],
    );

    expect(result.replaced).toBe(0);
    expect(result.calls).toBe(1);
    expect(result.trace[0]?.calls[0]?.messages).toEqual([
      { role: 'human', content: 'CORE INSTRUCTIONS v2' },
      { role: 'human', content: '一碗白飯' },
    ]);
  });
});

describe('stored per-call usage', () => {
  const usage = { inputTokens: 12, outputTokens: 3 };

  it('is kept on an assistant call', () => {
    const [run] = traceOf('一碗白飯');
    const withUsage = [{ ...run!, calls: [{ ...run!.calls[0]!, usage }] }];

    const result = compactAiOrderingEvalTrace(withUsage, [prelude]);

    expect(result.trace[0]?.calls[0]?.usage).toEqual(usage);
  });

  it('is kept on a guest call', () => {
    const stored = compactAiOrderingEvalGuestTrace(
      [{ turnNumber: 1, calls: [{ callNumber: 1, messages: [], usage }] }],
      'brief',
    );

    expect(stored[0]?.calls[0]?.usage).toEqual(usage);
  });
});

describe('compactAiOrderingEvalGuestTrace', () => {
  const guestTrace = (brief: string): SimulatorGuestTurnTrace[] =>
    [1, 2].map((turnNumber) => ({
      turnNumber,
      calls: [
        {
          callNumber: 1,
          messages: [
            { role: 'system', content: brief },
            { role: 'human', content: `turn ${turnNumber} prompt` },
          ],
          output: { role: 'ai', content: '一碗白飯' },
        },
        {
          callNumber: 2,
          messages: [
            { role: 'system', content: brief },
            { role: 'human', content: `turn ${turnNumber} prompt` },
            { role: 'ai', content: '' },
            { role: 'human', content: 'retry note' },
          ],
          error: 'timed out',
        },
      ],
    }));

  it('keeps the brief once: every call points at it instead', () => {
    const brief = 'BRIEF '.repeat(50);
    const stored = compactAiOrderingEvalGuestTrace(guestTrace(brief), brief);

    expect(JSON.stringify(stored)).not.toContain('BRIEF');
    expect(stored[0]?.calls[0]?.messages).toEqual([
      { role: 'system', ref: 'brief' },
      { role: 'human', content: 'turn 1 prompt' },
    ]);
    expect(stored[1]?.calls[1]).toMatchObject({
      callNumber: 2,
      error: 'timed out',
      messages: [
        { role: 'system', ref: 'brief' },
        { role: 'human', content: 'turn 2 prompt' },
        { role: 'ai', content: '' },
        { role: 'human', content: 'retry note' },
      ],
    });
    expect(stored[0]?.calls[0]?.output).toEqual({
      role: 'ai',
      content: '一碗白飯',
    });
  });

  it('keeps the text of a system message that is not the brief', () => {
    const stored = compactAiOrderingEvalGuestTrace(
      guestTrace('OTHER'),
      'BRIEF',
    );

    expect(stored[0]?.calls[0]?.messages[0]).toEqual({
      role: 'system',
      content: 'OTHER',
    });
  });
});
