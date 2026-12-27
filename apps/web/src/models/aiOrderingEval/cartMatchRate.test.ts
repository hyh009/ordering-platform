import { describe, expect, it } from 'vitest';

import { toEvalCartMatchRate } from './cartMatchRate';

describe('toEvalCartMatchRate', () => {
  it('counts errors against the rate and leaves out what has not ended', () => {
    expect(
      toEvalCartMatchRate([
        { status: 'finished', cartGrade: 'pass' },
        { status: 'finished', cartGrade: 'pass' },
        { status: 'finished', cartGrade: 'fail' },
        { status: 'failed', cartGrade: 'ungraded' },
        { status: 'running', cartGrade: 'ungraded' },
        { status: 'pending', cartGrade: 'ungraded' },
      ]),
    ).toEqual({
      ended: 4,
      matched: 2,
      differed: 1,
      notCompared: 1,
      notEnded: 2,
      percent: 50,
    });
  });

  it('has no rate before the first conversation ends', () => {
    expect(
      toEvalCartMatchRate([{ status: 'running', cartGrade: 'ungraded' }])
        .percent,
    ).toBeNull();
  });

  it('never rounds up to 100', () => {
    const conversations = Array.from({ length: 300 }, (_, index) => ({
      status: 'finished' as const,
      cartGrade: index === 0 ? ('fail' as const) : ('pass' as const),
    }));

    expect(toEvalCartMatchRate(conversations).percent).toBe(99);
  });
});
