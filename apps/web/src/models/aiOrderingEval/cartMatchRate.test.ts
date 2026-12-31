import { describe, expect, it } from 'vitest';

import { toEvalCartMatchRate } from './cartMatchRate';

const grading = { status: 'not_graded' as const, changed: false };

describe('toEvalCartMatchRate', () => {
  it('counts errors against the rate and leaves out what has not ended', () => {
    expect(
      toEvalCartMatchRate([
        { status: 'finished', cartGrade: 'pass', grading },
        { status: 'finished', cartGrade: 'pass', grading },
        { status: 'finished', cartGrade: 'fail', grading },
        { status: 'failed', cartGrade: 'ungraded', grading },
        { status: 'running', cartGrade: 'ungraded', grading },
        { status: 'pending', cartGrade: 'ungraded', grading },
      ]),
    ).toEqual({
      ended: 4,
      matched: 2,
      differed: 1,
      notCompared: 1,
      notEnded: 2,
      percent: 50,
      guestCaused: 0,
      counted: 4,
    });
  });

  it('keeps a mismatch the guest caused out of the percentage', () => {
    const finished = (cartGrade: 'pass' | 'fail', guestValid?: boolean) => ({
      status: 'finished' as const,
      cartGrade,
      grading: {
        status: 'graded' as const,
        changed: false,
        ...(guestValid === undefined ? {} : { guestValid }),
      },
    });

    expect(
      toEvalCartMatchRate([
        finished('pass', true),
        // A matching cart is a match whatever is said of the guest.
        finished('pass', false),
        finished('fail', false),
        finished('fail', true),
        finished('fail'),
      ]),
    ).toMatchObject({
      ended: 5,
      counted: 4,
      matched: 2,
      differed: 2,
      guestCaused: 1,
      percent: 50,
    });
    expect(toEvalCartMatchRate([finished('fail', false)]).percent).toBeNull();
  });

  it('has no rate before the first conversation ends', () => {
    expect(
      toEvalCartMatchRate([
        { status: 'running', cartGrade: 'ungraded', grading },
      ]).percent,
    ).toBeNull();
  });

  it('never rounds up to 100', () => {
    const conversations = Array.from({ length: 300 }, (_, index) => ({
      status: 'finished' as const,
      cartGrade: index === 0 ? ('fail' as const) : ('pass' as const),
      grading,
    }));

    expect(toEvalCartMatchRate(conversations).percent).toBe(99);
  });
});
