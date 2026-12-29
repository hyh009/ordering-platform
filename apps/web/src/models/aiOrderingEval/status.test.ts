import { describe, expect, it } from 'vitest';

import { toEvalCartOutcome } from './cartOutcome';
import { shouldPollEvalRun, toEvalConversationNotice } from './status';

describe('eval run status', () => {
  it('polls an active run, and a cancelled one until it has closed', () => {
    const counts = (running: number) => ({ running });

    expect(shouldPollEvalRun({ status: 'pending', counts: counts(0) })).toBe(
      true,
    );
    expect(shouldPollEvalRun({ status: 'cancelled', counts: counts(1) })).toBe(
      true,
    );
    expect(shouldPollEvalRun({ status: 'cancelled', counts: counts(0) })).toBe(
      false,
    );
    expect(shouldPollEvalRun({ status: 'finished', counts: counts(0) })).toBe(
      false,
    );
    expect(
      shouldPollEvalRun({
        status: 'finished',
        counts: counts(0),
        grading: { status: 'running' },
      }),
    ).toBe(true);
  });

  it('tells a conversation that never started from one in progress', () => {
    expect(toEvalConversationNotice('pending', 'cancelled')).toBe(
      'never_started',
    );
    expect(toEvalConversationNotice('running', 'running')).toBe('in_progress');
    expect(toEvalConversationNotice('finished', 'running')).toBeNull();
  });
});

describe('toEvalCartOutcome', () => {
  it('does not show the placeholder cart of an unfinished conversation', () => {
    expect(
      toEvalCartOutcome({ brief: undefined, finalOwnCart: [], turns: [] }),
    ).toEqual({ kind: 'unavailable' });
    expect(
      toEvalCartOutcome({ brief: 'b', finalOwnCart: [], turns: [] }),
    ).toEqual({ kind: 'final', cart: [] });
  });
});
