import {
  AI_ORDERING_CART_FIXTURE,
  AI_ORDERING_FIXTURE_PARTICIPANT_OTHER,
  AI_ORDERING_FIXTURE_PARTICIPANT_SELF,
  AI_ORDERING_MENU_FIXTURE,
} from '../../src/modules/aiOrdering/evaluation/fixture.js';

import type {
  SimulatorAssistantPort,
  SimulatorGoal,
} from '../../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { AiOrderingTextModel } from '../../src/modules/aiOrdering/runtime/model.js';
import type {
  AiOrderingOperation,
  AiOrderingResponse,
  CartDto,
  CartItemDto,
} from '@repo/shared';

// ---------------------------------------------------------------------------
// Fakes. Nothing here reaches a provider: the guest model replays canned text
// and the assistant port replays canned responses over an in-memory cart.
// ---------------------------------------------------------------------------

export type SimReply =
  | string
  | { hang: true }
  | { content: string; usage: { inputTokens: number; outputTokens: number } };

/** A guest model answering each call from `replies`, recording what it saw. */
export function scriptedGuest(replies: SimReply[]) {
  const seen: string[] = [];
  let index = 0;

  const model: AiOrderingTextModel = {
    async invoke(messages, options) {
      seen.push(
        messages.map((message) => String(message.content)).join('\n---\n'),
      );
      const reply = replies[Math.min(index, replies.length - 1)];
      index += 1;

      if (typeof reply === 'object' && 'content' in reply) {
        return reply;
      }

      if (typeof reply === 'object') {
        return new Promise((_, reject) => {
          options?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        });
      }

      return { content: reply ?? '' };
    },
  };

  return { model, seen, calls: () => index };
}

/** A guest reply that leaves, after `message` when there is one. */
export const leave = (message = '') => `${message} [END]`.trim();

export const otherItem = AI_ORDERING_CART_FIXTURE.items.find(
  (item) => item.addedByParticipantId === AI_ORDERING_FIXTURE_PARTICIPANT_OTHER,
) as CartItemDto;

export function addOp(
  operationId: string,
  productId: string,
  optionIds: string[] = [],
  quantity = 1,
): AiOrderingOperation {
  return {
    type: 'add_item',
    operationId,
    summary: `${productId} ${optionIds.join(' ')} x${quantity}`.trim(),
    item: {
      productId,
      quantity,
      selectedOptions: optionIds.map((optionId) => ({
        modifierId: AI_ORDERING_MENU_FIXTURE.modifiers.find((modifier) =>
          modifier.options.some((option) => option.id === optionId),
        )?.id as string,
        optionId,
      })),
    },
  };
}

/** One choice on a proposal card: names for the guest, ids for the service. */
export function cardChoice(
  modifierId: string,
  label: string,
  options: { optionId: string; label: string }[],
  selectedOptionIds: string[] = [],
  limits: { minSelect?: number; maxSelect?: number } = {},
) {
  const minSelect = limits.minSelect ?? 1;

  return {
    modifierId,
    label,
    isRequired: minSelect > 0,
    minSelect,
    maxSelect: limits.maxSelect ?? 1,
    options: options.map((option) => ({ ...option, priceAdjustment: 0 })),
    selectedOptionIds,
  };
}

/** An add_item operation whose card carries `choices`. */
export function cardAddOp(
  operationId: string,
  productId: string,
  choices: ReturnType<typeof cardChoice>[],
  quantity = 1,
): AiOrderingOperation {
  return {
    ...addOp(operationId, productId, [], quantity),
    choices,
    summaryWithoutChoices: `${productId} x${quantity}`,
  } as AiOrderingOperation;
}

export const spiceChoice = (selected: string[] = []) =>
  cardChoice(
    'mod-spice',
    '辣度',
    [
      { optionId: 'opt-spice-none', label: '不辣' },
      { optionId: 'opt-spice-mild', label: '小辣' },
      { optionId: 'opt-spice-hot', label: '大辣' },
    ],
    selected,
  );

export function removeOp(
  operationId: string,
  itemId: string,
): AiOrderingOperation {
  return {
    type: 'remove_own_item',
    operationId,
    summary: `remove ${itemId}`,
    itemId,
  };
}

export function proposal(
  proposalId: string,
  operations: AiOrderingOperation[],
  confirmationRequired = true,
): AiOrderingResponse {
  return {
    type: 'proposal',
    reply: '幫你準備好了',
    proposalId,
    confirmationRequired,
    operations,
  };
}

export const message = (reply: string): AiOrderingResponse => ({
  type: 'message',
  reply,
});

export type FakeAssistant = SimulatorAssistantPort & {
  sent: { message: string; answer?: { promptId: string; optionId: string } }[];
  decisions: {
    proposalId: string;
    decision: string;
    resolvedChoices?: {
      operationId: string;
      modifierId: string;
      optionIds: string[];
    }[];
  }[];
  superseded: string[];
};

/**
 * An assistant answering each `send` from `responses` (the last one repeats),
 * holding a real cart: accepting a proposal adds its lines, and a send over an
 * undecided proposal supersedes it, as the service does.
 */
export function fakeAssistant(
  responses: (AiOrderingResponse | Error | 'hang')[],
  options: { decideReply?: string; decideError?: Error } = {},
): FakeAssistant {
  let cartItems: CartItemDto[] = [otherItem];
  let pending: Extract<AiOrderingResponse, { type: 'proposal' }> | null = null;
  let index = 0;
  let itemCount = 0;

  const cart = (): CartDto => ({
    ...AI_ORDERING_CART_FIXTURE,
    items: cartItems,
  });

  const apply = (operations: AiOrderingOperation[]) => {
    for (const operation of operations) {
      if (operation.type !== 'add_item') {
        cartItems = cartItems.filter((item) => item.id !== operation.itemId);
        continue;
      }

      itemCount += 1;
      cartItems = [
        ...cartItems,
        {
          ...otherItem,
          id: `item-${itemCount}`,
          productId: operation.item.productId,
          quantity: operation.item.quantity,
          addedByParticipantId: AI_ORDERING_FIXTURE_PARTICIPANT_SELF,
          selectedOptions: (operation.item.selectedOptions ?? []).map(
            (option) => ({
              ...otherItem.selectedOptions[0]!,
              modifierId: option.modifierId,
              optionId: option.optionId,
            }),
          ),
        },
      ];
    }
  };

  const port: FakeAssistant = {
    participantId: AI_ORDERING_FIXTURE_PARTICIPANT_SELF,
    sent: [],
    decisions: [],
    superseded: [],
    async getCart() {
      return cart();
    },
    async send(input, { signal }) {
      port.sent.push(input);

      if (pending) {
        port.superseded.push(pending.proposalId);
        pending = null;
      }

      const response = responses[Math.min(index, responses.length - 1)];
      index += 1;

      if (response === 'hang') {
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        });
      }

      if (!response || response instanceof Error) {
        throw response ?? new Error('no scripted response');
      }

      if (response.type === 'proposal') {
        if (response.confirmationRequired) {
          pending = response;
        } else {
          apply(response.operations);
        }
      }

      return { response, cart: cart() };
    },
    async decideProposal(input) {
      port.decisions.push(input);

      if (options.decideError) {
        throw options.decideError;
      }

      if (pending && input.decision === 'accept') {
        // The card's answers replace what was selected, as the service does.
        apply(
          pending.operations.map((operation) => {
            const answers = (input.resolvedChoices ?? []).filter(
              (answer) => answer.operationId === operation.operationId,
            );

            if (operation.type !== 'add_item' || answers.length === 0) {
              return operation;
            }

            const answered = new Set(answers.map((a) => a.modifierId));

            return {
              ...operation,
              item: {
                ...operation.item,
                selectedOptions: [
                  ...(operation.item.selectedOptions ?? []).filter(
                    (selection) => !answered.has(selection.modifierId),
                  ),
                  ...answers.flatMap((answer) =>
                    answer.optionIds.map((optionId) => ({
                      modifierId: answer.modifierId,
                      optionId,
                    })),
                  ),
                ],
              },
            };
          }),
        );
      }

      pending = null;

      return {
        ...(options.decideReply ? { reply: options.decideReply } : {}),
        cart: cart(),
      };
    },
  };

  return port;
}

export function goal(overrides: Partial<SimulatorGoal> = {}): SimulatorGoal {
  return {
    id: 'goal-test',
    source: 'pinned',
    seed: 1,
    locale: 'zh-TW',
    rules: [],
    knobs: {
      delivery: 'all_at_once',
      naming: 'exact',
      tone: 'polite',
      options: 'say_all',
    },
    endType: 'complete',
    steps: [{ text: '點一碗白飯', kind: 'order' }],
    ...overrides,
  };
}
