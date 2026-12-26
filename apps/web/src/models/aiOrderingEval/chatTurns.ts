/**
 * A conversation's turn events as the chat the guest saw. The guest model's raw
 * text and every prompt stay out: those belong to the trace.
 */

import { toEvalCartLineViews } from './menuNames';

import type { EvalCartLineView, EvalMenuNames } from './menuNames';
import type {
  EvalAssistantResponse,
  EvalConversationDetail,
  EvalTurn,
} from './types';

type Decision = Extract<EvalTurn['events'][number], { type: 'decision' }>;

export type EvalChatItem =
  /** `answered` is false when the run stopped before the assistant replied. */
  | { kind: 'guest'; text: string; answered: boolean }
  | { kind: 'button'; label: string }
  | { kind: 'assistant'; response: EvalAssistantResponse }
  | {
      kind: 'decision';
      decision: Decision['decision'];
      choices: { operation: string; modifier: string; options: string[] }[];
      reply?: string;
    }
  /** The guest answered a card, and the run stopped before it took effect. */
  | { kind: 'decision_incomplete'; decision: Decision['decision'] }
  | { kind: 'leave' }
  | { kind: 'guard'; detail: string }
  /** A guest reply that could not be used, in a turn with no usable one. */
  | { kind: 'unusable'; text: string; reason: string };

export type EvalChatTurn = {
  turnNumber: number;
  items: EvalChatItem[];
  /** `null` when the run stopped in the turn and no cart was recorded. */
  cartAfter: EvalCartLineView[] | null;
  /** Unusable guest replies before the one that was used. */
  retries: number;
};

type InvalidOutput = EvalConversationDetail['invalidOutputs'][number];

const toUnusableItems = (outputs: InvalidOutput[]): EvalChatItem[] =>
  outputs.map((output) => ({
    kind: 'unusable',
    text: output.raw,
    reason: output.error,
  }));

/**
 * `tracedTurns` are the turns with model calls: one the run stopped in may
 * have no stored turn, and is still listed.
 */
export function toEvalChatTurns(
  turns: EvalTurn[],
  names: EvalMenuNames,
  {
    invalidOutputs = [],
    tracedTurns = [],
  }: { invalidOutputs?: InvalidOutput[]; tracedTurns?: number[] } = {},
): EvalChatTurn[] {
  // Filled as the conversation is walked: a button press or a card decision
  // answers something an earlier reply offered.
  const optionLabels = new Map<string, string>();
  const operationSummaries = new Map<string, string>();
  const optionKey = (promptId: string, optionId: string) =>
    JSON.stringify([promptId, optionId]);
  const operationKey = (proposalId: string, operationId: string) =>
    JSON.stringify([proposalId, operationId]);

  const stored = turns.map((turn): EvalChatTurn => {
    const items: EvalChatItem[] = [];
    let reply:
      | Extract<EvalTurn['events'][number], { type: 'simulator' }>['reply']
      | undefined;
    let sent = false;
    const guards: EvalChatItem[] = [];

    for (const event of turn.events) {
      switch (event.type) {
        case 'simulator':
          reply = event.reply;
          break;
        case 'decision':
          items.push({
            kind: 'decision',
            decision: event.decision,
            choices: (event.resolvedChoices ?? []).map((choice) => ({
              operation:
                operationSummaries.get(
                  operationKey(event.proposalId, choice.operationId),
                ) ?? choice.operationId,
              modifier: names.modifier(choice.modifierId),
              options: choice.optionIds.map(names.option),
            })),
            ...(event.reply ? { reply: event.reply } : {}),
          });
          break;
        case 'assistant': {
          sent = true;
          const { answer, response } = event;

          items.push(
            answer
              ? {
                  kind: 'button',
                  label:
                    optionLabels.get(
                      optionKey(answer.promptId, answer.optionId),
                    ) ?? event.message,
                }
              : { kind: 'guest', text: event.message, answered: true },
            { kind: 'assistant', response },
          );

          if (response.type === 'choices') {
            for (const option of response.options) {
              optionLabels.set(
                optionKey(response.promptId, option.id),
                option.label,
              );
            }
          }

          if (response.type === 'proposal') {
            for (const operation of response.operations) {
              operationSummaries.set(
                operationKey(response.proposalId, operation.operationId),
                operation.summary,
              );
            }
          }
          break;
        }
        case 'guard':
          guards.push({ kind: 'guard', detail: event.detail });
          break;
      }
    }

    // The runner records a decision only once the assistant has taken it.
    const chosen = reply?.card?.decisions[0];

    if (chosen && !turn.events.some((event) => event.type === 'decision')) {
      items.push({ kind: 'decision_incomplete', decision: chosen });
    }

    // Accepting sends no message, so text written beside it was never seen.
    if (!sent && reply?.message && !reply.card?.decisions.includes('accept')) {
      items.push({ kind: 'guest', text: reply.message, answered: false });
    }

    if (reply?.leaves) {
      items.push({ kind: 'leave' });
    }

    const invalid = invalidOutputs.filter(
      (output) => output.turnNumber === turn.turnNumber,
    );
    const replied = turn.events.some((event) => event.type === 'simulator');

    return {
      turnNumber: turn.turnNumber,
      items: [
        ...items,
        ...(replied ? [] : toUnusableItems(invalid)),
        ...guards,
      ],
      cartAfter: toEvalCartLineViews(turn.cartAfter, names),
      retries: replied ? invalid.length : 0,
    };
  });

  const storedNumbers = new Set(stored.map((turn) => turn.turnNumber));
  const unstored = [
    ...new Set([
      ...tracedTurns,
      ...invalidOutputs.map((output) => output.turnNumber),
    ]),
  ]
    .filter((turnNumber) => !storedNumbers.has(turnNumber))
    .map(
      (turnNumber): EvalChatTurn => ({
        turnNumber,
        items: toUnusableItems(
          invalidOutputs.filter((output) => output.turnNumber === turnNumber),
        ),
        cartAfter: null,
        retries: 0,
      }),
    );

  return [...stored, ...unstored].sort((a, b) => a.turnNumber - b.turnNumber);
}
