import { describe, expect, it } from 'vitest';

import { aiOrderingEvalModel } from './model';
import { formatEvalCost, formatEvalTokens } from './usage';

import type { EvalConversationDetail } from './types';

describe('formatEvalTokens', () => {
  it.each([
    [0, '0'],
    [950, '950'],
    [1234567, '1,234,567'],
  ])('writes %s as %s', (count, text) => {
    expect(formatEvalTokens(count)).toBe(text);
  });
});

describe('formatEvalCost', () => {
  it.each([
    [0.0123, '≈ $0.0123'],
    [0.0001, '≈ $0.0001'],
    [0.00004, '< $0.0001'],
    [1234.5, '≈ $1,234.5000'],
    [0, '≈ $0.0000'],
  ])('writes %s as %s', (cost, text) => {
    expect(formatEvalCost(cost, 'Unknown')).toBe(text);
  });

  it('says when the cost is not known', () => {
    expect(formatEvalCost(null, 'Unknown')).toBe('Unknown');
  });
});

describe('aiOrderingEvalModel and usage', () => {
  it('keeps it on a conversation and on a run', () => {
    const usage = {
      simulator: {
        calls: 1,
        callsWithoutUsage: 0,
        inputTokens: 5,
        outputTokens: 2,
        costUsd: null,
      },
    };

    expect(
      aiOrderingEvalModel.deserializeConversationDetail({
        usage,
      } as EvalConversationDetail).usage,
    ).toEqual(usage);
    expect(
      aiOrderingEvalModel.deserializeRunDetail({
        usage: { ...usage, conversationsWithoutUsage: 1 },
        conversations: [{ usage }],
      } as never),
    ).toMatchObject({
      usage: { conversationsWithoutUsage: 1 },
      conversations: [{ usage }],
    });
  });
});
