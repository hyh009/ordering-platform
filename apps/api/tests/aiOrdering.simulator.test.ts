import { describe, expect, it } from 'vitest';

import {
  addOp,
  cardAddOp,
  fakeAssistant,
  goal,
  leave,
  message,
  proposal,
  removeOp,
  scriptedGuest,
  spiceChoice,
} from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import {
  runSimulatedConversation,
  SimulatorDecisionRefused,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';

import type { FakeAssistant } from './fixtures/aiOrderingSimulator.js';
import type {
  SimulatorGoal,
  SimulatorRunOptions,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { AiOrderingOperation, AiOrderingResponse } from '@repo/shared';

function run(
  goalInput: SimulatorGoal,
  guest: ReturnType<typeof scriptedGuest>,
  assistant: FakeAssistant,
  options: Partial<SimulatorRunOptions> = {},
) {
  return runSimulatedConversation({
    goal: goalInput,
    simulatorModel: guest.model,
    assistant,
    options: { menu: AI_ORDERING_MENU_FIXTURE, ...options },
  });
}

const riceExpected = [{ productId: 'prod-rice', quantity: 1 }];
const riceGoal = () =>
  goal({
    steps: [{ text: '點一碗白飯', kind: 'order', expectedCart: riceExpected }],
  });

const sweetnessChoices = (
  options: { id: string; label: string }[],
): AiOrderingResponse => ({
  type: 'choices',
  reply: '甜度呢？',
  promptId: 'prompt-1',
  question: '要什麼甜度？',
  inputMode: 'single_choice',
  options,
  allowFreeText: true,
});

// ---------------------------------------------------------------------------

describe('AI ordering user simulator', () => {
  describe('ending', () => {
    it('stops when the guest leaves and reports the final own cart', async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')], false),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
      ]);
      // The other guest's beef noodle is never "own".
      expect(record.finalOwnCart).toHaveLength(1);
      expect(record.assistantRuns).toBe(1);
    });

    it('leaves with a message only once the guest has seen the answer', async () => {
      const guest = scriptedGuest([leave('謝謝，這樣就好'), leave()]);
      const assistant = fakeAssistant([message('不客氣！')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      // The marker never reaches the assistant.
      expect(assistant.sent.map((entry) => entry.message)).toEqual([
        '謝謝，這樣就好',
      ]);
      expect(record.turns[0]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'assistant',
        'guard',
      ]);
      expect(guest.seen[1]).toContain('不客氣！');
      expect(guest.seen[1]).toContain('你剛才說要離開');
      expect(record.turns).toHaveLength(2);
    });

    it('carries on when the answer to a closing message needs more from the guest', async () => {
      const guest = scriptedGuest([
        leave('一份香雞排，就這樣'),
        '那換一碗白飯',
        leave(),
      ]);
      const assistant = fakeAssistant([
        message('香雞排賣完了'),
        proposal('p1', [addOp('op1', 'prod-rice')], false),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(assistant.sent).toHaveLength(2);
      expect(record.stopReason).toBe('done');
      expect(record.finalOwnCart).toHaveLength(1);
    });

    it('lets the guest answer the card of its closing message, then leave after reading the answer', async () => {
      const guest = scriptedGuest([
        leave('一碗白飯，就這樣'),
        '[ACCEPT] [END]',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(record.turns[1]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'decision',
        'guard',
      ]);
      expect(record.turns[1]!.events[1]).toMatchObject({
        type: 'decision',
        decision: 'accept',
      });
      expect(record.stopReason).toBe('done');
      expect(record.finalOwnCart).toHaveLength(1);
    });

    it('drops a speaker label the model copied from the transcript', async () => {
      const guest = scriptedGuest(['你：一碗白飯', leave()]);
      const assistant = fakeAssistant([message('好的')]);

      await run(goal(), guest, assistant);

      expect(assistant.sent[0]).toEqual({ message: '一碗白飯' });
    });
  });

  describe('proposals', () => {
    it('shows the card by name and lets the guest accept it', async () => {
      const guest = scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(guest.seen[1]).toContain('[提案卡片（待你決定）]');
      expect(record.turns[1]!.events[1]).toMatchObject({
        type: 'decision',
        proposalId: 'p1',
        decision: 'accept',
      });
      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
      ]);
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
      ]);
      expect(record.stopReason).toBe('done');
      // What the guest did shows in the transcript it reads next.
      expect(guest.seen[2]).toContain('你: [ACCEPT]');
    });

    it('does nothing on its own: a card stays pending until the guest answers', async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(assistant.decisions).toEqual([]);
      expect(record.finalOwnCart).toEqual([]);
    });

    it('rejects the card, then sends what the guest wants instead, for one assistant run', async () => {
      const guest = scriptedGuest([
        '一碗白飯',
        '[REJECT] 改成兩碗白飯',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('好的'),
      ]);

      // A budget of two: the first message, then reject plus message as one.
      const record = await run(goal({ maxTurns: 2 }), guest, assistant);

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'reject' },
      ]);
      expect(assistant.sent.map((entry) => entry.message)).toEqual([
        '一碗白飯',
        '改成兩碗白飯',
      ]);
      // Rejected first, so the message supersedes nothing.
      expect(assistant.superseded).toEqual([]);
      expect(record.turns[1]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'decision',
        'assistant',
      ]);
      expect(record.assistantRuns).toBe(2);
      expect(record.stopReason).toBe('done');
      expect(guest.seen[2]).toContain('你: [REJECT]');
      expect(guest.seen[2]).toContain('你: 改成兩碗白飯');
    });

    it('blocks a bare reject, asks what the guest wants, and takes the re-answer', async () => {
      const guest = scriptedGuest([
        '一碗白飯',
        '[REJECT]',
        '[REJECT] 不要白飯了',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('好的'),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(assistant.decisions).toHaveLength(1);
      expect(record.invalidOutputs).toEqual([
        expect.objectContaining({
          turnNumber: 2,
          raw: '[REJECT]',
          error: expect.stringContaining('你想改成什麼'),
        }),
      ]);
      expect(guest.seen[2]).toContain('拒絕提案時，要在同一則回覆裡說');
      expect(record.assistantRuns).toBe(2);
    });

    it('stops when every attempt is a bare reject', async () => {
      const guest = scriptedGuest(['一碗白飯', '[REJECT]']);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(record.stopReason).toBe('sim_format_error');
      expect(record.stopDetail).toContain('invalid card actions');
      expect(assistant.decisions).toEqual([]);
    });

    it('keeps only the reply of a pending proposal in the history', async () => {
      const guest = scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]);
      const card = proposal('p1', [addOp('op1', 'prod-rice')]);

      await run(riceGoal(), guest, fakeAssistant([card]));

      // Pending: the card carries the items.
      expect(guest.seen[1]).toContain('助理: 幫你準備好了\n\n');
      expect(guest.seen[1]).toContain('- 商品「白飯」: prod-rice');
      // Settled: nothing about buttons or the proposal is left behind.
      // The brief comes first in what the fake saw; only the turn's prompt.
      const prompt = guest.seen[2]!.split('目前的對話：')[1]!;
      expect(prompt).not.toContain('「接受」');
      expect(prompt).not.toContain('提案');
      expect(prompt).not.toContain('prod-rice');
    });

    it('names an item by its menu name, whatever the summary says', async () => {
      const guest = scriptedGuest([
        '一碗牛肉麵',
        '[PICK 牛肉麵 > 辣度 > 大辣]\n[ACCEPT]',
        leave(),
      ]);
      // The assistant filled the choice; the guest changes it on the card.
      const assistant = fakeAssistant([
        proposal('p1', [
          cardAddOp('op1', 'prod-beef-noodle', [
            spiceChoice(['opt-spice-mild']),
          ]),
        ]),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(guest.seen[1]).toContain('商品「牛肉麵」');
      expect(record.invalidOutputs).toEqual([]);
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({ optionIds: ['opt-spice-hot'] }),
      ]);
    });

    it('names a line missing from the cart by the text the card shows', async () => {
      const guest = scriptedGuest([
        '改辣一點',
        '[PICK 把牛肉麵改辣 > 辣度 > 大辣]\n[ACCEPT]',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [
          {
            type: 'update_own_item',
            operationId: 'op1',
            itemId: 'item-unknown',
            summary: '把牛肉麵改辣',
            item: {},
            choices: [spiceChoice()],
          } as AiOrderingOperation,
        ]),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(guest.seen[1]).toContain('- 商品「把牛肉麵改辣」\n');
      expect(record.invalidOutputs).toEqual([]);
      expect(assistant.decisions).toHaveLength(1);
    });

    it('does not send text written beside an accept marker', async () => {
      const guest = scriptedGuest(['一碗白飯', '好的 [ACCEPT]', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      await run(riceGoal(), guest, assistant);

      expect(assistant.sent).toEqual([{ message: '一碗白飯' }]);
      expect(assistant.decisions).toHaveLength(1);
    });

    it('accepts a removal proposal', async () => {
      const guest = scriptedGuest([
        '一碗白飯',
        '[ACCEPT]',
        '算了不要了',
        '[ACCEPT]',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        proposal('p2', [removeOp('op2', 'item-1')]),
      ]);

      const record = await run(goal({ endType: 'abandon' }), guest, assistant);

      expect(assistant.decisions).toHaveLength(2);
      expect(record.finalOwnCart).toEqual([]);
    });

    it('supersedes the card when the guest types instead of pressing', async () => {
      const guest = scriptedGuest(['一碗白飯', '改點兩碗', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('好的'),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(assistant.sent.map((entry) => entry.message)).toEqual([
        '一碗白飯',
        '改點兩碗',
      ]);
      expect(assistant.superseded).toEqual(['p1']);
      expect(assistant.decisions).toEqual([]);
      expect(record.turns[1]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'assistant',
      ]);
    });

    describe('open required choices', () => {
      const noodleCard = () =>
        proposal('p1', [cardAddOp('op1', 'prod-beef-noodle', [spiceChoice()])]);
      const noodleGoal = () =>
        goal({ steps: [{ text: '點一碗牛肉麵，小辣', kind: 'order' }] });

      it('shows an open required choice as not chosen, with what can be picked', async () => {
        const guest = scriptedGuest(['一碗牛肉麵', leave()]);

        await run(noodleGoal(), guest, fakeAssistant([noodleCard()]));

        expect(guest.seen[1]).toContain(
          '辣度 (必選; 可選: 不辣 | 小辣 | 大辣): 尚未選擇',
        );
        // Names only.
        expect(guest.seen[1]).not.toContain('mod-');
        expect(guest.seen[1]).not.toContain('opt-');
        expect(guest.seen[1]).not.toContain('op1');
      });

      it('shows what the assistant already filled in', async () => {
        const guest = scriptedGuest(['一碗牛肉麵', leave()]);
        const card = proposal('p1', [
          cardAddOp('op1', 'prod-beef-noodle', [
            spiceChoice(['opt-spice-mild']),
          ]),
        ]);

        await run(noodleGoal(), guest, fakeAssistant([card]));

        expect(guest.seen[1]).toContain(
          '辣度 (必選; 可選: 不辣 | 小辣 | 大辣): 小辣',
        );
      });

      it('lets the guest fill the choice and accept, sending ids to the port', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(assistant.decisions).toEqual([
          {
            proposalId: 'p1',
            decision: 'accept',
            resolvedChoices: [
              {
                operationId: 'op1',
                modifierId: 'mod-spice',
                optionIds: ['opt-spice-mild'],
              },
            ],
          },
        ]);
        expect(record.turns[1]!.events[1]).toMatchObject({
          type: 'decision',
          decision: 'accept',
          resolvedChoices: [
            {
              operationId: 'op1',
              modifierId: 'mod-spice',
              optionIds: ['opt-spice-mild'],
            },
          ],
        });
        expect(record.finalOwnCart).toEqual([
          expect.objectContaining({
            productId: 'prod-beef-noodle',
            optionIds: ['opt-spice-mild'],
          }),
        ]);
        expect(record.invalidOutputs).toEqual([]);
      });

      it('blocks an accept while a required choice is open, with no assistant run, and asks again', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[ACCEPT]',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        // The blocked try never reached the port; the retry was one decision.
        expect(assistant.decisions).toHaveLength(1);
        expect(record.assistantRuns).toBe(2);
        expect(record.invalidOutputs).toEqual([
          expect.objectContaining({
            turnNumber: 2,
            attempt: 1,
            raw: '[ACCEPT]',
            error: expect.stringContaining('辣度'),
          }),
        ]);
        expect(guest.seen[2]).toContain(
          '「牛肉麵」的「辣度」還沒選，卡片無法送出',
        );
        expect(record.turns[1]!.events[0]).toMatchObject({
          type: 'simulator',
          attempts: 2,
        });
        expect(record.stopReason).toBe('done');
      });

      it('blocks a pick of an option the card does not offer', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 特辣]\n[ACCEPT]',
          '[PICK 牛肉麵 > 辣度 > 大辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(guest.seen[2]).toContain('沒有「特辣」可選');
        expect(assistant.decisions).toEqual([
          expect.objectContaining({
            decision: 'accept',
            resolvedChoices: [
              expect.objectContaining({ optionIds: ['opt-spice-hot'] }),
            ],
          }),
        ]);
        expect(record.invalidOutputs).toHaveLength(1);
      });

      it('blocks a pick of an item or choice that is not on the card', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 紅茶 > 辣度 > 小辣]\n[ACCEPT]',
          '[PICK 牛肉麵 > 甜度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.invalidOutputs.map((entry) => entry.error)).toEqual([
          expect.stringContaining('卡片上沒有「紅茶」'),
          expect.stringContaining('「牛肉麵」沒有「甜度」這個選項'),
        ]);
        expect(record.stopReason).toBe('sim_format_error');
        expect(guest.seen[2]).toContain('卡片上沒有「紅茶」');
      });

      it('blocks more picks than the choice takes', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[PICK 牛肉麵 > 辣度 > 大辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.invalidOutputs[0]!.error).toContain('最多只能選 1 個');
        expect(assistant.decisions).toEqual([]);
      });

      it('does not block a valid pick that is wrong for the goal', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 大辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.invalidOutputs).toEqual([]);
        expect(record.finalOwnCart).toEqual([
          expect.objectContaining({ optionIds: ['opt-spice-hot'] }),
        ]);
      });

      it('blocks a pick that comes without an accept, and an accept with nothing on screen', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[REJECT]',
          '不要了 [REJECT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.invalidOutputs[0]!.error).toContain('[ACCEPT]');
        expect(assistant.decisions).toEqual([
          { proposalId: 'p1', decision: 'reject' },
        ]);
      });

      it('blocks a card marker when no card is on screen', async () => {
        const guest = scriptedGuest(['[ACCEPT]', '你好']);
        const assistant = fakeAssistant([message('好的')]);

        const record = await run(goal(), guest, assistant, { stallTurns: 2 });

        expect(record.invalidOutputs[0]!.error).toContain(
          '沒有待你決定的提案卡片',
        );
        expect(assistant.decisions).toEqual([]);
        expect(assistant.sent[0]).toEqual({ message: '你好' });
      });

      it('stops with a card-specific detail when every attempt is invalid', async () => {
        const guest = scriptedGuest(['一碗牛肉麵', '[ACCEPT]']);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.stopReason).toBe('sim_format_error');
        expect(record.stopDetail).toContain('invalid card actions');
        expect(record.stopDetail).toContain('辣度');
        expect(record.stopDetail).not.toContain('empty');
        expect(record.invalidOutputs).toHaveLength(2);
        // Only the first message and its proposal were ever an assistant run.
        expect(record.assistantRuns).toBe(1);
        expect(assistant.decisions).toEqual([]);
      });

      it("records a refusal of a checked action as the runner's own error", async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
        ]);
        const assistant = fakeAssistant([noodleCard()], {
          decideError: new SimulatorDecisionRefused('choice must be answered'),
        });

        const record = await run(noodleGoal(), guest, assistant);

        expect(record.stopReason).toBe('error');
        expect(record.stopDetail).toContain('passed the check');
        expect(record.stopDetail).toContain('choice must be answered');
      });
    });
  });

  describe('the guest model trace', () => {
    it("records every turn's prompt and output, and the retry exchange", async () => {
      const guest = scriptedGuest(['  ', '一碗白飯', leave()]);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.simulatorTrace.map((turn) => turn.turnNumber)).toEqual([
        1, 2,
      ]);

      const [first, second] = record.simulatorTrace[0]!.calls;

      // The first try was empty; the retry carries that exchange.
      expect(first!.callNumber).toBe(1);
      expect(first!.messages.map((entry) => entry.role)).toEqual([
        'system',
        'human',
      ]);
      expect(first!.messages[0]!.content).toBe(record.brief);
      expect(first!.messages[1]!.content).toContain('你的購物車');
      expect(first!.output).toEqual({ role: 'ai', content: '  ' });
      expect(second!.callNumber).toBe(2);
      expect(second!.messages.map((entry) => entry.role)).toEqual([
        'system',
        'human',
        'ai',
        'human',
      ]);
      expect(second!.messages[3]!.content).toContain('沒有回任何內容');
      expect(second!.output).toEqual({ role: 'ai', content: '一碗白飯' });

      // Turn 2 saw the assistant's answer.
      expect(
        record.simulatorTrace[1]!.calls[0]!.messages[1]!.content,
      ).toContain('好的');
    });

    it('keeps the call whose provider failed, error included', async () => {
      const record = await run(
        goal(),
        scriptedGuest([{ hang: true }]),
        fakeAssistant([message('好的')]),
        { simulatorTimeoutMs: 20 },
      );

      expect(record.simulatorTrace[0]!.calls).toEqual([
        expect.objectContaining({ callNumber: 1, error: expect.any(String) }),
      ]);
    });
  });

  describe('option buttons', () => {
    it('presses a button when the reply is its exact text', async () => {
      const guest = scriptedGuest(['一杯紅茶', '半糖', leave()]);
      const assistant = fakeAssistant([
        sweetnessChoices([
          { id: 'c-full', label: '全糖' },
          { id: 'c-half', label: '半糖' },
        ]),
        message('好的'),
      ]);

      await run(goal(), guest, assistant);

      expect(assistant.sent[1]).toEqual({
        message: '半糖',
        answer: { promptId: 'prompt-1', optionId: 'c-half' },
      });
      expect(guest.seen[1]).toContain('[選項按鈕] 全糖 | 半糖');
    });

    it('sends any other reply as typed text', async () => {
      const guest = scriptedGuest(['一杯紅茶', '微糖好了', leave()]);
      const assistant = fakeAssistant([
        sweetnessChoices([{ id: 'c-full', label: '全糖' }]),
        message('好的'),
      ]);

      await run(goal(), guest, assistant);

      expect(assistant.sent[1]).toEqual({ message: '微糖好了' });
    });
  });

  describe('stopping', () => {
    const questions = (count: number) =>
      Array.from({ length: count }, (_, index) => `第 ${index} 個問題`);

    it('stops at the default budget of 30 assistant runs', async () => {
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(
        goal(),
        scriptedGuest(questions(40)),
        assistant,
        {
          stallTurns: 100,
        },
      );

      expect(record.stopReason).toBe('budget_exceeded');
      expect(record.assistantRuns).toBe(30);
      expect(assistant.sent).toHaveLength(30);
    });

    it('uses the goal budget over the run default', async () => {
      const record = await run(
        goal({ maxTurns: 3 }),
        scriptedGuest(questions(10)),
        fakeAssistant([message('好的')]),
      );

      expect(record.stopReason).toBe('budget_exceeded');
      expect(record.assistantRuns).toBe(3);
    });

    it('stops a conversation whose cart stops changing', async () => {
      const record = await run(
        goal(),
        scriptedGuest(['白飯有嗎']),
        fakeAssistant([message('請問要什麼？')]),
        { stallTurns: 3 },
      );

      expect(record.stopReason).toBe('stalled');
      expect(record.turns).toHaveLength(3);
    });

    it('retries an empty reply once and carries on', async () => {
      const guest = scriptedGuest(['  ', leave('好'), leave()]);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(record.invalidOutputs).toEqual([
        expect.objectContaining({ turnNumber: 1, attempt: 1, raw: '  ' }),
      ]);
      expect(guest.seen[1]).toContain('沒有回任何內容');
    });

    it('stops after two empty replies in a row', async () => {
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), scriptedGuest(['', ' ']), assistant);

      expect(record.stopReason).toBe('sim_format_error');
      expect(record.invalidOutputs).toHaveLength(2);
      expect(assistant.sent).toHaveLength(0);
    });

    it('stops when the guest model times out', async () => {
      const record = await run(
        goal(),
        scriptedGuest([{ hang: true }]),
        fakeAssistant([message('好的')]),
        { simulatorTimeoutMs: 20 },
      );

      expect(record.stopReason).toBe('timeout');
      expect(record.stopDetail).toContain('simulator');
    });

    it('stops when the assistant times out', async () => {
      const record = await run(
        goal(),
        scriptedGuest(['一碗白飯']),
        fakeAssistant(['hang']),
        { assistantTimeoutMs: 20 },
      );

      expect(record.stopReason).toBe('timeout');
      expect(record.stopDetail).toContain('assistant');
      expect(record.turns).toHaveLength(1);
    });

    it('reports a timeout even when the call fails on the abort first', async () => {
      const assistant = fakeAssistant([message('好的')]);
      // Not async: rejects in the same tick the deadline aborts the signal.
      assistant.send = (_input, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(new Error('request aborted')),
          );
        });

      const record = await run(goal(), scriptedGuest(['一碗白飯']), assistant, {
        assistantTimeoutMs: 20,
      });

      expect(record.stopReason).toBe('timeout');
    });

    it('stops when the assistant fails', async () => {
      const record = await run(
        goal(),
        scriptedGuest(['一碗白飯']),
        fakeAssistant([new Error('provider down')]),
      );

      expect(record.stopReason).toBe('assistant_error');
      expect(record.stopDetail).toBe('provider down');
    });

    it('stops as cancelled when aborted mid-conversation and keeps the turns so far', async () => {
      const controller = new AbortController();
      const guest = scriptedGuest(['一碗白飯', '再一碗']);

      const record = await run(
        goal(),
        guest,
        fakeAssistant([message('好的')]),
        {
          signal: controller.signal,
          onTurn: (turn) => {
            if (turn.turnNumber === 2) {
              controller.abort();
            }
          },
        },
      );

      expect(record.stopReason).toBe('cancelled');
      expect(record.turns).toHaveLength(2);
      expect(guest.calls()).toBe(2);
    });

    it('keeps the record when something outside an assistant call throws', async () => {
      const assistant = fakeAssistant([message('好的')]);
      let reads = 0;
      assistant.takeTrace = () => {
        reads += 1;

        if (reads === 2) {
          throw new Error('trace read exploded');
        }

        return [];
      };

      const record = await run(
        goal(),
        scriptedGuest(['一碗白飯', '再一碗']),
        assistant,
      );

      expect(record.stopReason).toBe('error');
      expect(record.stopDetail).toBe('trace read exploded');
      expect(record.turns.length).toBeGreaterThanOrEqual(1);
      expect(record.finalOwnCart).toEqual(expect.any(Array));
    });

    it('records such a throw as cancelled when the signal is aborted', async () => {
      const controller = new AbortController();
      const assistant = fakeAssistant([message('好的')]);
      let reads = 0;
      assistant.takeTrace = () => {
        reads += 1;

        if (reads === 2) {
          controller.abort();
          throw new Error('trace read exploded');
        }

        return [];
      };

      const record = await run(
        goal(),
        scriptedGuest(['一碗白飯', '再一碗']),
        assistant,
        { signal: controller.signal },
      );

      expect(record.stopReason).toBe('cancelled');
    });

    it('stops as cancelled when aborted during a call', async () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 20);

      const record = await run(
        goal(),
        scriptedGuest([{ hang: true }]),
        fakeAssistant([message('好的')]),
        { signal: controller.signal },
      );

      expect(record.stopReason).toBe('cancelled');
    });
  });

  describe('what the guest sees', () => {
    it('renders the same brief for the same seed, and varies it across seeds', async () => {
      const briefFor = async (seed: number) =>
        (
          await run(
            goal({ seed }),
            scriptedGuest([leave()]),
            fakeAssistant([message('好的')]),
          )
        ).brief;

      expect(await briefFor(7)).toBe(await briefFor(7));

      const briefs = new Set(
        await Promise.all(
          Array.from({ length: 10 }, (_, seed) => briefFor(seed)),
        ),
      );
      expect(briefs.size).toBeGreaterThan(1);
    });

    it('asks the guest for plain text, not a reply format', async () => {
      const guest = scriptedGuest([leave()]);

      const record = await run(goal(), guest, fakeAssistant([message('好的')]));

      expect(record.brief).toContain('[END]');
      expect(record.brief).not.toContain('JSON');
      expect(guest.seen[0]).not.toContain('JSON');
    });

    it.each(['zh-TW', 'en'] as const)(
      'explains the card markers in the %s brief',
      async (locale) => {
        const record = await run(
          goal({ locale }),
          scriptedGuest([leave()]),
          fakeAssistant([message('ok')]),
        );

        for (const marker of ['[ACCEPT]', '[REJECT]', '[PICK', '[END]']) {
          expect(record.brief).toContain(marker);
        }
      },
    );

    it('never shows the expected cart to the guest', async () => {
      const guest = scriptedGuest(['一杯奶茶', leave()]);
      const assistant = fakeAssistant([message('好的')]);

      await run(
        goal({
          steps: [
            {
              text: '點一杯奶茶',
              kind: 'order',
              expectedCart: [
                {
                  productId: 'prod-milk-tea',
                  quantity: 1,
                  optionIds: ['opt-topping-pudding'],
                },
              ],
            },
          ],
        }),
        guest,
        assistant,
      );

      expect(guest.seen.length).toBeGreaterThan(0);
      for (const prompt of guest.seen) {
        expect(prompt).not.toContain('布丁');
        expect(prompt).not.toContain('opt-');
      }
    });

    it('shows the guest its own cart by name', async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')], false),
      ]);

      await run(goal(), guest, assistant);

      expect(guest.seen[1]).toContain('- 白飯 x1');
      // The other guest's line is not the simulated guest's.
      expect(guest.seen[1]).not.toContain('牛肉麵');
    });

    it('calls the progress callback after every turn', async () => {
      const seenTurns: number[] = [];
      const guest = scriptedGuest(['白飯', '再一碗', leave()]);

      const record = await run(
        goal(),
        guest,
        fakeAssistant([message('好的')]),
        {
          onTurn: (turn) => seenTurns.push(turn.turnNumber),
        },
      );

      expect(seenTurns).toEqual([1, 2, 3]);
      expect(record.turns).toHaveLength(3);
    });
  });
});
