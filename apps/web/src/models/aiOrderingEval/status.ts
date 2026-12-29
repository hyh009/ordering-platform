/** What a run's or a conversation's status means for the pages that show it. */

import type {
  EvalConversationStatus,
  EvalRunGrading,
  EvalRunStatus,
} from './types';

/** Not ended yet. An active run can still be cancelled. */
export function isEvalStatusActive(
  status: EvalRunStatus | EvalConversationStatus,
): boolean {
  return status === 'pending' || status === 'running';
}

/**
 * Whether reading the run again can show something new. A cancelled run is
 * still closing the conversation that was in progress, and an ended one may be
 * being graded.
 */
export function shouldPollEvalRun(run: {
  status: EvalRunStatus;
  counts: { running: number };
  grading?: Pick<EvalRunGrading, 'status'>;
}): boolean {
  return (
    run.grading?.status === 'running' ||
    isEvalStatusActive(run.status) ||
    (run.status === 'cancelled' && run.counts.running > 0)
  );
}

/**
 * What to tell the reader about a conversation that has not ended. One still
 * waiting in a stopped run never started, and never will.
 */
export function toEvalConversationNotice(
  conversation: EvalConversationStatus,
  run: EvalRunStatus,
): 'in_progress' | 'never_started' | null {
  if (conversation === 'pending' && !isEvalStatusActive(run)) {
    return 'never_started';
  }

  return isEvalStatusActive(conversation) ? 'in_progress' : null;
}
