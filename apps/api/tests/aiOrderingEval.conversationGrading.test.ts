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

import type { AiOrderingEvalProblem } from '../src/models/aiOrderingEval/model.js';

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
      required: ['guestValid', 'guestReason'],
      additionalProperties: false,
    });
    expect(assistantResponseSchema(TYPES, [])).toMatchObject({
      required: ['problems'],
    });
  });
});

describe('parseGuestResponse', () => {
  it('keeps a reason only for an invalid guest', () => {
    expect(
      parseGuestResponse('{"guestValid": true, "guestReason": "多的"}'),
    ).toEqual({ guestValid: true });
    expect(
      parseGuestResponse('{"guestValid": false, "guestReason": "沒點"}'),
    ).toEqual({ guestValid: false, guestReason: '沒點' });
  });

  it('allows a longer reason than a problem has', () => {
    const reason = (length: number) =>
      parseGuestResponse(
        JSON.stringify({
          guestValid: false,
          guestReason: '長'.repeat(length),
        }),
      ).guestReason;

    expect(reason(1500)).toHaveLength(1500);
    expect(reason(2500)).toHaveLength(2000);
  });

  it.each(['sorry', '{"guestReason": null}'])('refuses %s', (text) => {
    expect(() => parseGuestResponse(text)).toThrow();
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

    expect(instructions).toContain('你只判斷顧客有沒有照目標扮演');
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

    expect(guestInput).toContain('也不影響顧客是否照目標扮演的判斷。');
    expect(assistantInput).toContain('不算任何一方的問題。');
    expect(assistantInput).not.toContain('照目標扮演');
  });

  it('has no grading model where the route has no key', () => {
    expect(createGradingModel({}, {})).toBeNull();
  });
});
