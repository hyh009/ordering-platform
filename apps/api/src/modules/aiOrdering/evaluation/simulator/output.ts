/**
 * Reading the simulated guest's reply: plain text, as a guest types it, with one
 * marker for leaving the conversation.
 */

import type { SimulatorReply } from '@src/modules/aiOrdering/evaluation/simulator/types';

/** What the guest writes to leave. One marker for every locale. */
export const SIMULATOR_LEAVE_MARKER = '[END]';

const LEAVE_PATTERN = /\[END\]/i;
/** A speaker label the model sometimes copies from the transcript. */
const SPEAKER_PREFIX = /^(你|顧客|You|Customer|Guest)\s*[:：]\s*/i;

export type SimulatorReplyParse =
  | { ok: true; reply: SimulatorReply }
  | { ok: false; error: string };

export function parseSimulatorReply(raw: string): SimulatorReplyParse {
  const parts = raw.split(LEAVE_PATTERN);
  const leaves = parts.length > 1;
  const message = parts
    .join(' ')
    .trim()
    .replace(SPEAKER_PREFIX, '')
    .trim();

  if (!message && !leaves) {
    return { ok: false, error: 'empty reply' };
  }

  return { ok: true, reply: { message, leaves } };
}
