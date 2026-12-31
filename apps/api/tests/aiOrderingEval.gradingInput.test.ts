/**
 * How a recorded conversation reads in the grading prompt, and which stored
 * results stay comparable. No model is called.
 */

import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import { toAiOrderingEvalRunGradingDto } from '../src/models/aiOrderingEval/gradeMapper.js';
import { AI_ORDERING_EVAL_GRADING_MODEL } from '../src/modules/aiOrdering/evaluation/conversationGrading/model.js';
import { AI_ORDERING_EVAL_PROBLEM_TYPES as TYPES } from '../src/modules/aiOrdering/evaluation/conversationGrading/problemTypes.js';
import { buildGuestGradingInput } from '../src/modules/aiOrdering/evaluation/conversationGrading/prompt.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { AI_ORDERING_EVAL_GRADER_VERSION } from '../src/modules/aiOrdering/evaluation/versions.js';

import type { AiOrderingEvalModelGrade } from '../src/models/aiOrderingEval/model.js';
import type {
  SimulatorReply,
  SimulatorStopReason,
  SimulatorTurnEvent,
} from '../src/modules/aiOrdering/evaluation/simulator/types.js';

const RICE = 'prod-rice';

const guest = (reply: Partial<SimulatorReply>): SimulatorTurnEvent => ({
  type: 'simulator',
  raw: '',
  reply: { message: '', leaves: false, ...reply },
  attempts: 1,
  durationMs: 1,
});

const answered = (
  response: Extract<SimulatorTurnEvent, { type: 'assistant' }>['response'],
  message = '一碗白飯',
): SimulatorTurnEvent => ({
  type: 'assistant',
  message,
  response,
  durationMs: 1,
});

const render = (
  events: SimulatorTurnEvent[],
  stopReason: SimulatorStopReason = 'done',
) =>
  buildGuestGradingInput(
    {
      goal: goal(),
      turns: [{ turnNumber: 1, events, cartAfter: [] }],
      finalOwnCart: [],
      stopReason,
    },
    AI_ORDERING_MENU_FIXTURE,
  );

describe('the grading input', () => {
  it('lists a proposal card with its choices', () => {
    const input = render([
      answered({
        type: 'proposal',
        reply: '幫你準備好了',
        proposalId: 'p1',
        confirmationRequired: true,
        operations: [
          {
            type: 'add_item',
            operationId: 'op1',
            summary: '白飯 ×1',
            item: { productId: RICE, quantity: 1, modifierSelections: [] },
            choices: [
              {
                modifierId: 'spice',
                label: '辣度',
                isRequired: true,
                minSelect: 1,
                maxSelect: 1,
                selectedOptionIds: [],
                options: [
                  { optionId: 'mild', label: '小辣' },
                  { optionId: 'hot', label: '大辣' },
                ],
              },
            ],
          },
        ],
      } as never),
    ]);

    expect(input).toMatch(
      /助理：幫你準備好了\n提案卡（等顧客接受，尚未生效）：\n- 新增［P\d+ 白飯］：白飯 ×1\n {2}辣度（必選）：未選。選項：小辣、大辣/,
    );
  });

  it('lists an option question and a product list', () => {
    expect(
      render([
        answered({
          type: 'choices',
          reply: '要辣嗎',
          promptId: 'q1',
          question: '辣度',
          options: [
            { id: 'a', label: '小辣' },
            { id: 'b', label: '大辣' },
          ],
        } as never),
      ]),
    ).toContain('助理：要辣嗎\n選項題：辣度（小辣、大辣）');
    expect(
      render([
        answered({
          type: 'products',
          reply: '有這些',
          productIds: [RICE],
        } as never),
      ]),
    ).toMatch(/助理：有這些\n商品清單：P\d+ 白飯/);
  });

  it.each([
    ['accept', '顧客接受提案卡'],
    ['reject', '顧客拒絕提案卡'],
  ] as const)('says the guest chose %s on the card', (decision, line) => {
    const input = render([
      guest({ card: { decisions: [decision], picks: [] } as never }),
      {
        type: 'decision',
        proposalId: 'p1',
        decision,
        reply: '好了',
        durationMs: 1,
      },
    ]);

    expect(input).toContain(`${line}\n助理：好了`);
    expect(input).not.toContain('沒有完成');
  });

  it('says when an accept did not go through', () => {
    expect(
      render(
        [guest({ card: { decisions: ['accept'], picks: [] } as never })],
        'budget_exceeded',
      ),
    ).toContain('顧客要接受提案卡，但沒有完成');
  });

  it.each([
    ['an old record', undefined, false],
    ['a record whose text was to follow', true, true],
  ] as const)(
    'shows unsent text beside an accept only for %s that says so',
    (_, messageFollows, shown) => {
      const input = render(
        [
          guest({
            message: '再一杯',
            card: { decisions: ['accept'], picks: [] } as never,
          }),
          {
            type: 'decision',
            proposalId: 'p1',
            decision: 'accept',
            messageFollows,
            durationMs: 1,
          },
        ],
        'error',
      );

      expect(input.includes('顧客：再一杯\n（助理沒有回覆）')).toBe(shown);
    },
  );

  it('shows a sent text beside an accept after the accept', () => {
    const input = render([
      guest({
        message: '再一杯',
        card: { decisions: ['accept'], picks: [] } as never,
      }),
      {
        type: 'decision',
        proposalId: 'p1',
        decision: 'accept',
        messageFollows: true,
        durationMs: 1,
      },
      answered({ type: 'message', reply: '好的' } as never, '再一杯'),
    ]);

    expect(input).toContain('顧客接受提案卡\n顧客：再一杯\n助理：好的');
    expect(input).not.toContain('沒有回覆');
  });

  it('does not show text beside an accept that failed', () => {
    expect(
      render(
        [
          guest({
            message: '再一杯',
            card: { decisions: ['accept'], picks: [] } as never,
          }),
        ],
        'budget_exceeded',
      ),
    ).not.toContain('再一杯');
  });

  it('leaves out a message the turn limit kept from being sent', () => {
    const events = [guest({ message: '再一杯' })];

    expect(render(events, 'error')).toContain('顧客：再一杯\n（助理沒有回覆）');
    expect(render(events, 'budget_exceeded')).not.toContain('再一杯');
  });

  it('says the guest submitted, and not the text written beside it', () => {
    const input = render([
      guest({ message: '謝謝', leaves: true, submits: true }),
    ]);

    expect(input).toContain('顧客送出訂單');
    expect(input).not.toContain('謝謝');
    expect(input).not.toContain('停止');
  });

  it('keeps a conversation going where an old run made the ending wait', () => {
    const input = render([
      guest({ message: '沒了', leaves: true }),
      answered({ type: 'message', reply: '好的' }, '沒了'),
      { type: 'guard', kind: 'end_after_answer', detail: 'deferred' },
    ]);

    expect(input).toContain('顧客：沒了\n助理：好的');
    expect(input).not.toContain('顧客結束對話');
  });

  it.each([
    ['budget_exceeded', '對話超過回合上限，在這裡被停止。'],
    ['stalled', '對話因購物車多回合沒有變化而停止。'],
  ] as const)('says why a %s conversation stopped', (reason, line) => {
    expect(render([], reason)).toContain(line);
  });
});

describe('comparable results', () => {
  const notComparable = (overrides: Partial<AiOrderingEvalModelGrade>) =>
    toAiOrderingEvalRunGradingDto({}, [
      {
        status: 'finished',
        stopReason: 'done',
        turnCount: 1,
        grading: {
          latest: {
            guestValid: true,
            problems: [],
            model: AI_ORDERING_EVAL_GRADING_MODEL,
            standard: TYPES,
            splitGraders: true,
            graderVersion: AI_ORDERING_EVAL_GRADER_VERSION,
            gradedAt: new Date(),
            ...overrides,
          },
        },
      },
    ]).notComparable;

  it('is not for another model or another standard text', () => {
    expect(notComparable({})).toBe(false);
    expect(
      notComparable({ model: { provider: 'gemini', model: 'older' } }),
    ).toBe(true);
    expect(
      notComparable({
        standard: TYPES.map((type, index) =>
          index === 0 ? { ...type, text: '舊的說明' } : type,
        ),
      }),
    ).toBe(true);
  });

  it('is not for a result of the single grader', () => {
    expect(notComparable({ splitGraders: undefined })).toBe(true);
  });

  it('stays comparable when only the points changed', () => {
    expect(
      notComparable({
        standard: TYPES.map((type) =>
          'points' in type.deduction
            ? { ...type, deduction: { points: 1 } }
            : type,
        ),
      }),
    ).toBe(false);
  });
});
