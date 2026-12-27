/**
 * The simulator's port on the real AI ordering service.
 *
 * No provider: the assistant's model is LangChain's fake chat model scripted
 * with tool calls, the same one the service tests use. Everything the service
 * writes goes to memory, which is what these tests check along with the port.
 */

import { AIMessage } from '@langchain/core/messages';
import { fakeModel } from 'langchain';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { aiOrderingModelMessageFor } from './fixtures/aiOrdering.js';
import { goal, scriptedGuest } from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MAX_TURNS_PER_CONVERSATION } from '../src/models/aiOrdering/model.js';
import {
  AI_ORDERING_MENU_FIXTURE,
  AI_ORDERING_MODIFIER_FIXTURE,
  AI_ORDERING_PRODUCT_FIXTURE,
  AI_ORDERING_STORE_FIXTURE,
} from '../src/modules/aiOrdering/evaluation/fixture.js';
import { createSimulatorCartEntity } from '../src/modules/aiOrdering/evaluation/simulator/cart.js';
import {
  runSimulatedConversation,
  SimulatorDecisionRefused,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import { toGeminiToolSchema } from '../src/modules/aiOrdering/runtime/geminiSchema.js';
import { AI_ORDERING_V1_2026_09_30 } from '../src/modules/aiOrdering/versions/index.js';
import { aiOrderingMongoRepository } from '../src/repositories/aiOrdering/mongo.repository.js';
import {
  cartRepository,
  createMemoryCartRepository,
} from '../src/repositories/cart/repository.js';
import {
  createMemoryProductRepository,
  productRepository,
} from '../src/repositories/product/repository.js';
import {
  createMemoryProductModifierRepository,
  productModifierRepository,
} from '../src/repositories/productModifier/repository.js';
import { createAiOrderingEvalService } from '../src/services/aiOrderingEval.service.js';
import { createGuestCartItemOperations } from '../src/services/guestOrdering.service.js';

import type { AiOrderingRuntime } from '../src/modules/aiOrdering/index.js';
import type { CartItemInput, UpdateCartItemRequest } from '@repo/shared';

const NOW = new Date('2026-12-23T00:00:00.000Z');
const fixtureSnapshot = {
  store: AI_ORDERING_STORE_FIXTURE,
  menu: AI_ORDERING_MENU_FIXTURE,
  products: AI_ORDERING_PRODUCT_FIXTURE,
  modifiers: AI_ORDERING_MODIFIER_FIXTURE,
};
const signal = new AbortController().signal;

function runtime(results: (AIMessage | Error)[]) {
  const chatModel = fakeModel();

  for (const result of results) {
    chatModel.respond(result);
  }

  const value: AiOrderingRuntime = {
    config: AI_ORDERING_V1_2026_09_30,
    provider: 'gemini',
    modelName: 'test-model',
    createChatModel: () => chatModel,
    toToolSchema: (schema: unknown) =>
      toGeminiToolSchema(schema as never) as Record<string, unknown>,
    createSummaryCaller: () => async () => '摘要',
  };

  return { runtime: value, chatModel };
}

function assistant(results: (AIMessage | Error)[]) {
  let counter = 0;
  const { runtime: value, chatModel } = runtime(results);
  const port = createAiOrderingEvalService().createSimulatorAssistant({
    snapshot: fixtureSnapshot,
    runtime: value,
    locale: 'zh-TW',
    newId: (prefix) => `${prefix}-${++counter}`,
    now: () => NOW,
  });

  return { port, chatModel };
}

const riceProposal = () =>
  aiOrderingModelMessageFor({
    type: 'proposal',
    reply: '幫你加白飯。',
    operations: [
      {
        type: 'add_item',
        summary: '白飯 x1',
        item: { productId: 'prod-rice', quantity: 1 },
      },
    ],
  });

const ownLines = (
  port: { participantId: string },
  cart: {
    items: {
      productId: string;
      quantity: number;
      addedByParticipantId?: string;
    }[];
  },
) =>
  cart.items
    .filter((item) => item.addedByParticipantId === port.participantId)
    .map(({ productId, quantity }) => ({ productId, quantity }));

describe('the simulator port on the real AI ordering service', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts with an empty cart for its own guest', async () => {
    const { port } = assistant([]);

    const cart = await port.getCart({ signal });

    expect(cart.items).toEqual([]);
    expect(cart.participants.map((p) => p.id)).toEqual([port.participantId]);
  });

  it('answers a message and traces the model call behind it', async () => {
    const { port } = assistant([
      aiOrderingModelMessageFor({ type: 'message', reply: '白飯一碗 20 元。' }),
    ]);

    const result = await port.send({ message: '白飯多少錢' }, { signal });

    expect(result.response).toMatchObject({
      type: 'message',
      reply: '白飯一碗 20 元。',
    });

    const [call, ...rest] = port.takeTrace?.() ?? [];

    expect(rest).toEqual([]);
    expect(call?.callNumber).toBe(1);
    expect(call?.toolNames).toContain('propose_cart_operations');
    // The whole prompt, core instructions first, the guest's words last.
    expect(call?.messages.length).toBeGreaterThan(1);
    expect(call?.messages[0]?.content.length).toBeGreaterThan(0);
    expect(call?.messages.at(-1)?.content).toContain('白飯多少錢');
    expect(call?.output?.content).toContain('白飯一碗 20 元。');
    // Taken once: the next run starts from nothing.
    expect(port.takeTrace?.()).toEqual([]);
  });

  it('applies an accepted proposal to its in-memory cart', async () => {
    const { port } = assistant([riceProposal(), new AIMessage('白飯加好了。')]);

    const sent = await port.send({ message: '一碗白飯' }, { signal });

    expect(sent.response.type).toBe('proposal');
    expect(sent.cart.items).toEqual([]);

    const proposalCalls = port.takeTrace?.() ?? [];

    expect(proposalCalls[0]?.output?.toolCalls?.[0]?.name).toBe(
      'propose_cart_operations',
    );

    const proposalId =
      sent.response.type === 'proposal' ? sent.response.proposalId : '';
    const decided = await port.decideProposal(
      { proposalId, decision: 'accept' },
      { signal },
    );

    expect(decided.reply).toBe('白飯加好了。');
    expect(ownLines(port, decided.cart)).toEqual([
      { productId: 'prod-rice', quantity: 1 },
    ]);
    expect(decided.cart.subtotal).toBe(20);
    expect(await port.getCart({ signal })).toEqual(decided.cart);
    // The closing call is the decision's own run.
    expect(port.takeTrace?.().map((call) => call.output?.content)).toEqual([
      '白飯加好了。',
    ]);
  });

  it('leaves the cart alone on a rejected proposal, with no model call', async () => {
    const { port, chatModel } = assistant([riceProposal()]);

    const sent = await port.send({ message: '一碗白飯' }, { signal });
    port.takeTrace?.();
    const proposalId =
      sent.response.type === 'proposal' ? sent.response.proposalId : '';

    const decided = await port.decideProposal(
      { proposalId, decision: 'reject' },
      { signal },
    );

    expect(decided.cart.items).toEqual([]);
    expect(decided.reply).toBeUndefined();
    expect(chatModel.callCount).toBe(1);
    expect(port.takeTrace?.()).toEqual([]);
  });

  it('sends a pressed choice as the answer to that question', async () => {
    const { port } = assistant([
      aiOrderingModelMessageFor({
        type: 'choices',
        reply: '要什麼甜度？',
        question: '要什麼甜度？',
        inputMode: 'single_choice',
        options: [{ label: '半糖' }, { label: '無糖' }],
      }),
      aiOrderingModelMessageFor({ type: 'message', reply: '好的，半糖。' }),
    ]);

    const asked = await port.send({ message: '一杯紅茶' }, { signal });

    expect(asked.response.type).toBe('choices');

    const choices = asked.response.type === 'choices' ? asked.response : null;
    const half = choices?.options.find((option) => option.label === '半糖');

    await port.send(
      {
        message: '半糖',
        answer: { promptId: choices?.promptId ?? '', optionId: half?.id ?? '' },
      },
      { signal },
    );

    const answered = port.takeTrace?.().at(-1);

    expect(answered?.messages.at(-1)?.content).toContain('They chose: 半糖');
  });

  it('never calls the production conversation store or cart', async () => {
    const touched = [
      ...Object.keys(aiOrderingMongoRepository).map((key) =>
        vi.spyOn(
          aiOrderingMongoRepository,
          key as keyof typeof aiOrderingMongoRepository,
        ),
      ),
      ...[cartRepository, productRepository, productModifierRepository].flatMap(
        (repository) =>
          Object.keys(repository).map((key) =>
            vi.spyOn(repository, key as never),
          ),
      ),
    ];
    const { port } = assistant([riceProposal(), new AIMessage('好了。')]);

    const sent = await port.send({ message: '一碗白飯' }, { signal });
    await port.decideProposal(
      {
        proposalId:
          sent.response.type === 'proposal' ? sent.response.proposalId : '',
        decision: 'accept',
      },
      { signal },
    );

    for (const spy of touched) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('runs a simulated conversation and records a trace per assistant run', async () => {
    const { port } = assistant([riceProposal(), new AIMessage('白飯加好了。')]);

    const record = await runSimulatedConversation({
      goal: goal({
        steps: [
          {
            text: '點一碗白飯',
            kind: 'order',
            expectedCart: [{ productId: 'prod-rice', quantity: 1 }],
          },
        ],
      }),
      simulatorModel: scriptedGuest(['一碗白飯', '[ACCEPT]', '[SUBMIT]']).model,
      assistant: port,
      options: { menu: AI_ORDERING_MENU_FIXTURE, turnBudget: 6 },
    });

    expect(record.stopReason).toBe('done');
    expect(record.finalOwnCart).toEqual([
      expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
    ]);
    expect(
      record.trace?.map(({ turnNumber, run, calls }) => ({
        turnNumber,
        run,
        calls: calls.length,
      })),
    ).toEqual([
      { turnNumber: 1, run: 'send', calls: 1 },
      { turnNumber: 2, run: 'decide', calls: 1 },
    ]);
  });

  describe('a proposal that leaves a required choice open', () => {
    const noodleProposal = () =>
      aiOrderingModelMessageFor({
        type: 'proposal',
        reply: '幫你加牛肉麵。',
        operations: [
          {
            type: 'add_item',
            summary: '牛肉麵 x1',
            item: { productId: 'prod-beef-noodle', quantity: 1 },
          },
        ],
      });
    const noodleGoal = () =>
      goal({ steps: [{ text: '點一碗牛肉麵，小辣', kind: 'order' }] });
    const play = (
      port: ReturnType<typeof assistant>['port'],
      replies: string[],
    ) =>
      runSimulatedConversation({
        goal: noodleGoal(),
        simulatorModel: scriptedGuest(replies).model,
        assistant: port,
        options: { menu: AI_ORDERING_MENU_FIXTURE, turnBudget: 6 },
      });

    it('lets the guest fill the choice on the card, and the service applies it', async () => {
      const { port } = assistant([
        noodleProposal(),
        new AIMessage('牛肉麵加好了。'),
      ]);

      const record = await play(port, [
        '一碗牛肉麵',
        '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
        '[END]',
      ]);

      expect(record.stopReason).toBe('done');
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({
          productId: 'prod-beef-noodle',
          optionIds: ['opt-spice-mild'],
        }),
      ]);
      expect(record.turns[1]!.events[1]).toMatchObject({
        type: 'decision',
        decision: 'accept',
        resolvedChoices: [
          expect.objectContaining({
            modifierId: 'mod-spice',
            optionIds: ['opt-spice-mild'],
          }),
        ],
      });
    });

    it('shows the open choice on the card and blocks an accept before the service sees it', async () => {
      const { port, chatModel } = assistant([
        noodleProposal(),
        new AIMessage('牛肉麵加好了。'),
      ]);

      const record = await play(port, [
        '一碗牛肉麵',
        '[ACCEPT]',
        '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
        '[END]',
      ]);

      // One model call for the proposal, one for the decision's closing line:
      // the blocked accept spent none.
      expect(chatModel.callCount).toBe(2);
      expect(record.assistantRuns).toBe(2);
      expect(record.invalidOutputs).toEqual([
        expect.objectContaining({
          turnNumber: 2,
          attempt: 1,
          error: expect.stringContaining('辣度'),
        }),
      ]);
      expect(record.stopReason).toBe('done');
    });

    it('reports a refusal of choices the card never offered as a defect of the check', async () => {
      const { port } = assistant([noodleProposal()]);
      const sent = await port.send({ message: '一碗牛肉麵' }, { signal });

      if (sent.response.type !== 'proposal') {
        throw new Error('expected a proposal');
      }

      await expect(
        port.decideProposal(
          {
            proposalId: sent.response.proposalId,
            decision: 'accept',
            resolvedChoices: [
              {
                operationId: sent.response.operations[0]!.operationId,
                modifierId: 'mod-spice',
                optionIds: ['opt-not-offered'],
              },
            ],
          },
          { signal },
        ),
      ).rejects.toBeInstanceOf(SimulatorDecisionRefused);
    });

    it('stops the conversation as an error when the service refuses what the check let through', async () => {
      const { port } = assistant([noodleProposal()]);
      const decide = port.decideProposal.bind(port);
      // A check that let a bad option through: the port is handed an id the
      // card never offered.
      port.decideProposal = (input, options) =>
        decide(
          {
            ...input,
            resolvedChoices: input.resolvedChoices?.map((choice) => ({
              ...choice,
              optionIds: ['opt-not-offered'],
            })),
          },
          options,
        );

      const record = await play(port, [
        '一碗牛肉麵',
        '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
      ]);

      expect(record.stopReason).toBe('error');
      expect(record.stopDetail).toContain('passed the check');
    });
  });

  it('keeps the trace of a run whose provider call failed, error included', async () => {
    const { port } = assistant([new Error('provider down')]);

    const record = await runSimulatedConversation({
      goal: goal(),
      simulatorModel: scriptedGuest(['你好']).model,
      assistant: port,
      options: { menu: AI_ORDERING_MENU_FIXTURE, turnBudget: 6 },
    });

    expect(record.stopReason).toBe('assistant_error');
    // The guest-facing error hides the cause; the trace is where it shows.
    expect(record.trace).toEqual([
      {
        turnNumber: 1,
        run: 'send',
        calls: [
          expect.objectContaining({
            callNumber: 1,
            error: 'Error: provider down',
          }),
        ],
      },
    ]);
  });

  it("runs out of turns, not into an assistant error, at the assistant's message limit", async () => {
    const limit = AI_ORDERING_MAX_TURNS_PER_CONVERSATION;
    const { port } = assistant(
      Array.from({ length: limit }, () =>
        aiOrderingModelMessageFor({ type: 'message', reply: '好的' }),
      ),
    );

    const record = await runSimulatedConversation({
      goal: goal(),
      simulatorModel: scriptedGuest(
        Array.from({ length: limit + 1 }, (_, index) => `第 ${index} 個問題`),
      ).model,
      assistant: port,
      options: { menu: AI_ORDERING_MENU_FIXTURE, turnBudget: limit + 10 },
    });

    expect(record.stopReason).toBe('budget_exceeded');
    expect(record.stopDetail).toContain('reached its limit');
    expect(
      record.turns.filter((turn) =>
        turn.events.some((event) => event.type === 'assistant'),
      ),
    ).toHaveLength(limit);
  });

  it('refuses to decide a proposal it never returned', async () => {
    const { port } = assistant([]);

    await expect(
      port.decideProposal(
        { proposalId: 'proposal-unknown', decision: 'accept' },
        { signal },
      ),
    ).rejects.toThrow('Unknown proposal: proposal-unknown');
  });
});

describe('the store snapshot', () => {
  it('reads the store and its public menu once', async () => {
    const getPublicMenu = vi.fn(async () => AI_ORDERING_MENU_FIXTURE);
    const listProducts = vi.fn(async () => AI_ORDERING_PRODUCT_FIXTURE);
    const listModifiers = vi.fn(async () => AI_ORDERING_MODIFIER_FIXTURE);
    const service = createAiOrderingEvalService({
      findStore: async () => AI_ORDERING_STORE_FIXTURE,
      getPublicMenu,
      listProducts,
      listModifiers,
    });

    const snapshot = await service.loadStoreSnapshot(
      AI_ORDERING_STORE_FIXTURE.id,
    );

    expect(snapshot).toEqual(fixtureSnapshot);
    expect(getPublicMenu).toHaveBeenCalledTimes(1);
    expect(listProducts).toHaveBeenCalledTimes(1);
    expect(listModifiers).toHaveBeenCalledTimes(1);
  });

  it('reports a store that does not exist', async () => {
    const service = createAiOrderingEvalService({
      findStore: async () => null,
    });

    await expect(service.loadStoreSnapshot('store-gone')).rejects.toMatchObject(
      { code: 'STORE_NOT_FOUND' },
    );
  });
});

describe('the real cart rules on in-memory storage', () => {
  let counter = 0;
  const claims = (participantId: string) => ({
    storeId: AI_ORDERING_STORE_FIXTURE.id,
    cartId: 'cart-1',
    participantId,
  });
  const cart = () => {
    const carts = createMemoryCartRepository({
      carts: [
        createSimulatorCartEntity({
          cartId: 'cart-1',
          storeId: AI_ORDERING_STORE_FIXTURE.id,
          organizationId: AI_ORDERING_STORE_FIXTURE.organizationId,
          participantId: 'guest',
          serviceFeeRate: 0.1,
          now: () => NOW,
        }),
      ],
      now: () => NOW,
    });
    const ops = createGuestCartItemOperations({
      carts,
      products: createMemoryProductRepository(AI_ORDERING_PRODUCT_FIXTURE),
      modifiers: createMemoryProductModifierRepository(
        AI_ORDERING_MODIFIER_FIXTURE,
      ),
      now: () => NOW,
      newItemId: () => `cart-item-${++counter}`,
    });

    return {
      addItem: (participantId: string, input: CartItemInput) =>
        ops.addCartItem(claims(participantId), input),
      updateItem: (
        participantId: string,
        itemId: string,
        request: UpdateCartItemRequest,
      ) => ops.updateCartItem(claims(participantId), itemId, request),
      removeItem: (participantId: string, itemId: string) =>
        ops.removeCartItem(claims(participantId), itemId),
      get: (participantId = 'guest') => ops.getGuestCart(claims(participantId)),
      joinAs: async (participantId: string) => {
        const stored = await carts.findById('cart-1');

        await carts.update('cart-1', {
          participants: [
            ...(stored?.participants ?? []),
            { id: participantId, avatarKey: 'bear', joinedAt: NOW },
          ],
        });
      },
      close: async () => {
        await carts.update('cart-1', { status: 'checked_out' });
      },
    };
  };

  const milkTea = {
    productId: 'prod-milk-tea',
    quantity: 1,
    selectedOptions: [
      { modifierId: 'mod-sugar', optionId: 'opt-sugar-half' },
      { modifierId: 'mod-ice', optionId: 'opt-ice-less' },
      { modifierId: 'mod-topping', optionId: 'opt-topping-pudding' },
    ],
  };

  it('prices a line from the menu, options included, with the service fee', async () => {
    const result = await cart().addItem('guest', milkTea);

    expect(result.items[0]).toMatchObject({
      unitPrice: 75,
      totalItemPrice: 75,
    });
    expect(result).toMatchObject({
      subtotal: 75,
      serviceFeeAmount: 8,
      totalAmount: 83,
    });
  });

  it('merges an identical line instead of adding a second one', async () => {
    const c = cart();
    await c.addItem('guest', milkTea);

    const result = await c.addItem('guest', { ...milkTea, quantity: 2 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.quantity).toBe(3);
  });

  it('refuses what the real cart refuses', async () => {
    const c = cart();

    await expect(
      c.addItem('guest', { productId: 'prod-fried-chicken', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'PRODUCT_SOLD_OUT' });
    await expect(
      c.addItem('guest', { productId: 'prod-milk-tea', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'MODIFIER_SELECTION_INVALID' });
    await expect(
      c.addItem('guest', { productId: 'prod-unknown', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'PRODUCT_NOT_FOUND' });
    await expect(
      c.addItem('someone-else', { productId: 'prod-rice', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_GUEST_TOKEN' });
  });

  it('lets only the owner change a line', async () => {
    const c = cart();
    const { items } = await c.addItem('guest', {
      productId: 'prod-rice',
      quantity: 1,
    });
    await c.joinAs('other');

    await expect(
      c.removeItem('other', items[0]?.id ?? ''),
    ).rejects.toMatchObject({ code: 'NOT_ITEM_OWNER' });
    await expect(
      c.updateItem('other', items[0]?.id ?? '', { quantity: 2 }),
    ).rejects.toMatchObject({ code: 'NOT_ITEM_OWNER' });
  });

  it('refuses a cart that is no longer active', async () => {
    const c = cart();
    await c.close();

    await expect(
      c.addItem('guest', { productId: 'prod-rice', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'CART_NOT_ACTIVE' });
  });

  it('updates and removes its own lines', async () => {
    const c = cart();
    const { items } = await c.addItem('guest', {
      productId: 'prod-rice',
      quantity: 1,
    });
    const id = items[0]?.id ?? '';

    expect(
      (await c.updateItem('guest', id, { quantity: 3 })).items[0],
    ).toMatchObject({
      quantity: 3,
      totalItemPrice: 60,
    });
    expect((await c.removeItem('guest', id)).items).toEqual([]);
  });

  it('refuses a write made on a stale read, as Mongo does', async () => {
    const repo = createMemoryCartRepository({
      carts: [
        createSimulatorCartEntity({
          cartId: 'cart-1',
          storeId: AI_ORDERING_STORE_FIXTURE.id,
          organizationId: AI_ORDERING_STORE_FIXTURE.organizationId,
          participantId: 'guest',
          serviceFeeRate: 0.1,
          now: () => NOW,
        }),
      ],
      now: () => NOW,
    });
    const first = await repo.findById('cart-1');

    await repo.update('cart-1', { subtotal: 5 });

    expect(
      await repo.update(
        'cart-1',
        { subtotal: 9 },
        { expectedUpdatedAt: first?.updatedAt },
      ),
    ).toBeNull();
    expect((await repo.findById('cart-1'))?.subtotal).toBe(5);
  });
});
