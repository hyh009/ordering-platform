import { describe, expect, it } from 'vitest';

import { aiOrderingEvalModel } from './model';
import { formatEvalGraderVersions } from './version';

describe('formatEvalGraderVersions', () => {
  it.each([
    [[], '—'],
    [['grader-v1'], 'grader-v1'],
    [[null], 'Not recorded'],
    [['grader-v1', null], 'grader-v1, Not recorded'],
  ])('writes %j as %s', (versions, text) => {
    expect(formatEvalGraderVersions(versions, 'Not recorded')).toBe(text);
  });
});

describe('aiOrderingEvalModel and versions', () => {
  it('keeps the guest version of a run', () => {
    expect(
      aiOrderingEvalModel.deserializeRunSummary({
        guestVersion: 'guest-v1',
      } as never).guestVersion,
    ).toBe('guest-v1');
  });
});
