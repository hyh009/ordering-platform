/** The cart a conversation can show: the one it ended with, or the latest known. */

import type { EvalConversationDetail } from './types';

type Cart = EvalConversationDetail['finalOwnCart'];

export type EvalCartOutcome =
  | { kind: 'final'; cart: Cart }
  | { kind: 'soFar'; cart: Cart }
  | { kind: 'unavailable' };

export function toEvalCartOutcome({
  brief,
  finalOwnCart,
  turns,
}: Pick<
  EvalConversationDetail,
  'brief' | 'finalOwnCart' | 'turns'
>): EvalCartOutcome {
  // `brief` and `finalOwnCart` are stored together, from the runner's record.
  // Without it the empty `finalOwnCart` is a placeholder.
  if (brief !== undefined) return { kind: 'final', cart: finalOwnCart };

  const last = turns.at(-1);

  return last
    ? { kind: 'soFar', cart: last.cartAfter }
    : { kind: 'unavailable' };
}
