import { describe, expect, it } from 'vitest';

import {
  addOp,
  done,
  fakeAssistant,
  goal,
  message,
  proposal,
  say,
  scriptedGuest,
} from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { runSimulatedConversation } from '../src/modules/aiOrdering/evaluation/simulator/index.js';

import type { FakeAssistant } from './fixtures/aiOrderingSimulator.js';
import type {
  SimulatorGoal,
  SimulatorRunOptions,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';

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

// ---------------------------------------------------------------------------

describe('AI ordering user simulator', () => {
  describe('ending', () => {
    it('stops on done and reports the final own cart', async () => {
      const guest = scriptedGuest([say('一碗白飯'), done()]);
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

    it('ends on done sent with a message only once the guest has seen the answer', async () => {
      const guest = scriptedGuest([done('謝謝，這樣就好'), done()]);
      const assistant = fakeAssistant([message('不客氣！')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(assistant.sent.map((entry) => entry.message)).toEqual([
        '謝謝，這樣就好',
      ]);
      expect(record.turns[0]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'assistant',
        'guard',
      ]);
      expect(guest.seen[1]).toContain('不客氣！');
      expect(guest.seen[1]).toContain('你剛才說要結束');
      expect(record.turns).toHaveLength(2);
    });

    it('carries on when the answer to a closing message needs more from the guest', async () => {
      const guest = scriptedGuest([
        done('一份香雞排，就這樣'),
        say('那換一碗白飯'),
        done(),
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

    it('refuses to end while a proposal is undecided', async () => {
      const guest = scriptedGuest([
        say('一碗白飯'),
        done(),
        say('', { proposalDecision: 'accept' }),
        done(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(record.turns[1]!.events).toContainEqual(
        expect.objectContaining({
          type: 'guard',
          kind: 'pending_proposal_blocks_end',
        }),
      );
      // The guest was told why on its next call.
      expect(guest.seen[2]).toContain('不能結束');
      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
      ]);
      expect(record.finalOwnCart).toHaveLength(1);
    });

    it('shows the guest a proposal answering its closing message before it can end', async () => {
      const guest = scriptedGuest([
        done('一碗白飯，就這樣'),
        say('', { proposalDecision: 'accept' }),
        done(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(record.turns[0]!.events.map((event) => event.type)).toEqual([
        'simulator',
        'assistant',
        'guard',
      ]);
      expect(guest.seen[1]).toContain('[提案]');
      expect(record.stopReason).toBe('done');
      expect(record.finalOwnCart).toHaveLength(1);
    });

    it('stops on give_up', async () => {
      const guest = scriptedGuest([
        say('有香雞排嗎'),
        say('', { status: 'give_up' }),
      ]);
      const assistant = fakeAssistant([message('香雞排賣完了')]);

      const record = await run(goal({ endType: 'sold_out' }), guest, assistant);

      expect(record.stopReason).toBe('give_up');
    });
  });

  describe('proposals', () => {
    it('accepts by code a proposal consistent with the expected cart', async () => {
      const guest = scriptedGuest([say('一碗白飯'), done()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(
        goal({
          steps: [
            { text: '點一碗白飯', kind: 'order', expectedCart: riceExpected },
          ],
        }),
        guest,
        assistant,
      );

      expect(record.turns[1]!.events[0]).toMatchObject({
        type: 'decision',
        decision: 'accept',
        decidedBy: 'code',
      });
      expect(guest.seen[1]).toContain('你按了「接受」');
      expect(record.stopReason).toBe('done');
    });

    it('treats a required option left unchosen as its default', async () => {
      const guest = scriptedGuest([say('一杯紅茶'), done()]);
      const assistant = fakeAssistant([
        proposal('p1', [
          addOp('op1', 'prod-black-tea', ['opt-sugar-full', 'opt-ice-normal']),
        ]),
      ]);

      const record = await run(
        goal({
          steps: [
            {
              text: '點一杯紅茶',
              kind: 'order',
              expectedCart: [{ productId: 'prod-black-tea', quantity: 1 }],
            },
          ],
        }),
        guest,
        assistant,
      );

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
      ]);
      expect(record.stopReason).toBe('done');
    });

    it('rejects by code a proposal carrying an unrequested topping and asks the guest what to change', async () => {
      const guest = scriptedGuest([
        say('一杯奶茶半糖少冰'),
        say('不要加珍珠'),
        done(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [
          addOp('op1', 'prod-milk-tea', [
            'opt-sugar-half',
            'opt-ice-less',
            'opt-topping-pearl',
          ]),
        ]),
        proposal('p2', [
          addOp('op2', 'prod-milk-tea', ['opt-sugar-half', 'opt-ice-less']),
        ]),
      ]);

      const record = await run(
        goal({
          steps: [
            {
              text: '點一杯珍珠奶茶，半糖少冰',
              kind: 'order',
              expectedCart: [
                {
                  productId: 'prod-milk-tea',
                  quantity: 1,
                  optionIds: ['opt-sugar-half', 'opt-ice-less'],
                },
              ],
            },
          ],
        }),
        guest,
        assistant,
      );

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'reject' },
        { proposalId: 'p2', decision: 'accept' },
      ]);
      expect(record.turns[1]!.events[0]).toMatchObject({
        decision: 'reject',
        decidedBy: 'code',
        reason: expect.stringContaining('珍珠'),
      });
      expect(guest.seen[1]).toContain('請跟助理說要怎麼改');
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({
          productId: 'prod-milk-tea',
          optionIds: ['opt-ice-less', 'opt-sugar-half'],
        }),
      ]);
    });

    it('lets the guest decide when the goal has no expected cart', async () => {
      const guest = scriptedGuest([
        say('一碗白飯'),
        say('', { proposalDecision: 'reject' }),
        say('算了不用', { status: 'done' }),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('好的'),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(record.turns[1]!.events).toContainEqual(
        expect.objectContaining({
          type: 'decision',
          decision: 'reject',
          decidedBy: 'simulator',
        }),
      );
      // A rejection without a message prompts the guest to say what to change.
      expect(guest.seen[2]).toContain('你拒絕了提案');
      expect(record.finalOwnCart).toEqual([]);
    });

    it('settles a proposal the guest types over as superseded', async () => {
      const guest = scriptedGuest([
        say('一碗白飯'),
        say('等等，我要兩碗', { proposalDecision: 'ignore' }),
        done(),
      ]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        proposal('p2', [addOp('op2', 'prod-rice', [], 2)], false),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(assistant.superseded).toEqual(['p1']);
      expect(record.turns[1]!.events).toContainEqual(
        expect.objectContaining({
          type: 'decision',
          proposalId: 'p1',
          decision: 'ignore',
        }),
      );
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({ productId: 'prod-rice', quantity: 2 }),
      ]);
    });
  });

  describe('stopping', () => {
    it('stops at the default budget of 30 assistant runs', async () => {
      const replies = Array.from({ length: 40 }, (_, index) =>
        say(`第 ${index} 個問題`, {
          requested: [{ action: 'ask', product: '白飯', quantity: index + 1 }],
        }),
      );
      const guest = scriptedGuest(replies);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('budget_exceeded');
      expect(record.assistantRuns).toBe(30);
      expect(assistant.sent).toHaveLength(30);
    });

    it('uses the goal budget over the run default', async () => {
      const replies = Array.from({ length: 10 }, (_, index) =>
        say(`問題 ${index}`, {
          requested: [{ action: 'ask', product: '白飯', quantity: index + 1 }],
        }),
      );
      const record = await run(
        goal({ maxTurns: 3 }),
        scriptedGuest(replies),
        fakeAssistant([message('好的')]),
      );

      expect(record.stopReason).toBe('budget_exceeded');
      expect(record.assistantRuns).toBe(3);
    });

    it('stops a conversation that stalls', async () => {
      const guest = scriptedGuest([
        say('白飯有嗎', { requested: [{ action: 'ask', product: '白飯' }] }),
      ]);
      const assistant = fakeAssistant([message('請問要什麼？')]);

      const record = await run(goal(), guest, assistant, { stallTurns: 3 });

      expect(record.stopReason).toBe('stalled');
      // Turn 1 is a new request; turns 2-4 repeat it without changing the cart.
      expect(record.turns).toHaveLength(4);
    });

    it('retries a malformed reply once and carries on', async () => {
      const guest = scriptedGuest(['not json at all', done('好'), done()]);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

      expect(record.stopReason).toBe('done');
      expect(record.invalidOutputs).toEqual([
        expect.objectContaining({
          turnNumber: 1,
          attempt: 1,
          raw: 'not json at all',
        }),
      ]);
      expect(guest.seen[1]).toContain('格式不對');
      // The retry shows the model what it wrote.
      expect(guest.seen[1]).toContain('not json at all');
    });

    it('stops after two malformed replies in a row', async () => {
      const guest = scriptedGuest([
        '{"message": 1}',
        '```json\n{"status": "maybe"}\n```',
      ]);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant);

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
        scriptedGuest([say('一碗白飯')]),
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

      const record = await run(
        goal(),
        scriptedGuest([say('一碗白飯')]),
        assistant,
        {
          assistantTimeoutMs: 20,
        },
      );

      expect(record.stopReason).toBe('timeout');
    });

    it('stops when the assistant fails', async () => {
      const record = await run(
        goal(),
        scriptedGuest([say('一碗白飯')]),
        fakeAssistant([new Error('provider down')]),
      );

      expect(record.stopReason).toBe('assistant_error');
      expect(record.stopDetail).toBe('provider down');
    });

    it('stops as cancelled when aborted mid-conversation and keeps the turns so far', async () => {
      const controller = new AbortController();
      const guest = scriptedGuest([
        say('一碗白飯', { requested: [{ action: 'add', product: '白飯' }] }),
        say('再一碗', {
          requested: [{ action: 'add', product: '白飯', quantity: 2 }],
        }),
      ]);
      const assistant = fakeAssistant([message('好的')]);

      const record = await run(goal(), guest, assistant, {
        signal: controller.signal,
        onTurn: (turn) => {
          if (turn.turnNumber === 2) {
            controller.abort();
          }
        },
      });

      expect(record.stopReason).toBe('cancelled');
      expect(record.turns).toHaveLength(2);
      expect(guest.calls()).toBe(2);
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

  describe('names and drift', () => {
    it('maps requested names to ids, short names included', async () => {
      const guest = scriptedGuest([
        say('奶茶半糖', {
          requested: [
            { action: 'add', product: '奶茶', quantity: 1, options: ['半糖'] },
          ],
        }),
        done(),
      ]);

      const record = await run(goal(), guest, fakeAssistant([message('好的')]));

      const event = record.turns[0]!.events[0];
      expect(event).toMatchObject({
        type: 'simulator',
        requested: [
          { productId: 'prod-milk-tea', optionIds: ['opt-sugar-half'] },
        ],
      });
      expect(record.driftEvents).toEqual([]);
    });

    it('records an unmapped product name as drift and carries on', async () => {
      const guest = scriptedGuest([
        say('一份鍋貼', { requested: [{ action: 'add', product: '鍋貼' }] }),
        done(),
      ]);

      const record = await run(
        goal(),
        guest,
        fakeAssistant([message('沒有鍋貼喔')]),
      );

      expect(record.driftEvents).toEqual([
        { turnNumber: 1, kind: 'unmapped_product', value: '鍋貼' },
      ]);
      expect(record.stopReason).toBe('done');
    });

    it('presses an offered button by its label', async () => {
      const guest = scriptedGuest([
        say('一杯紅茶'),
        say('', { selectedOption: '半糖' }),
        done(),
      ]);
      const assistant = fakeAssistant([
        {
          type: 'choices',
          reply: '甜度呢？',
          promptId: 'prompt-1',
          question: '要什麼甜度？',
          inputMode: 'single_choice',
          options: [
            { id: 'c-full', label: '全糖' },
            { id: 'c-half', label: '半糖' },
          ],
          allowFreeText: true,
        },
        message('好的'),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(assistant.sent[1]).toEqual({
        message: '半糖',
        answer: { promptId: 'prompt-1', optionId: 'c-half' },
      });
      expect(guest.seen[1]).toContain('[選項按鈕] 全糖 | 半糖');
      expect(record.driftEvents).toEqual([]);
    });

    it('records a label no button offered as drift and sends it as text', async () => {
      const guest = scriptedGuest([
        say('一杯紅茶'),
        say('', { selectedOption: '微糖' }),
        done(),
      ]);
      const assistant = fakeAssistant([
        {
          type: 'choices',
          reply: '甜度呢？',
          promptId: 'prompt-1',
          question: '要什麼甜度？',
          inputMode: 'single_choice',
          options: [{ id: 'c-full', label: '全糖' }],
          allowFreeText: true,
        },
        message('好的'),
      ]);

      const record = await run(goal(), guest, assistant);

      expect(record.driftEvents).toEqual([
        expect.objectContaining({
          turnNumber: 2,
          kind: 'unoffered_choice',
          value: '微糖',
        }),
      ]);
      expect(assistant.sent[1]).toEqual({ message: '微糖' });
    });
  });

  describe('what the guest sees', () => {
    it('renders the same brief for the same seed, and varies it across seeds', async () => {
      const briefFor = async (seed: number) =>
        (
          await run(
            goal({ seed }),
            scriptedGuest([done('好')]),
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

    it('never shows the expected cart to the guest', async () => {
      const guest = scriptedGuest([say('一杯奶茶'), done()]);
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
      const guest = scriptedGuest([say('一碗白飯'), done()]);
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
      const guest = scriptedGuest([
        say('白飯'),
        say('再一碗', { requested: [{ action: 'add' }] }),
        done(),
      ]);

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
