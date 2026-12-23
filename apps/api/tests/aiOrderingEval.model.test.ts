import { describe, expect, it } from 'vitest';

import { compactAiOrderingEvalTrace } from '../src/models/aiOrderingEval/model.js';

import type { AiOrderingPromptPrelude } from '../src/models/aiOrdering/model.js';
import type { SimulatorAssistantRunTrace } from '../src/modules/aiOrdering/evaluation/simulator/index.js';

const prelude: AiOrderingPromptPrelude = {
  hash: 'hash-1',
  coreInstructions: 'CORE INSTRUCTIONS',
  tools: '[]',
  storeData: 'STORE DATA',
  createdAt: new Date('2026-12-23T00:00:00.000Z'),
};

const traceOf = (
  ...contents: string[]
): SimulatorAssistantRunTrace[] => [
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
