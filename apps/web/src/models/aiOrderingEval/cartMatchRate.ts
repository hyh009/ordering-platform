/** How many of a run's conversations finished with the cart their goal wanted. */

import { isEvalStatusActive } from './status';

import type { EvalConversationSummary } from './types';

export type EvalCartMatchRate = {
  /** Conversations that ended, by any cause: what the rate is a share of. */
  ended: number;
  matched: number;
  differed: number;
  /** Ended by an error or a cancel, or the goal states no final cart. */
  notCompared: number;
  /** Still running, waiting, or never started. */
  notEnded: number;
  /** Rounded down, so 100 means every one. Null while none has ended. */
  percent: number | null;
};

export function toEvalCartMatchRate(
  conversations: Pick<EvalConversationSummary, 'status' | 'cartGrade'>[],
): EvalCartMatchRate {
  const done = conversations.filter(
    ({ status }) => !isEvalStatusActive(status),
  );
  const countOf = (grade: EvalConversationSummary['cartGrade']) =>
    done.filter(({ cartGrade }) => cartGrade === grade).length;
  const matched = countOf('pass');

  return {
    ended: done.length,
    matched,
    differed: countOf('fail'),
    notCompared: countOf('ungraded'),
    notEnded: conversations.length - done.length,
    percent: done.length > 0 ? Math.floor((matched * 100) / done.length) : null,
  };
}
