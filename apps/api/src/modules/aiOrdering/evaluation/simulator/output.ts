/**
 * Reading the simulated guest's reply: plain text, as a guest types it, with
 * markers for what a guest does besides typing: leave the conversation, or
 * answer a proposal card.
 *
 * One marker set for every locale:
 *
 *   [END]                          leave
 *   [ACCEPT]                       accept the card on screen
 *   [REJECT]                       reject it
 *   [PICK item > choice > option]  answer a choice on the card, by name;
 *                                  repeat the line for several options
 *
 * Text beside [ACCEPT] is not sent to the assistant: pressing a button sends
 * no message. [REJECT] must come with text saying what the guest wants
 * instead, which is sent after the reject. A guest who wants to say something
 * without pressing writes plain text with no card marker.
 */

import type {
  SimulatorCardAction,
  SimulatorCardPick,
  SimulatorDecision,
  SimulatorReply,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** What the guest writes to leave. One marker for every locale. */
export const SIMULATOR_LEAVE_MARKER = '[END]';
export const SIMULATOR_ACCEPT_MARKER = '[ACCEPT]';
export const SIMULATOR_REJECT_MARKER = '[REJECT]';

const HAS_LEAVE_MARKER = /\[END\]/i;
const EVERY_LEAVE_MARKER = /\[END\]/gi;
const DECISION_PATTERN = /\[(ACCEPT|REJECT)\]/gi;
const PICK_PATTERN = /\[PICK\b([^\]]*)\]/gi;
const PICK_SEPARATOR = /\s*[>＞]\s*/;
/** A speaker label the model sometimes copies from the transcript. */
const SPEAKER_PREFIX = /^(你|顧客|You|Customer|Guest)\s*[:：]\s*/i;

export type SimulatorReplyParse =
  | { ok: true; reply: SimulatorReply }
  | { ok: false; error: string };

function readCard(raw: string): SimulatorCardAction | undefined {
  const decisions = [...raw.matchAll(DECISION_PATTERN)].map(
    (match) => match[1]!.toLowerCase() as SimulatorDecision,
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
  const leaves = HAS_LEAVE_MARKER.test(raw);
  const card = readCard(raw);
  const message = raw
    .replace(EVERY_LEAVE_MARKER, ' ')
    .replace(DECISION_PATTERN, ' ')
    .replace(PICK_PATTERN, ' ')
    .trim()
    .replace(SPEAKER_PREFIX, '')
    .trim();

  if (!message && !leaves && !card) {
    return { ok: false, error: 'empty reply' };
  }

  return { ok: true, reply: { message, leaves, ...(card ? { card } : {}) } };
}

/** The card markers of a valid action, as the guest wrote them. */
export function renderCardMarkers(
  decision: SimulatorDecision,
  picks: SimulatorCardPick[],
): string {
  return [
    ...picks.map(
      (pick) => `[PICK ${pick.item} > ${pick.choice} > ${pick.option}]`,
    ),
    decision === 'accept' ? SIMULATOR_ACCEPT_MARKER : SIMULATOR_REJECT_MARKER,
  ].join('\n');
}
