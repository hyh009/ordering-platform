import { describe, expect, it } from 'vitest';

import { toEvalChatTurns } from './chatTurns';
import { buildEvalMenuNames } from './menuNames';

import type { EvalMenu, EvalTurn } from './types';

const menu: EvalMenu = {
  groups: [
    {
      category: null,
      products: [
        {
          id: 'prod-tea',
          categoryIds: [],
          name: { 'zh-TW': '紅茶', en: 'Black tea' },
          imageUrls: [],
          price: 30,
          tagIds: [],
          allergenIds: [],
          dietaryMarkerIds: [],
          modifierIds: ['mod-sugar'],
          isSoldOut: false,
        },
      ],
    },
  ],
  modifiers: [
    {
      id: 'mod-sugar',
      name: { en: 'Sweetness' },
      selectionType: 'single_choice',
      minSelect: 1,
      maxSelect: 1,
      options: [
        {
          id: 'opt-half',
          name: { en: 'Half sugar' },
          priceAdjustment: 0,
          isDefault: false,
          isSoldOut: false,
        },
      ],
    },
  ],
  tags: [],
  allergens: [],
  dietaryMarkers: [],
};
const names = buildEvalMenuNames(menu, 'en');

const simulator = (
  message: string,
  extra: {
    leaves?: boolean;
    submits?: boolean;
    givesUp?: boolean;
    decision?: 'accept' | 'reject';
    attempts?: number;
  } = {},
): EvalTurn['events'][number] => ({
  type: 'simulator',
  raw: message,
  reply: {
    message,
    leaves: extra.leaves ?? false,
    ...(extra.submits !== undefined ? { submits: extra.submits } : {}),
    ...(extra.givesUp ? { givesUp: true } : {}),
    ...(extra.decision
      ? {
          card: {
            decisions: [extra.decision],
            picks: [],
            malformedPicks: [],
          },
        }
      : {}),
  },
  attempts: extra.attempts ?? 1,
  durationMs: 1,
});

const turn = (
  turnNumber: number,
  events: EvalTurn['events'],
  cartAfter: EvalTurn['cartAfter'] = [],
): EvalTurn => ({ turnNumber, events, cartAfter });

describe('toEvalChatTurns', () => {
  it('shows a pressed button by the label the earlier reply offered', () => {
    const rows = toEvalChatTurns(
      [
        turn(1, [
          simulator('tea'),
          {
            type: 'assistant',
            message: 'tea',
            response: {
              type: 'choices',
              reply: 'Which?',
              promptId: 'prompt-1',
              question: 'Which tea?',
              inputMode: 'single_choice',
              options: [{ id: 'a', label: 'Black tea' }],
              allowFreeText: true,
            },
            durationMs: 1,
          },
        ]),
        turn(2, [
          simulator('Black tea'),
          {
            type: 'assistant',
            message: 'Black tea',
            answer: { promptId: 'prompt-1', optionId: 'a' },
            response: { type: 'message', reply: 'Done.' },
            durationMs: 1,
          },
        ]),
      ],
      names,
    );

    expect(rows[1]?.items[0]).toEqual({ kind: 'button', label: 'Black tea' });
  });

  it('names a decision and drops the text written beside an accept', () => {
    const [, row] = toEvalChatTurns(
      [
        turn(1, [
          {
            type: 'assistant',
            message: 'tea',
            response: {
              type: 'proposal',
              reply: 'Add it?',
              proposalId: 'p-1',
              confirmationRequired: true,
              operations: [
                {
                  type: 'add_item',
                  operationId: 'op-1',
                  summary: 'Black tea x1',
                  item: {
                    productId: 'prod-tea',
                    quantity: 1,
                    selectedOptions: [],
                  },
                },
              ],
            },
            durationMs: 1,
          },
        ]),
        turn(
          2,
          [
            simulator('thanks', { decision: 'accept', leaves: true }),
            {
              type: 'decision',
              proposalId: 'p-1',
              decision: 'accept',
              resolvedChoices: [
                {
                  operationId: 'op-1',
                  modifierId: 'mod-sugar',
                  optionIds: ['opt-half'],
                },
              ],
              durationMs: 1,
            },
            { type: 'guard', kind: 'end_after_answer', detail: 'deferred' },
          ],
          [
            {
              itemId: 'item-1',
              productId: 'prod-tea',
              quantity: 1,
              optionIds: ['opt-half', 'opt-gone'],
            },
          ],
        ),
      ],
      names,
    );

    expect(row?.items).toEqual([
      {
        kind: 'decision',
        decision: 'accept',
        choices: [
          {
            operation: 'Black tea x1',
            modifier: 'Sweetness',
            options: ['Half sugar'],
          },
        ],
      },
      { kind: 'leave' },
      { kind: 'guard', detail: 'deferred' },
    ]);
    expect(row?.cartAfter).toEqual([
      { name: 'Black tea', quantity: 1, options: ['Half sugar', 'opt-gone'] },
    ]);
  });

  it('shows a card answer that never took effect', () => {
    const [accepted, rejected] = toEvalChatTurns(
      [
        turn(1, [simulator('', { decision: 'accept' })]),
        turn(2, [simulator('coffee instead', { decision: 'reject' })]),
      ],
      names,
    );

    expect(accepted?.items).toEqual([
      { kind: 'decision_incomplete', decision: 'accept' },
    ]);
    expect(rejected?.items).toEqual([
      { kind: 'decision_incomplete', decision: 'reject' },
      { kind: 'guest', text: 'coffee instead', answered: false },
    ]);
  });

  it('tells a submitted order from a leave, with the text that was not sent', () => {
    const [submitted, left] = toEvalChatTurns(
      [
        turn(1, [
          simulator('that is all', {
            leaves: true,
            submits: true,
            decision: 'accept',
          }),
        ]),
        turn(2, [simulator('bye', { leaves: true, submits: false })]),
      ],
      names,
    );

    expect(submitted?.items).toEqual([
      { kind: 'decision_incomplete', decision: 'accept' },
      { kind: 'unsent', text: 'that is all' },
      { kind: 'submit' },
    ]);
    expect(left?.items).toEqual([
      { kind: 'unsent', text: 'bye' },
      { kind: 'leave' },
    ]);
  });

  it('shows a guest giving up', () => {
    const [gaveUp] = toEvalChatTurns(
      [
        turn(1, [
          simulator('', { leaves: true, submits: false, givesUp: true }),
        ]),
      ],
      names,
    );

    expect(gaveUp?.items).toEqual([{ kind: 'give_up' }]);
  });

  it("shows the guest's notes apart from what it wrote, once", () => {
    const noted = (
      message: string,
      notes: string[],
      extra: Parameters<typeof simulator>[1] = {},
    ): EvalTurn['events'][number] => {
      const event = simulator(message, extra);

      return event.type === 'simulator'
        ? { ...event, reply: { ...event.reply, notes } }
        : event;
    };
    const [sent, left] = toEvalChatTurns(
      [
        turn(1, [
          noted('one tea', ['asked for tea']),
          {
            type: 'assistant',
            message: 'one tea',
            response: { type: 'message', reply: 'ok' },
            durationMs: 1,
          },
        ]),
        turn(2, [
          noted('bye', ['first', 'second'], { leaves: true, submits: true }),
        ]),
      ],
      names,
    );

    expect(sent?.items).toEqual([
      { kind: 'guest', text: 'one tea', answered: true },
      { kind: 'note', text: 'asked for tea' },
      { kind: 'assistant', response: { type: 'message', reply: 'ok' } },
    ]);
    expect(left?.items).toEqual([
      { kind: 'unsent', text: 'bye' },
      { kind: 'note', text: 'first' },
      { kind: 'note', text: 'second' },
      { kind: 'submit' },
    ]);
  });

  it('reads an older leave with text as a message left unanswered', () => {
    const [row] = toEvalChatTurns(
      [turn(1, [simulator('bye', { leaves: true })])],
      names,
    );

    expect(row?.items).toEqual([
      { kind: 'guest', text: 'bye', answered: false },
      { kind: 'leave' },
    ]);
  });

  it('counts no retry for a reply that ended on a refused card', () => {
    const [row] = toEvalChatTurns(
      [turn(1, [simulator('', { leaves: true, submits: true })])],
      names,
      {
        invalidOutputs: [
          { turnNumber: 1, attempt: 1, raw: '[SUBMIT]', error: 'no card' },
        ],
      },
    );

    expect(row).toMatchObject({ retries: 0, items: [{ kind: 'submit' }] });
  });

  it('counts retries, and shows the replies of a turn with no usable one', () => {
    const invalid = (turnNumber: number, attempt: number) => ({
      turnNumber,
      attempt,
      raw: `bad ${turnNumber}.${attempt}`,
      error: 'no message',
    });

    const rows = toEvalChatTurns(
      [turn(1, [simulator('tea', { attempts: 2 })])],
      names,
      {
        invalidOutputs: [invalid(1, 1), invalid(2, 1), invalid(2, 2)],
        tracedTurns: [1, 2, 3],
      },
    );

    expect(rows[0]).toMatchObject({ turnNumber: 1, retries: 1 });
    expect(rows[0]?.items).toEqual([
      { kind: 'guest', text: 'tea', answered: false },
    ]);
    expect(rows.slice(1)).toEqual([
      {
        turnNumber: 2,
        items: [
          { kind: 'unusable', text: 'bad 2.1', reason: 'no message' },
          { kind: 'unusable', text: 'bad 2.2', reason: 'no message' },
        ],
        cartAfter: null,
        retries: 0,
      },
      { turnNumber: 3, items: [], cartAfter: null, retries: 0 },
    ]);
  });
});
