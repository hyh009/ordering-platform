/** How many of a run's conversations finished with the cart their goal wanted. */

import { isEvalStatusActive } from './status';

import type { EvalConversationSummary } from './types';

export type EvalCartMatchRate = {
  /** Conversations that ended, by any cause. */
  ended: number;
  matched: number;
  differed: number;
  /** Differed by the guest's doing: not part of the rate. */
  guestCaused: number;
  /** What the rate is a share of: the ended ones but `guestCaused`. */
  counted: number;
  /** Ended by an error or a cancel, or the goal states no final cart. */
  notCompared: number;
  /** Still running, waiting, or never started. */
  notEnded: number;
  /** Rounded down, so 100 means every one. Null while none is counted. */
  percent: number | null;
};

export function toEvalCartMatchRate(
  conversations: Pick<
    EvalConversationSummary,
    'status' | 'cartGrade' | 'grading'
  >[],
): EvalCartMatchRate {
  const done = conversations.filter(
    ({ status }) => !isEvalStatusActive(status),
  );
  const countOf = (grade: EvalConversationSummary['cartGrade']) =>
    done.filter(({ cartGrade }) => cartGrade === grade).length;
  const matched = countOf('pass');
  const guestCaused = done.filter(
    ({ cartGrade, grading }) =>
      cartGrade === 'fail' && grading.guestValid === false,
  ).length;
  const counted = done.length - guestCaused;

  return {
    ended: done.length,
    matched,
    differed: countOf('fail') - guestCaused,
    guestCaused,
    counted,
    notCompared: countOf('ungraded'),
    notEnded: conversations.length - done.length,
    percent: counted > 0 ? Math.floor((matched * 100) / counted) : null,
  };
}
