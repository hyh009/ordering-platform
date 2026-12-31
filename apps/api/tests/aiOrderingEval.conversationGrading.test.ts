/**
 * The arithmetic, prompt and answer reading of conversation grading. Pure: no
 * model is called.
 */

import {
  AI_ORDERING_EVAL_NO_PRODUCT,
  saveAiOrderingEvalGradeRequestSchema,
} from '@repo/shared';
import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import { createGradingModel } from '../src/modules/aiOrdering/evaluation/conversationGrading/model.js';
import { preprocessGradingAnswer } from '../src/modules/aiOrdering/evaluation/conversationGrading/preprocess.js';
import { AI_ORDERING_EVAL_PROBLEM_TYPES as TYPES } from '../src/modules/aiOrdering/evaluation/conversationGrading/problemTypes.js';
import {
  buildAssistantGradingInput,
  buildAssistantGradingInstructions,
  buildGuestGradingInput,
  buildGuestGradingInstructions,
} from '../src/modules/aiOrdering/evaluation/conversationGrading/prompt.js';
import {
  assistantResponseSchema,
  guestResponseSchema,
  parseAssistantResponse,
  parseGuestResponse,
} from '../src/modules/aiOrdering/evaluation/conversationGrading/response.js';
import {
  assistantScore,
  gradesAgree,
} from '../src/modules/aiOrdering/evaluation/conversationGrading/score.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { BUILT_IN_RULES } from '../src/modules/aiOrdering/evaluation/generator/builtIns.js';

import type { AiOrderingEvalProblem } from '../src/models/aiOrderingEval/model.js';
import type {
  SimulatorGoal,
  SimulatorGoalStep,
} from '../src/modules/aiOrdering/evaluation/simulator/types.js';

const problem = (
  type: string,
  overrides: Partial<AiOrderingEvalProblem> = {},
): AiOrderingEvalProblem => ({
  type,
  level: 'small',
  who: 'assistant',
  firstTurn: 1,
  lastTurn: 1,
  reason: '原因',
  subject: 'a',
  ...overrides,
});

describe('assistantScore', () => {
  it.each([
    ['going_in_circles', 3, 8, 20],
    ['wrong_action', 5, 10, 25],
    ['misleading_statement', 3, 8, 20],
    ['wording', 1, 3, 5],
  ])('takes off the points of %s by level', (type, small, medium, large) => {
    const lost = (['small', 'medium', 'large'] as const).map(
      (level) => 100 - assistantScore([problem(type, { level })], TYPES),
    );

    expect(lost).toEqual([small, medium, large]);
  });

  it('takes off a type with no levels once', () => {
    const { level: _level, ...forgot } = problem('forgets_role');
    void _level;

    expect(assistantScore([forgot, { ...forgot, subject: 'b' }], TYPES)).toBe(
      60,
    );
  });

  it('counts a repeat once at its worst level, per product', () => {
    const problems = [
      problem('wrong_action', { level: 'small' }),
      problem('wrong_action', { level: 'large' }),
      problem('wrong_action', { level: 'medium', subject: 'b' }),
    ];

    expect(assistantScore(problems, TYPES)).toBe(100 - 25 - 10);
  });

  it('costs the guest nothing and never goes below 0', () => {
    expect(
      assistantScore([problem('wrong_action', { who: 'guest' })], TYPES),
    ).toBe(100);
    expect(
      assistantScore(
        ['a', 'b', 'c', 'd', 'e'].map((subject) =>
          problem('wrong_action', { level: 'large', subject }),
        ),
        TYPES,
      ),
    ).toBe(0);
  });
});

describe('gradesAgree', () => {
  const result = (problems: AiOrderingEvalProblem[], guestValid = true) => ({
    guestValid,
    problems,
  });
  const base = result([problem('wrong_action')]);

  it('ignores turns, reasons and subjects', () => {
    const other = result([
      problem('wrong_action', {
        firstTurn: 3,
        lastTurn: 4,
        reason: '別的',
        subject: 'b',
      }),
    ]);

    expect(gradesAgree(base, other, TYPES)).toBe(true);
  });

  it.each([
    ['type', result([problem('wording')])],
    ['who', result([problem('wrong_action', { who: 'guest' })])],
    ['level', result([problem('wrong_action', { level: 'large' })])],
    ['validity', result([problem('wrong_action')], false)],
  ])('differs on %s', (_, other) => {
    expect(gradesAgree(base, other, TYPES)).toBe(false);
  });
});

describe('gradesAgree on a guest not graded', () => {
  const result = (guestValid?: boolean) => ({
    problems: [],
    ...(guestValid === undefined ? {} : { guestValid }),
  });

  it('compares the guest only where both say', () => {
    expect(gradesAgree(result(), result(false), TYPES)).toBe(true);
    expect(gradesAgree(result(true), result(), TYPES)).toBe(true);
    expect(gradesAgree(result(true), result(false), TYPES)).toBe(false);
  });
});

describe('preprocessGradingAnswer', () => {
  it.each([
    ['a code fence', '```json\n{"a": 1}\n```'],
    ['an extra opening brace', '{\n{"a": 1}'],
    ['both', '```\n{\n{"a": 1}\n```'],
  ])('removes %s', (_, text) => {
    expect(JSON.parse(preprocessGradingAnswer(text))).toEqual({ a: 1 });
  });

  it('keeps valid JSON as it was', () => {
    const value = {
      guestValid: true,
      problems: [{ reason: '{ { ``` }} 括號' }],
    };

    for (const text of [
      JSON.stringify(value),
      JSON.stringify(value, null, 2),
      ` \n${JSON.stringify(value)}\n `,
    ]) {
      expect(JSON.parse(preprocessGradingAnswer(text))).toEqual(value);
    }
  });
});

describe('the response schemas', () => {
  type ObjectSchema = {
    properties: Record<string, unknown>;
    required: string[];
    additionalProperties: boolean;
  };
  const objects = (codes: string[]) => {
    const root = assistantResponseSchema(TYPES, codes) as ObjectSchema;
    const item = (root.properties.problems as { items: ObjectSchema }).items;

    return { root, item };
  };

  it('requires every property and allows no other, as strict mode needs', () => {
    const { root, item } = objects(['P1', 'P2']);

    for (const schema of [root, item]) {
      expect(schema.required).toEqual(Object.keys(schema.properties));
      expect(schema.additionalProperties).toBe(false);
    }

    expect(item.required).toEqual([
      'type',
      'level',
      'firstTurn',
      'lastTurn',
      'product',
      'kind',
      'reason',
    ]);
    expect(item.properties.product).toEqual({
      anyOf: [{ type: 'string', enum: ['P1', 'P2'] }, { type: 'null' }],
    });
    expect(item.properties.kind).toEqual({
      anyOf: [{ type: 'string' }, { type: 'null' }],
    });
    expect(item.properties.level).toEqual({
      anyOf: [
        { type: 'string', enum: ['small', 'medium', 'large'] },
        { type: 'null' },
      ],
    });
  });

  it('allows only a null product for an empty menu', () => {
    expect(objects([]).item.properties.product).toEqual({ type: 'null' });
  });

  it('asks each grader only for its own fields', () => {
    expect(guestResponseSchema()).toMatchObject({
      required: ['guestCausedMismatch', 'guestIssues'],
      additionalProperties: false,
    });
    expect(assistantResponseSchema(TYPES, [])).toMatchObject({
      required: ['problems'],
    });
  });
});

describe('parseGuestResponse', () => {
  const issue = (step: number | null, reason = '第 2 回合沒改') => ({
    type: 'missed',
    step,
    reason,
  });
  const taskText = (text: string) => `點餐途中的一次性任務：${text}`;
  const changeOption = BUILT_IN_RULES.find((r) => r.id === 'change_option')!;
  const builtInText =
    changeOption.action.kind === 'instruction' ? changeOption.action.text : '';
  const taskGoal = (
    task: Partial<SimulatorGoalStep> = {},
    overrides: Partial<SimulatorGoal> = {},
  ) =>
    goal({
      source: 'sampled',
      rules: [],
      steps: [
        { text: '最後要買的是：白飯', kind: 'order' },
        { text: taskText('先問再點'), kind: 'landmine', ...task },
      ],
      ...overrides,
    });
  const read = (
    issues: unknown[],
    graded: SimulatorGoal = taskGoal(),
    guestValid = false,
  ) =>
    parseGuestResponse(
      JSON.stringify({
        guestCausedMismatch: !guestValid,
        guestIssues: issues,
      }),
      graded,
    );

  it('keeps the issues of a valid and of an invalid guest', () => {
    for (const guestValid of [true, false]) {
      expect(
        read(
          [{ type: 'poor', step: null, reason: '重複要求' }],
          taskGoal(),
          guestValid,
        ),
      ).toEqual({
        guestValid,
        guestIssues: [{ type: 'poor', step: null, reason: '重複要求' }],
      });
    }
  });

  it('attaches what kind of step each issue is about', () => {
    expect(read([issue(1)]).guestIssues).toEqual([
      { ...issue(1), stepKind: 'order' },
    ]);
  });

  it.each([0, 3, -1, 1.5])('reads step %s as no step', (step) => {
    expect(read([issue(step)]).guestIssues).toEqual([issue(null)]);
  });

  const taskRule = (graded: SimulatorGoal) =>
    read([issue(2)], graded).guestIssues?.[0]?.ruleName;

  it('names a one-off task by the rule its step records', () => {
    expect(
      taskRule(taskGoal({ ruleName: '自訂規則' }, { rules: ['Brief'] })),
    ).toBe('自訂規則');
  });

  it('knows a built-in task of an older goal by its text', () => {
    expect(taskRule(taskGoal({ text: taskText(builtInText) }))).toBe(
      'Change an option',
    );
  });

  it.each([
    ['its name', 'Change an option', 'Change an option'],
    ['its built-in id', 'change_option', 'Change an option'],
    ['a custom name', '先問價格', '先問價格'],
  ])('takes an older sampled goal’s first rule, by %s', (_, rule, expected) => {
    expect(taskRule(taskGoal({}, { rules: [rule, 'Brief'] }))).toBe(expected);
  });

  it.each([
    ['there is no rule', taskGoal()],
    [
      'the first rule is a custom id',
      taskGoal({}, { rules: ['0123456789abcdef01234567'] }),
    ],
    ['the first rule is not a task', taskGoal({}, { rules: ['1–2 items'] })],
    [
      'the goal was written by hand',
      taskGoal({}, { source: 'pinned', rules: ['先問價格'] }),
    ],
    [
      'the step is not in the generator’s wording',
      taskGoal({ text: '先問一下' }, { rules: ['qty_change'] }),
    ],
  ])('leaves the task unnamed when %s', (_, graded) => {
    const [stored] = read([issue(2)], graded).guestIssues!;

    expect(stored).toEqual({ ...issue(2), stepKind: 'landmine' });
  });

  it('cuts a long reason and refuses too many issues', () => {
    expect(
      read([issue(1, '長'.repeat(900))]).guestIssues![0]!.reason,
    ).toHaveLength(500);
    expect(() => read(Array.from({ length: 51 }, () => issue(1)))).toThrow();
  });

  it.each([
    'sorry',
    '{"guestIssues": []}',
    '{"guestCausedMismatch": false}',
    '{"guestCausedMismatch": false, "guestIssues": [{"type": "x", "step": null, "reason": "a"}]}',
  ])('refuses %s', (text) => {
    expect(() => parseGuestResponse(text, taskGoal())).toThrow();
  });
});

describe('parseAssistantResponse', () => {
  const products = new Map([['P1', 'prod-rice']]);
  const modelProblem = (type: string, overrides: object = {}) => {
    const { subject: _subject, who: _who, ...rest } = problem(type);
    void _subject;
    void _who;

    return { ...rest, product: 'P1', kind: null, ...overrides };
  };
  const answer = (overrides: object, type = 'wrong_action') =>
    JSON.stringify({ problems: [modelProblem(type, overrides)] });
  const parsed = (text: string) =>
    parseAssistantResponse(text, TYPES, products, 2)[0];

  it('puts every problem on the assistant', () => {
    expect(parsed(answer({ who: 'guest' }))?.who).toBe('assistant');
  });

  it('turns a product code into the product id', () => {
    expect(parsed(answer({}))?.subject).toBe('prod-rice');
  });

  it('reads a null product as no single product', () => {
    expect(parsed(answer({ product: null }))?.subject).toBe(
      AI_ORDERING_EVAL_NO_PRODUCT,
    );
  });

  it('takes the subject from the field the type uses', () => {
    expect(
      parsed(answer({ product: 'P9', kind: '價格', level: 'small' }, 'wording'))
        ?.subject,
    ).toBe('價格');
    expect(parsed(answer({ kind: '多餘' }))?.subject).toBe('prod-rice');
    expect(
      parsed(answer({ level: null, kind: '多餘' }, 'forgets_role')),
    ).not.toHaveProperty('subject');
  });

  it('reads real answers, extra opening brace or not', () => {
    for (const text of ['{\n{"problems": []}', '{"problems": []}']) {
      expect(parseAssistantResponse(text, TYPES, products, 2)).toEqual([]);
    }
  });

  it('cuts an over-long reason and name, so the admin can save them', () => {
    const problems = parseAssistantResponse(
      JSON.stringify({
        problems: [
          modelProblem('wording', {
            reason: '長'.repeat(900),
            kind: `${'名'.repeat(119)}😀`,
          }),
        ],
      }),
      TYPES,
      products,
      1,
    );

    expect(problems[0]?.reason).toHaveLength(500);
    expect(problems[0]?.subject).toBe('名'.repeat(119));
    expect(
      saveAiOrderingEvalGradeRequestSchema.safeParse({
        guestValid: true,
        problems,
      }).success,
    ).toBe(true);
  });

  it('refuses more problems than a result may hold', () => {
    const text = JSON.stringify({
      problems: Array.from({ length: 101 }, () => modelProblem('wrong_action')),
    });

    expect(() => parseAssistantResponse(text, TYPES, products, 1)).toThrow();
  });

  it.each([
    ['text that is not JSON', 'sorry'],
    ['a missing level', answer({ level: undefined })],
    ['an unknown type', answer({ type: 'rudeness' })],
    ['an unknown product', answer({ product: 'P9' })],
    ['a kind problem with no kind', answer({}, 'wording')],
    ['turns out of order', answer({ firstTurn: 2, lastTurn: 1 })],
    ['a turn past the conversation', answer({ firstTurn: 1, lastTurn: 3 })],
    ['a missing field', JSON.stringify({})],
  ])('refuses %s', (_, text) => {
    expect(() => parseAssistantResponse(text, TYPES, products, 2)).toThrow();
  });
});

describe('the grading prompt', () => {
  it('holds the standard and menu, then the conversation, and no points', () => {
    const priced = TYPES.map((type) => ({
      ...type,
      deduction:
        'points' in type.deduction
          ? { points: 7771 }
          : {
              levels: {
                small: { ...type.deduction.levels.small, points: 7772 },
                medium: { ...type.deduction.levels.medium, points: 7773 },
                large: { ...type.deduction.levels.large, points: 7774 },
              },
            },
    }));
    const instructions = buildAssistantGradingInstructions(
      AI_ORDERING_MENU_FIXTURE,
      priced,
    ).text;
    const input = buildAssistantGradingInput(
      {
        goal: goal(),
        turns: [
          {
            turnNumber: 1,
            events: [
              {
                type: 'assistant',
                message: '一碗白飯',
                response: { type: 'message', reply: '好的' },
                durationMs: 1,
              },
            ],
            cartAfter: [],
          },
        ],
        finalOwnCart: [],
        stopReason: 'done',
      },
      AI_ORDERING_MENU_FIXTURE,
    );

    expect(instructions).toContain('**忘記職責**');
    expect(instructions).toContain('## 菜單');
    expect(instructions).toContain('白飯');
    expect(input).toContain('顧客：一碗白飯\n助理：好的');
    expect(`${instructions}${input}`).not.toMatch(/777\d/);
  });

  const conversation = (stopReason: 'done' | 'budget_exceeded') => ({
    goal: goal(),
    turns: [{ turnNumber: 1, events: [], cartAfter: [] }],
    finalOwnCart: [],
    stopReason,
  });

  it('gives the goal to the guest grader only', () => {
    const instructions = buildGuestGradingInstructions();
    const input = buildGuestGradingInput(
      conversation('done'),
      AI_ORDERING_MENU_FIXTURE,
    );

    expect(instructions).toContain('是不是顧客造成的，不評斷助理。');
    expect(instructions).not.toContain('## 菜單');
    expect(instructions).not.toContain('## 評分標準');
    expect(instructions).not.toContain('算誤導性言論');
    expect(input).toContain('## 顧客的目標');
    expect(
      buildAssistantGradingInput(
        conversation('done'),
        AI_ORDERING_MENU_FIXTURE,
      ),
    ).toBe(input.slice(input.indexOf('## 對話')));
  });

  it('tells each grader its own thing about the turn limit', () => {
    const guestInput = buildGuestGradingInput(
      conversation('budget_exceeded'),
      AI_ORDERING_MENU_FIXTURE,
    );
    const assistantInput = buildAssistantGradingInput(
      conversation('budget_exceeded'),
      AI_ORDERING_MENU_FIXTURE,
    );

    expect(guestInput).toContain('也不算顧客造成的。');
    expect(assistantInput).toContain('不算任何一方的問題。');
    expect(assistantInput).not.toContain('顧客造成');
  });

  it('tells each grader its own thing about a guest giving up', () => {
    const guestInput = buildGuestGradingInput(
      conversation('gave_up'),
      AI_ORDERING_MENU_FIXTURE,
    );
    const assistantInput = buildAssistantGradingInput(
      conversation('gave_up'),
      AI_ORDERING_MENU_FIXTURE,
    );

    expect(guestInput).toContain('至少 3 次');
    expect(assistantInput).toContain('顧客放棄點餐，對話在這裡結束。');
    expect(assistantInput).not.toContain('至少 3 次');
  });

  it('has no grading model where the route has no key', () => {
    expect(createGradingModel({}, {})).toBeNull();
  });
});
