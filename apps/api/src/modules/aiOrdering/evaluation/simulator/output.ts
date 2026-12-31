/**
 * Reading the simulated guest's reply: plain text, as a guest types it, with
 * markers for what a guest does besides typing: end the conversation, or
 * answer a proposal card.
 *
 * One marker set for every locale:
 *
 *   [SUBMIT]                       press submit order, ending the conversation
 *   [END]                          end the conversation without buying
 *   [GIVEUP]                       give up: the assistant kept failing
 *   [ACCEPT]                       accept the card waiting
 *   [PICK item > choice > option]  answer a choice on the card, by name;
 *                                  repeat the line for several options
 *
 * Ending only ends the simulated conversation: no order is created and the
 * assistant is not told.
 *
 * The pick marker is taught only where a required choice is open (see
 * view.ts); the brief does not mention it.
 *
 * Text beside [ACCEPT] is sent to the assistant after the card is accepted; text
 * beside [SUBMIT], [END] or [GIVEUP] is not sent. There is
 * no marker for turning a card down: a guest who does not accept it writes
 * plain text, as they would to the assistant.
 *
 *   [NOTE] text                    a note to itself, to the end of the line
 *
 * Only goals with a one-off task are taught the note (brief.ts), but it
 * is taken out of every reply, so one never reaches the assistant. It is taken
 * out first: a marker mentioned inside a note does nothing.
 */

import type {
  SimulatorCardAction,
  SimulatorCardPick,
  SimulatorReply,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

const HAS_SUBMIT_MARKER = /\[SUBMIT\]/i;
const HAS_END_MARKER = /\[END\]/i;
const HAS_GIVEUP_MARKER = /\[GIVEUP\]/i;
const EVERY_ENDING_MARKER = /\[(?:SUBMIT|END|GIVEUP)\]/gi;
const ACCEPT_PATTERN = /\[ACCEPT\]/gi;
const PICK_PATTERN = /\[PICK\b([^\]]*)\]/gi;
const PICK_SEPARATOR = /\s*[>＞]\s*/;
const NOTE_PATTERN = /\[NOTE\](.*)/gi;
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
  const notes = [...raw.matchAll(NOTE_PATTERN)]
    .map((match) => match[1]!.trim())
    .filter(Boolean);
  const said = raw.replace(NOTE_PATTERN, ' ');
  // Giving up wins over a submit beside it: nothing is bought.
  const givesUp = HAS_GIVEUP_MARKER.test(said);
  const submits = !givesUp && HAS_SUBMIT_MARKER.test(said);
  const leaves = givesUp || submits || HAS_END_MARKER.test(said);
  const card = readCard(said);
  const message = said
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
      ...(givesUp ? { givesUp } : {}),
      ...(card ? { card } : {}),
      ...(notes.length ? { notes } : {}),
    },
  };
}
