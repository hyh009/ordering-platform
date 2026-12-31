import { describe, expect, it } from 'vitest';

import {
  addOp,
  cardAddOp,
  cardChoice,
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
import { parseSimulatorReply } from '../src/modules/aiOrdering/evaluation/simulator/output.js';
import { SIMULATOR_NOTES } from '../src/modules/aiOrdering/evaluation/simulator/view.js';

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

/** For the tests of what a card answered by picking says. */
const CLICK = { pickMode: 'click' } as const;

/** A turn's prompt, without the brief the fake saw before it. */
const turnPrompt = (seen: string) => seen.split('之前的對話：')[1]!;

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

    it.each([
      ['[SUBMIT]', true],
      ['[submit]', true],
      ['[END]', false],
      ['[end]', false],
      ['[END] [SUBMIT]', true],
    ])('ends at once on %s', async (marker, submits) => {
      const guest = scriptedGuest([marker, '不該再問']);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(guest.calls()).toBe(1);
      expect(record.turns).toHaveLength(1);
      expect(record.turns[0]!.events).toEqual([
        expect.objectContaining({
          type: 'simulator',
          reply: { message: '', leaves: true, submits },
        }),
      ]);
    });

    it.each(['[GIVEUP]', '[giveup] [SUBMIT]'])(
      'records a guest giving up with %s',
      async (marker) => {
        const guest = scriptedGuest([marker, '不該再問']);

        const record = await run(
          goal(),
          guest,
          fakeAssistant([message('好的')]),
        );

        expect(record.stopReason).toBe('gave_up');
        expect(guest.calls()).toBe(1);
        expect(record.turns[0]!.events).toEqual([
          expect.objectContaining({
            type: 'simulator',
            reply: {
              message: '',
              leaves: true,
              submits: false,
              givesUp: true,
            },
          }),
        ]);
      },
    );

    it.each(['[SUBMIT]', '[END]', '[GIVEUP]'])(
      'keeps text beside %s in the record and does not send it',
      async (marker) => {
        const raw = `不辣 ${marker}`;
        const assistant = fakeAssistant([message('好的')]);

        const record = await run(goal(), scriptedGuest([raw]), assistant);

        expect(assistant.sent).toEqual([]);
        expect(record.assistantRuns).toBe(0);
        expect(record.stopReason).toBe(
          marker === '[GIVEUP]' ? 'gave_up' : 'done',
        );
        expect(record.turns[0]!.events[0]).toMatchObject({
          raw,
          reply: { message: '不辣', leaves: true },
        });
      },
    );

    it.each(['[SUBMIT]', '[END]'])(
      'accepts the card first, then ends, on [ACCEPT] with %s',
      async (marker) => {
        const guest = scriptedGuest(['一碗白飯', `[ACCEPT] ${marker}`]);
        const assistant = fakeAssistant([
          proposal('p1', [addOp('op1', 'prod-rice')]),
        ]);

        const record = await run(riceGoal(), guest, assistant);

        expect(record.turns[1]!.events.map((event) => event.type)).toEqual([
          'simulator',
          'decision',
        ]);
        expect(assistant.decisions).toEqual([
          { proposalId: 'p1', decision: 'accept' },
        ]);
        expect(record.stopReason).toBe('done');
        expect(record.finalOwnCart).toHaveLength(1);
        expect(guest.calls()).toBe(2);
      },
    );

    it.each(['[SUBMIT]', '[END]'])(
      'ends without a retry when the card would not take [ACCEPT] beside %s',
      async (marker) => {
        const guest = scriptedGuest(['一碗牛肉麵', `[ACCEPT] ${marker}`]);
        const assistant = fakeAssistant([
          proposal('p1', [
            cardAddOp('op1', 'prod-beef-noodle', [spiceChoice()]),
          ]),
        ]);

        const record = await run(goal(), guest, assistant);

        expect(record.stopReason).toBe('done');
        expect(guest.calls()).toBe(2);
        expect(assistant.decisions).toEqual([]);
        expect(record.invalidOutputs).toEqual([
          expect.objectContaining({
            turnNumber: 2,
            attempt: 1,
            error: expect.stringContaining('辣度'),
          }),
        ]);
      },
    );

    it('ends without a retry on [ACCEPT] with no card waiting', async () => {
      const guest = scriptedGuest(['[ACCEPT] [SUBMIT]']);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(guest.calls()).toBe(1);
      expect(record.invalidOutputs).toEqual([
        expect.objectContaining({ turnNumber: 1, attempt: 1 }),
      ]);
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

      expect(turnPrompt(guest.seen[1]!)).toContain('[提案卡]');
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
      expect(guest.seen[2]).toContain('你: （接受了提案卡：加入 prod-rice');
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

    it('says in the history what each accepted card did', async () => {
      const guest = scriptedGuest([
        '一碗牛肉麵和一碗白飯',
        '[ACCEPT]',
        '不要了',
        '[ACCEPT]',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [
          {
            ...cardAddOp('op1', 'prod-beef-noodle', [
              spiceChoice(['opt-spice-mild']),
            ]),
            summary: '+ 牛肉麵 ×1 · 小辣',
            summaryWithoutChoices: '+ 牛肉麵 ×1',
          } as AiOrderingOperation,
          { ...addOp('op2', 'prod-rice'), summary: '+ 白飯 ×1' },
        ]),
        proposal('p2', [
          {
            type: 'remove_own_item',
            operationId: 'op3',
            itemId: 'item-unknown',
            summary: '− 白飯',
          } as AiOrderingOperation,
        ]),
      ]);

      await run(goal(), guest, assistant);

      expect(guest.seen[4]).toContain(
        '你: （接受了提案卡：加入 牛肉麵 ×1 · 小辣；加入 白飯 ×1）',
      );
      expect(guest.seen[4]).toContain('你: （接受了提案卡：移除 白飯）');
    });

    it('keeps only what was accepted of a settled card in the history', async () => {
      const guest = scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]);
      const card = proposal('p1', [addOp('op1', 'prod-rice')]);

      await run(riceGoal(), guest, fakeAssistant([card]));

      // Pending: the card sits under the reply and carries the items.
      expect(turnPrompt(guest.seen[1]!)).toContain(
        '此輪助理的回覆，接著你要扮演顧客回覆這則訊息：\n幫你準備好了\n[提案卡]\n- 白飯：prod-rice',
      );
      // Settled: the card is gone, and the accept line says what it was.
      const prompt = turnPrompt(guest.seen[2]!);
      expect(prompt).not.toContain('[提案卡]');
      expect(prompt).not.toContain('- 白飯：prod-rice');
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

      expect(guest.seen[1]).toContain('- 牛肉麵：prod-beef-noodle');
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

      expect(guest.seen[1]).toContain('- 把牛肉麵改辣\n');
      expect(record.invalidOutputs).toEqual([]);
      expect(assistant.decisions).toHaveLength(1);
    });

    it('sends text written beside an accept marker after the accept', async () => {
      const guest = scriptedGuest(['一碗白飯', '再一杯紅茶 [ACCEPT]', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('好的'),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(assistant.sent).toEqual([
        { message: '一碗白飯' },
        { message: '再一杯紅茶' },
      ]);
      expect(record.assistantRuns).toBe(3);
      expect(record.turns[1]!.events).toMatchObject([
        { type: 'simulator' },
        { type: 'decision', messageFollows: true },
        { type: 'assistant', message: '再一杯紅茶' },
      ]);
      // The guest reads both back, the press first.
      expect(guest.seen[2]).toMatch(
        /你: （接受了提案卡：[^\n]*\n你: 再一杯紅茶/,
      );
    });

    it('marks a text the budget left unsent', async () => {
      const guest = scriptedGuest(['一碗白飯', '再一杯紅茶 [ACCEPT]']);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(goal({ maxTurns: 2 }), guest, assistant);

      expect(record.stopReason).toBe('budget_exceeded');
      expect(assistant.sent).toHaveLength(1);
      expect(record.turns[1]!.events[1]).toMatchObject({
        type: 'decision',
        messageFollows: true,
      });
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

        await run(noodleGoal(), guest, fakeAssistant([noodleCard()]), CLICK);

        expect(guest.seen[1]).toContain(
          '辣度（必選，單選：不辣 | 小辣 | 大辣）：尚未選擇',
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

        await run(noodleGoal(), guest, fakeAssistant([card]), CLICK);

        expect(guest.seen[1]).toContain(
          '辣度（必選，單選：不辣 | 小辣 | 大辣）：小辣',
        );
      });

      it('lets the guest fill the choice and accept, sending ids to the port', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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
        expect(
          record.simulatorTrace[1]!.calls[1]!.messages.at(-1)!.content,
        ).toBe(
          [
            '你剛才按接受沒有成功，還缺：',
            '- 牛肉麵的辣度（可選：不辣、小辣、大辣）',
            '照這個格式重回，把「你要的」換成上面的選項：',
            '[ACCEPT]',
            '[PICK 牛肉麵 > 辣度 > 你要的]',
          ].join('\n'),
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

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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

      it('keeps the other problems, and asks again for every choice open on the card', async () => {
        const size = cardChoice('mod-size', '份量', [
          { optionId: 'opt-size-small', label: '小' },
          { optionId: 'opt-size-large', label: '大' },
        ]);
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 份量 > 大]\n[PICK 牛肉麵 > 辣度 > 你要的]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([
          proposal('p1', [
            cardAddOp('op1', 'prod-beef-noodle', [spiceChoice(), size]),
          ]),
        ]);

        const record = await run(noodleGoal(), guest, assistant, CLICK);

        expect(
          record.simulatorTrace[1]!.calls[1]!.messages.at(-1)!.content,
        ).toBe(
          [
            '你剛才按接受沒有成功：「牛肉麵」的「辣度」沒有「你要的」可選。',
            '還缺：',
            '- 牛肉麵的辣度（可選：不辣、小辣、大辣）',
            '- 牛肉麵的份量（可選：小、大）',
            '照這個格式重回，把「你要的」換成上面的選項：',
            '[ACCEPT]',
            '[PICK 牛肉麵 > 辣度 > 你要的]',
            '[PICK 牛肉麵 > 份量 > 你要的]',
          ].join('\n'),
        );
      });

      it('blocks a pick of an item or choice that is not on the card', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 紅茶 > 辣度 > 小辣]\n[ACCEPT]',
          '[PICK 牛肉麵 > 甜度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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

        const record = await run(noodleGoal(), guest, assistant, CLICK);

        expect(record.invalidOutputs).toEqual([]);
        expect(record.finalOwnCart).toEqual([
          expect.objectContaining({ optionIds: ['opt-spice-hot'] }),
        ]);
      });

      it('blocks a pick that comes without an accept', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant, CLICK);

        expect(record.invalidOutputs[0]!.error).toContain(
          '要指定選項，要和 [ACCEPT] 一起回',
        );
        expect(assistant.decisions).toHaveLength(1);
      });

      it('blocks a card marker when no card is on screen', async () => {
        const guest = scriptedGuest(['[ACCEPT]', '你好', leave()]);
        const assistant = fakeAssistant([message('好的')]);

        const record = await run(goal(), guest, assistant);

        expect(record.invalidOutputs[0]!.error).toContain(
          '現在沒有提案卡，直接打一則訊息就好',
        );
        // The retry says what to do, without naming a marker.
        const retry =
          record.simulatorTrace[0]!.calls[1]!.messages.at(-1)!.content;
        expect(retry).toContain('直接打一則訊息就好');
        expect(retry).not.toContain('[ACCEPT]');
        expect(retry).not.toContain('[PICK');
        expect(assistant.decisions).toEqual([]);
        expect(assistant.sent[0]).toEqual({ message: '你好' });
      });

      it('stops with a card-specific detail when every attempt is invalid', async () => {
        const guest = scriptedGuest(['一碗牛肉麵', '[ACCEPT]']);
        const assistant = fakeAssistant([noodleCard()]);

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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

        const record = await run(noodleGoal(), guest, assistant, CLICK);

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
      expect(first!.messages[1]!.content).toContain('目前的購物車');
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

    it("sends the goal's seed with every call", async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const seeds: (number | undefined)[] = [];
      const model: typeof guest.model = {
        invoke: (messages, options) => {
          seeds.push(options?.seed);

          return guest.model.invoke(messages, options);
        },
      };

      await run(
        goal({ seed: 4321 }),
        { ...guest, model },
        fakeAssistant([message('好的')]),
      );

      expect(seeds).toEqual([4321, 4321]);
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

  describe('token usage', () => {
    const used = (content: string, inputTokens: number) => ({
      content,
      usage: { inputTokens, outputTokens: 1 },
    });

    const modelCall = (inputTokens?: number) => ({
      callNumber: 1,
      toolNames: [],
      messages: [],
      ...(inputTokens === undefined
        ? { error: 'provider down' }
        : { usage: { inputTokens, outputTokens: 2 } }),
    });

    it('counts every guest call, the retry after an invalid reply included', async () => {
      const record = await run(
        goal(),
        scriptedGuest([used('  ', 10), used(leave(), 20)]),
        fakeAssistant([message('好的')]),
      );

      expect(record.usage).toEqual({
        simulator: {
          calls: 2,
          callsWithoutUsage: 0,
          inputTokens: 30,
          outputTokens: 2,
        },
      });
      expect(record.simulatorTrace[0]!.calls.map((call) => call.usage)).toEqual(
        [
          { inputTokens: 10, outputTokens: 1 },
          { inputTokens: 20, outputTokens: 1 },
        ],
      );
    });

    it('counts a timed-out guest call as a call without usage', async () => {
      const record = await run(
        goal(),
        scriptedGuest([used('一碗白飯', 10), { hang: true }]),
        fakeAssistant([message('好的')]),
        { simulatorTimeoutMs: 20 },
      );

      expect(record.stopReason).toBe('timeout');
      expect(record.usage.simulator).toEqual({
        calls: 2,
        callsWithoutUsage: 1,
        inputTokens: 10,
        outputTokens: 1,
      });
    });

    it('totals the assistant calls, a failed one counted without usage', async () => {
      const assistant = fakeAssistant([
        message('好的'),
        new Error('provider down'),
      ]);
      const taken = [[modelCall(100), modelCall(200)], [modelCall()]];
      assistant.takeTrace = () => taken.shift() ?? [];

      const record = await run(
        goal(),
        scriptedGuest(['一碗白飯', '再一碗']),
        assistant,
      );

      expect(record.stopReason).toBe('assistant_error');
      expect(record.usage.assistant).toEqual({
        calls: 3,
        callsWithoutUsage: 1,
        inputTokens: 300,
        outputTokens: 4,
      });
      expect(record.usage.simulator).toEqual({
        calls: 2,
        callsWithoutUsage: 2,
        inputTokens: 0,
        outputTokens: 0,
      });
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
      const prompt = turnPrompt(guest.seen[1]!);
      expect(prompt).toContain('[選項題] 要什麼甜度？\n    全糖 | 半糖');
      // Waiting, so not also written as a past record.
      expect(prompt).not.toContain('（問了：');
      // Answered: only a plain record is left.
      const later = turnPrompt(guest.seen[2]!);
      expect(later).toContain('（問了：要什麼甜度？ 選項：全糖 | 半糖）');
      expect(later).not.toContain('[選項題]');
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

      const record = await run(goal(), scriptedGuest(questions(40)), assistant);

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

    it('lets a conversation go on while the cart does not change', async () => {
      const record = await run(
        goal(),
        scriptedGuest([...questions(10), leave()]),
        fakeAssistant([message('好的')]),
      );

      expect(record.stopReason).toBe('done');
      expect(record.assistantRuns).toBe(10);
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

        for (const marker of ['[ACCEPT]', '[SUBMIT]', '[END]']) {
          expect(record.brief).toContain(marker);
        }
        expect(record.brief).not.toContain('[REJECT]');
      },
    );

    const closingLine = (prompt: string) => prompt.split('\n').at(-1);

    it('ends each prompt with what the last reply is waiting for', async () => {
      const guest = scriptedGuest([
        '一碗白飯',
        '白飯不用了，來杯奶茶',
        '半糖',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        sweetnessChoices([{ id: 'c-half', label: '半糖' }]),
        message('好的'),
      ]);

      await run(goal(), guest, assistant);

      expect(closingLine(guest.seen[0]!)).toBe('請說第一句話。');
      expect(turnPrompt(guest.seen[0]!)).toContain('（還沒開始）');
      // A card with nothing left to choose asks for no pick.
      expect(guest.seen[1]!.split('\n').slice(-3)).toEqual([
        '助理剛給你一張提案卡。下面選一種回：',
        '1. 照卡片買：回 [ACCEPT]',
        '2. 不按接受：打字說你要什麼',
      ]);
      expect(closingLine(guest.seen[2]!)).toBe(
        '助理剛問你一個選項題：照其中一個選項的字回，或直接打字。',
      );
      // Plain text needs no hint: the prompt ends with the reply itself.
      expect(closingLine(guest.seen[3]!)).toBe('好的');
    });

    it.each(['zh-TW', 'en'] as const)(
      'names both ending markers for every goal in %s',
      async (locale) => {
        for (const endType of [
          'complete',
          'abandon',
          'question',
          'sold_out',
        ] as const) {
          const record = await run(
            goal({ locale, endType }),
            scriptedGuest(['[END]']),
            fakeAssistant([message('ok')]),
          );

          expect(record.brief).toContain('[SUBMIT]');
          expect(record.brief).toContain('[END]');
        }
      },
    );

    it.each(['zh-TW', 'en'] as const)(
      'names no ending marker in the %s empty-reply notes',
      (locale) => {
        const { retry, retryWithCard } = SIMULATOR_NOTES[locale];

        expect(`${retry}${retryWithCard}`).not.toMatch(/\[(END|SUBMIT)\]/);
      },
    );

    describe('how the card says to choose options', () => {
      const card = (proposalId: string, selected: string[] = []) =>
        proposal(proposalId, [
          cardAddOp('op1', 'prod-beef-noodle', [spiceChoice(selected)]),
        ]);
      const lastOf = (prompt: string, lines: number) =>
        prompt.split('\n').slice(-lines).join('\n');
      const TALK_OPEN =
        '助理剛給你一張提案卡，還有必選的選項沒選。打字說你要什麼，選項也直接跟助理說，讓它更新提案卡。';
      const CLICK_OPEN = [
        '助理剛給你一張提案卡，還有必選的選項沒選。下面選一種回：',
        '1. 要買：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
        '2. 不按接受：打字說你要什麼',
      ].join('\n');

      it.each([
        ['click', [], CLICK_OPEN],
        ['talk', [], TALK_OPEN],
        [
          'click',
          ['opt-spice-mild'],
          [
            '助理剛給你一張提案卡。下面選一種回：',
            '1. 照卡片買：回 [ACCEPT]',
            '2. 卡片上有想加或想換的選項：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
            '3. 不按接受：打字說你要什麼',
          ].join('\n'),
        ],
        [
          'talk',
          ['opt-spice-mild'],
          [
            '助理剛給你一張提案卡。下面選一種回：',
            '1. 照卡片買：回 [ACCEPT]',
            '2. 不按接受：打字說你要什麼，也可以直接跟助理說選項要什麼，讓它直接更新提案卡',
          ].join('\n'),
        ],
        [
          'alternate',
          ['opt-spice-mild'],
          [
            '2. 卡片上有想加或想換的選項：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
            '3. 不按接受：打字說你要什麼，也可以直接跟助理說選項要什麼，讓它直接更新提案卡',
          ].join('\n'),
        ],
      ] as const)(
        'in %s mode, with %j filled in',
        async (pickMode, selected, text) => {
          const guest = scriptedGuest(['一碗牛肉麵', leave()]);
          const assistant = fakeAssistant([card('p1', [...selected])]);

          await run(goal(), guest, assistant, { pickMode });

          expect(lastOf(guest.seen[1]!, text.split('\n').length)).toBe(text);
        },
      );

      it('takes turns over cards with an open choice, keeping each card its own', async () => {
        // Four cards; the second is shown twice, after a blocked accept.
        const replies = ['一', '二', '[ACCEPT]', '三', '四', leave()];
        const cards = () =>
          fakeAssistant([card('p1'), card('p2'), card('p3'), card('p4')]);
        const styles = async (goalId: string) => {
          const guest = scriptedGuest(replies);

          await run(goal({ id: goalId }), guest, cards());

          return guest.seen
            .slice(1)
            .map((prompt) =>
              prompt.split('\n---\n')[1]!.endsWith(TALK_OPEN)
                ? 'talk'
                : 'click',
            );
        };

        const seen = await styles('goal-a');
        const [first, second] = [seen[0]!, seen[1]!];

        expect(first).not.toBe(second);
        // The retry reads the same prompt: p2 keeps its style, p3 takes a turn.
        expect(seen).toEqual([first, second, second, first, second]);
        expect(await styles('goal-a')).toEqual(seen);

        const starts = await Promise.all(
          ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(
            async (id) => (await styles(`goal-${id}`))[0],
          ),
        );
        expect(new Set(starts)).toEqual(new Set(['click', 'talk']));
      });

      it('asks a talking guest that accepted anyway to type the choice', async () => {
        const guest = scriptedGuest(['一碗牛肉麵', '[ACCEPT]', leave()]);
        const assistant = fakeAssistant([card('p1')]);

        const record = await run(goal(), guest, assistant, {
          pickMode: 'talk',
        });

        expect(
          record.simulatorTrace[1]!.calls[1]!.messages.at(-1)!.content,
        ).toBe(
          [
            '你剛才按接受沒有成功，還缺：',
            '- 牛肉麵的辣度（可選：不辣、小辣、大辣）',
            '打字告訴助理你要哪個，這次不要寫 [ACCEPT]。等助理給你填好選項的新提案卡，再寫 [ACCEPT]。',
          ].join('\n'),
        );
      });

      it('sends what a talking guest typed beside an early accept, and drops the accept', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '辣度：小辣\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([card('p1'), message('好的')]);

        const record = await run(goal(), guest, assistant, {
          pickMode: 'talk',
        });

        expect(assistant.sent).toEqual([
          { message: '一碗牛肉麵' },
          { message: '辣度：小辣' },
        ]);
        expect(record.invalidOutputs).toEqual([]);
        expect(record.turns[1]!.events.map((event) => event.type)).toEqual([
          'simulator',
          'assistant',
        ]);
      });

      it('takes a pick that fills the card, even from a talking guest', async () => {
        const guest = scriptedGuest([
          '一碗牛肉麵',
          '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
          leave(),
        ]);
        const assistant = fakeAssistant([card('p1')]);

        const record = await run(goal(), guest, assistant, {
          pickMode: 'talk',
        });

        expect(record.invalidOutputs).toEqual([]);
        expect(assistant.decisions).toHaveLength(1);
      });
    });

    it('says of each card choice whether it must be made and how many it takes', async () => {
      const guest = scriptedGuest(['一碗牛肉麵', leave()]);
      const toppings = cardChoice(
        'mod-topping',
        '加料',
        [
          { optionId: 'opt-topping-pearl', label: '珍珠' },
          { optionId: 'opt-topping-pudding', label: '布丁' },
        ],
        [],
        { minSelect: 0, maxSelect: 2 },
      );
      const assistant = fakeAssistant([
        proposal('p1', [
          cardAddOp('op1', 'prod-beef-noodle', [spiceChoice(), toppings]),
        ]),
      ]);

      await run(goal(), guest, assistant);

      expect(turnPrompt(guest.seen[1]!)).toContain(
        '加料（選填，多選，最多 2 個：珍珠 | 布丁）：沒有選',
      );
    });

    it.each(['zh-TW', 'en'] as const)(
      'teaches no pick marker in any %s text when the card has no choices',
      async (locale) => {
        const guest = scriptedGuest(['rice', leave()]);
        const assistant = fakeAssistant([
          proposal('p1', [addOp('op1', 'prod-rice')]),
        ]);

        await run(goal({ locale }), guest, assistant);

        expect(guest.seen.join('\n')).not.toContain('[PICK');
      },
    );

    it('lists products under the reply, then keeps a plain record', async () => {
      const guest = scriptedGuest(['有什麼喝的', '紅茶', leave()]);
      const assistant = fakeAssistant([
        {
          type: 'products',
          reply: '有這些',
          productIds: ['prod-milk-tea', 'prod-black-tea'],
        },
        message('好的'),
      ]);

      await run(goal(), guest, assistant);

      const now = turnPrompt(guest.seen[1]!);
      expect(now).toContain(
        '此輪助理的回覆，接著你要扮演顧客回覆這則訊息：\n有這些\n[商品清單] ',
      );
      // The reply being answered is not in the history as well.
      expect(now).not.toContain('助理: 有這些');
      const later = turnPrompt(guest.seen[2]!);
      expect(later).toContain('助理: 有這些\n（列了商品：');
      expect(later).toContain(
        '此輪助理的回覆，接著你要扮演顧客回覆這則訊息：\n好的',
      );
      expect(later).toContain('（列了商品：');
      expect(later).not.toContain('[商品清單]');
    });

    it('shows an added item as its name and quantity', async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [
          { ...addOp('op1', 'prod-rice'), summary: '+ 白飯 ×1' },
        ]),
      ]);

      await run(goal(), guest, assistant);

      expect(turnPrompt(guest.seen[1]!)).toContain('[提案卡]\n- 白飯 ×1\n');
    });

    it('names no card marker in a prompt without a card, even after accepting one', async () => {
      const guest = scriptedGuest([
        '一碗牛肉麵',
        '[PICK 牛肉麵 > 辣度 > 小辣]\n[ACCEPT]',
        leave(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [cardAddOp('op1', 'prod-beef-noodle', [spiceChoice()])]),
      ]);

      const record = await run(goal(), guest, assistant);
      const prompts = record.simulatorTrace.map(
        (turn) => turn.calls[0]!.messages[1]!.content,
      );

      for (const prompt of [prompts[0]!, prompts[2]!]) {
        expect(prompt).not.toContain('[ACCEPT]');
        expect(prompt).not.toContain('[PICK');
      }
      expect(prompts[2]).toContain(
        '你: （接受了提案卡：加入 prod-beef-noodle x1 · 小辣）',
      );
    });

    it('points at the card in the empty-reply note while one waits', async () => {
      const guest = scriptedGuest(['一碗白飯', ' ', '[ACCEPT]', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      await run(goal(), guest, assistant);

      expect(guest.seen[2]).toContain('請照上面的提案卡回覆');
    });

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

    describe('the difference from the goal', () => {
      const HEADER = '目前的購物車離目標還差：';
      const expectedCart = [
        { productId: 'prod-rice', quantity: 2 },
        {
          productId: 'prod-beef-noodle',
          quantity: 1,
          optionIds: ['opt-spice-mild'],
        },
      ];
      const sampled = (overrides: Partial<SimulatorGoal> = {}) =>
        goal({
          source: 'sampled',
          steps: [{ text: '點餐', kind: 'order', expectedCart }],
          ...overrides,
        });

      const promptsFor = async (
        goalInput: SimulatorGoal,
        operations: AiOrderingOperation[],
      ) => {
        const guest = scriptedGuest(['點餐', leave()]);

        await run(
          goalInput,
          guest,
          fakeAssistant([proposal('p1', operations, false)]),
        );

        return guest.seen.map(turnPrompt);
      };

      it('follows the cart, turn by turn', async () => {
        const [before, after] = await promptsFor(sampled(), [
          addOp('op1', 'prod-rice'),
          addOp('op2', 'prod-fried-chicken'),
        ]);

        expect(before).toContain(
          `（空的）\n\n${HEADER}\n- 還沒加：白飯 x2\n- 還沒加：牛肉麵 x1\n\n`,
        );
        expect(after).toContain(
          `${HEADER}\n- 數量不對：白飯 要 2，現在 1\n- 還沒加：牛肉麵 x1\n- 不該有的：香雞排 x1\n\n現在是第 2 輪。\n此輪助理的回覆，接著你要扮演顧客回覆這則訊息：`,
        );
      });

      it('says which option is wrong', async () => {
        const [, after] = await promptsFor(sampled(), [
          addOp('op1', 'prod-rice', [], 2),
          addOp('op2', 'prod-beef-noodle', ['opt-spice-none']),
        ]);

        expect(after).toContain(
          `${HEADER}\n- 選項不對：牛肉麵 的 辣度 要 小辣，現在 不辣\n\n`,
        );
      });

      it('tells two lines of one product apart by their options', async () => {
        const tea = (sugar: string) => ({
          productId: 'prod-black-tea',
          quantity: 1,
          optionIds: ['opt-ice-normal', sugar],
        });
        const [before] = await promptsFor(
          sampled({
            steps: [
              {
                text: '點兩杯紅茶',
                kind: 'order',
                expectedCart: [tea('opt-sugar-half'), tea('opt-sugar-free')],
              },
            ],
          }),
          [],
        );

        expect(before).toContain('- 還沒加：紅茶（正常冰、半糖） x1');
        expect(before).toContain('- 還沒加：紅茶（正常冰、無糖） x1');
      });

      it('says when nothing differs', async () => {
        const [, after] = await promptsFor(sampled(), [
          addOp('op1', 'prod-rice', [], 2),
          addOp('op2', 'prod-beef-noodle', ['opt-spice-mild']),
        ]);

        expect(after).toContain(`${HEADER}\n（沒有，都對了）\n\n`);
      });

      it('is written in the goal language', async () => {
        const guest = scriptedGuest([leave()]);

        await run(
          sampled({ locale: 'en' }),
          guest,
          fakeAssistant([message('ok')]),
        );

        expect(guest.seen[0]).toContain(
          'How the current cart still differs from your goal:\n- not added yet: Steamed rice x2\n- not added yet: Beef noodle soup x1\n\n',
        );
      });

      const step = { text: '點餐', kind: 'order' as const, expectedCart };

      it.each([
        ['a pinned goal', { source: 'pinned' as const }],
        ['a sold-out goal', { endType: 'sold_out' as const }],
        ['an abandoning goal', { endType: 'abandon' as const }],
        ['a question goal', { endType: 'question' as const }],
        [
          'a goal with no known cart',
          { steps: [{ text: '點餐', kind: 'order' as const }] },
        ],
      ])('is absent for %s', async (_name, overrides) => {
        const prompts = await promptsFor(sampled(overrides), [
          addOp('op1', 'prod-rice'),
        ]);

        expect(prompts).toHaveLength(2);
        expect(prompts.join('\n')).not.toContain(HEADER);
      });

      it('is headed the same when there is a step along the way', async () => {
        const [before] = await promptsFor(
          sampled({ steps: [step, { ...step, kind: 'landmine' }] }),
          [],
        );

        expect(before).toContain(
          `${HEADER}\n- 還沒加：白飯 x2\n- 還沒加：牛肉麵 x1\n\n`,
        );
      });
    });

    describe("the guest's notes", () => {
      // The number is the task's own in the list of steps.
      const NOTE_LINE = '- 第 2 項的一次性任務做到一半時，在回覆最後加一行筆記';
      const landmineGoal = (overrides: Partial<SimulatorGoal> = {}) =>
        goal({
          steps: [
            { text: '點一碗白飯', kind: 'order', expectedCart: riceExpected },
            {
              text: '再加一份，然後請助理少一份',
              kind: 'landmine',
              expectedCart: riceExpected,
            },
          ],
          ...overrides,
        });

      it('is taught only for a goal with a step along the way', async () => {
        const briefFor = async (goalInput: SimulatorGoal) =>
          (
            await run(
              goalInput,
              scriptedGuest([leave()]),
              fakeAssistant([message('好的')]),
            )
          ).brief;

        for (const endType of ['complete', 'abandon'] as const) {
          expect(await briefFor(landmineGoal({ endType }))).toContain(
            NOTE_LINE,
          );
        }

        expect(await briefFor(riceGoal())).not.toContain('[NOTE]');
      });

      it('keeps every note under its turn, and never sends one', async () => {
        const guest = scriptedGuest([
          '再一碗白飯\n[NOTE] 已請助理再加一份',
          '有湯嗎',
          '少一碗\n[NOTE] 第 2 項做完了',
          leave(),
        ]);
        const assistant = fakeAssistant([
          message('好的'),
          message('沒有'),
          message('好的'),
        ]);

        const record = await run(landmineGoal(), guest, assistant);
        const [first, second, third, fourth] = guest.seen.map(turnPrompt);

        expect(first).toContain('\n\n你的筆記：\n（還沒有）');
        expect(second).toContain(
          '（空的）\n\n你的筆記：\n- 【第 1 輪】已請助理再加一份\n\n現在是第 2 輪。\n此輪助理的回覆，接著你要扮演顧客回覆這則訊息：',
        );
        expect(second).toContain('【第 1 輪】\n你: 再一碗白飯\n');
        // A turn without a note adds none, and a later note hides no earlier one.
        expect(third).toContain(
          '你的筆記：\n- 【第 1 輪】已請助理再加一份\n\n',
        );
        expect(fourth).toContain(
          '你的筆記：\n- 【第 1 輪】已請助理再加一份\n- 【第 3 輪】第 2 項做完了\n\n',
        );
        expect(assistant.sent).toEqual([
          { message: '再一碗白飯' },
          { message: '有湯嗎' },
          { message: '少一碗' },
        ]);
        expect(
          record.turns.map(({ events }) =>
            events[0]?.type === 'simulator' ? events[0].reply.notes : null,
          ),
        ).toEqual([
          ['已請助理再加一份'],
          undefined,
          ['第 2 項做完了'],
          undefined,
        ]);
      });

      it('does not keep the note of a reply that was asked again', async () => {
        const guest = scriptedGuest([
          '[NOTE] 沒送出的筆記',
          '一碗白飯',
          leave(),
        ]);

        await run(landmineGoal(), guest, fakeAssistant([message('好的')]));

        expect(turnPrompt(guest.seen.at(-1)!)).toContain(
          '你的筆記：\n（還沒有）',
        );
      });

      it('is taken out, and not shown back, for any other goal', async () => {
        const guest = scriptedGuest(['一碗白飯 [NOTE] 記一下', leave()]);
        const assistant = fakeAssistant([message('好的')]);

        await run(riceGoal(), guest, assistant);

        expect(assistant.sent).toEqual([{ message: '一碗白飯' }]);
        expect(turnPrompt(guest.seen[1]!)).not.toContain('筆記');
      });
    });

    describe('reading a note', () => {
      const read = (raw: string) => parseSimulatorReply(raw);

      it('is an empty reply when it is all there is', () => {
        expect(read('[NOTE] 已加')).toEqual({
          ok: false,
          error: 'empty reply',
        });
      });

      it.each([
        ['[ACCEPT]\n[NOTE] 已加', { leaves: false }],
        ['[SUBMIT]\n[note] 已加', { leaves: true, submits: true }],
      ])('is kept beside a marker: %s', (raw, expected) => {
        expect(read(raw)).toMatchObject({
          ok: true,
          reply: { message: '', notes: ['已加'], ...expected },
        });
      });

      it('takes a marker inside it as words', () => {
        const parsed = read('好 [NOTE] 之後回 [SUBMIT] [ACCEPT] [END]');

        expect(parsed).toEqual({
          ok: true,
          reply: {
            message: '好',
            leaves: false,
            notes: ['之後回 [SUBMIT] [ACCEPT] [END]'],
          },
        });
      });

      it('gives one note per line and skips empty ones', () => {
        expect(read('[NOTE] 一\n好\n[NOTE]\n[NOTE] 二')).toMatchObject({
          reply: { message: '好', notes: ['一', '二'] },
        });
      });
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
