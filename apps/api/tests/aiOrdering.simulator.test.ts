import { describe, expect, it } from 'vitest';

import {
  addOp,
  fakeAssistant,
  goal,
  leave,
  message,
  proposal,
  removeOp,
  scriptedGuest,
} from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { runSimulatedConversation } from '../src/modules/aiOrdering/evaluation/simulator/index.js';

import type { FakeAssistant } from './fixtures/aiOrderingSimulator.js';
import type {
  SimulatorGoal,
  SimulatorRunOptions,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { AiOrderingResponse } from '@repo/shared';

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

    it('decides a proposal answering the closing message before the guest can leave', async () => {
      const guest = scriptedGuest([leave('一碗白飯，就這樣'), leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(record.turns[1]!.events[0]).toMatchObject({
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
    it('accepts by code a proposal consistent with the expected cart', async () => {
      const guest = scriptedGuest(['一碗白飯', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(riceGoal(), guest, assistant);

      expect(record.turns[1]!.events[0]).toMatchObject({
        type: 'decision',
        decision: 'accept',
      });
      expect(guest.seen[1]).toContain('你選擇了「接受」');
      expect(record.stopReason).toBe('done');
    });

    it('treats a required option left unchosen as its default', async () => {
      const guest = scriptedGuest(['一杯紅茶', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [
          addOp('op1', 'prod-black-tea', ['opt-sugar-full', 'opt-ice-normal']),
        ]),
      ]);

      await run(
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
    });

    it('rejects by code a proposal carrying an unrequested topping and asks the guest what to change', async () => {
      const guest = scriptedGuest(['一杯奶茶半糖少冰', '不要加珍珠', leave()]);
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

    it('accepts a proposal covering several steps at once', async () => {
      const guest = scriptedGuest(['一碗白飯和一杯紅茶', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [
          addOp('op1', 'prod-rice'),
          addOp('op2', 'prod-black-tea', ['opt-sugar-full', 'opt-ice-normal']),
        ]),
      ]);

      await run(
        goal({
          steps: [
            { text: '點一碗白飯', kind: 'order', expectedCart: riceExpected },
            {
              text: '再點一杯紅茶',
              kind: 'order',
              expectedCart: [
                ...riceExpected,
                { productId: 'prod-black-tea', quantity: 1 },
              ],
            },
          ],
        }),
        guest,
        assistant,
      );

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
      ]);
    });

    it('accepts a removal a later step asks for', async () => {
      const guest = scriptedGuest(['一碗白飯', '算了不要了', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        proposal('p2', [removeOp('op2', 'item-1')]),
      ]);

      const record = await run(
        goal({
          endType: 'abandon',
          steps: [
            { text: '點一碗白飯', kind: 'order', expectedCart: riceExpected },
            { text: '全部取消', kind: 'end', expectedCart: [] },
          ],
        }),
        guest,
        assistant,
      );

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
        { proposalId: 'p2', decision: 'accept' },
      ]);
      expect(record.finalOwnCart).toEqual([]);
    });

    it('rejects any addition when the goal expects no cart', async () => {
      const guest = scriptedGuest(['白飯多少錢', leave()]);
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
      ]);

      const record = await run(
        goal({
          endType: 'question',
          steps: [{ text: '問白飯多少錢', kind: 'question' }],
        }),
        guest,
        assistant,
      );

      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'reject' },
      ]);
      expect(record.finalOwnCart).toEqual([]);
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

      const record = await run(goal(), scriptedGuest(questions(40)), assistant, {
        stallTurns: 100,
      });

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

      const record = await run(goal(), guest, fakeAssistant([message('好的')]), {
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
