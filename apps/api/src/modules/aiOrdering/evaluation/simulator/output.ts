/**
 * Reading the simulated guest's reply: plain text, as a guest types it, with
 * markers for what a guest does besides typing: end the conversation, or
 * answer a proposal card.
 *
 * One marker set for every locale:
 *
 *   [SUBMIT]                       press submit order, ending the conversation
 *   [END]                          end the conversation without buying
 *   [ACCEPT]                       accept the card waiting
 *   [PICK item > choice > option]  answer a choice on the card, by name;
 *                                  repeat the line for several options
 *
 * Ending only ends the simulated conversation: no order is created and the
 * assistant is not told.
 *
 * The pick marker is still understood but not taught: nothing the guest reads
 * mentions it (see brief.ts and view.ts).
 *
 * Text beside [ACCEPT], [SUBMIT] or [END] is not sent to the assistant. There is
 * no marker for turning a card down: a guest who does not accept it writes
 * plain text, as they would to the assistant.
 */

import type {
  SimulatorCardAction,
  SimulatorCardPick,
  SimulatorReply,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

const HAS_SUBMIT_MARKER = /\[SUBMIT\]/i;
const HAS_END_MARKER = /\[END\]/i;
const EVERY_ENDING_MARKER = /\[(?:SUBMIT|END)\]/gi;
const ACCEPT_PATTERN = /\[ACCEPT\]/gi;
const PICK_PATTERN = /\[PICK\b([^\]]*)\]/gi;
const PICK_SEPARATOR = /\s*[>＞]\s*/;
/** A speaker label the model sometimes copies from the transcript. */
const SPEAKER_PREFIX = /^(你|顧客|You|Customer|Guest)\s*[:：]\s*/i;

export type SimulatorReplyParse =
  | { ok: true; reply: SimulatorReply }
  | { ok: false; error: string };

function readCard(raw: string): SimulatorCardAction | undefined {
  const decisions = [...raw.matchAll(ACCEPT_PATTERN)].map(
    () => 'accept' as const,
  );
  const picks: SimulatorCardPick[] = [];
  const malformedPicks: string[] = [];

  for (const match of raw.matchAll(PICK_PATTERN)) {
    const body = match[1]!.trim();
    const parts = body.split(PICK_SEPARATOR).map((part) => part.trim());

    if (parts.length === 3 && parts.every(Boolean)) {
      picks.push({ item: parts[0]!, choice: parts[1]!, option: parts[2]! });
    } else {
      malformedPicks.push(body);
    }
  }

  if (!decisions.length && !picks.length && !malformedPicks.length) {
    return undefined;
  }

  return { decisions, picks, malformedPicks };
}

export function parseSimulatorReply(raw: string): SimulatorReplyParse {
  const submits = HAS_SUBMIT_MARKER.test(raw);
  const leaves = submits || HAS_END_MARKER.test(raw);
  const card = readCard(raw);
  const message = raw
    .replace(EVERY_ENDING_MARKER, ' ')
    .replace(ACCEPT_PATTERN, ' ')
    .replace(PICK_PATTERN, ' ')
    .trim()
    .replace(SPEAKER_PREFIX, '')
    .trim();

  if (!message && !leaves && !card) {
    return { ok: false, error: 'empty reply' };
  }

  return {
    ok: true,
    reply: {
      message,
      leaves,
      ...(leaves ? { submits } : {}),
      ...(card ? { card } : {}),
    },
  };
}
