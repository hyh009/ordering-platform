/**
 * The arithmetic, prompt and answer reading of conversation grading. Pure: no
 * model is called.
 */

import { saveAiOrderingEvalGradeRequestSchema } from '@repo/shared';
import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import { createGradingModel } from '../src/modules/aiOrdering/evaluation/conversationGrading/model.js';
import { AI_ORDERING_EVAL_PROBLEM_TYPES as TYPES } from '../src/modules/aiOrdering/evaluation/conversationGrading/problemTypes.js';
import {
  buildGradingInput,
  buildGradingInstructions,
} from '../src/modules/aiOrdering/evaluation/conversationGrading/prompt.js';
import { parseGradingResponse } from '../src/modules/aiOrdering/evaluation/conversationGrading/response.js';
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

describe('parseGradingResponse', () => {
  const products = new Map([['P1', 'prod-rice']]);
  const answer = (overrides: object) =>
    JSON.stringify({
      guestValid: true,
      problems: [{ ...problem('wrong_action'), subject: 'P1', ...overrides }],
    });

  it('turns a product code into the product id', () => {
    expect(
      parseGradingResponse(answer({}), TYPES, products, 2).problems[0]?.subject,
    ).toBe('prod-rice');
  });

  it('cuts an over-long reason and name, so the admin can save them', () => {
    const result = parseGradingResponse(
      JSON.stringify({
        guestValid: true,
        problems: [
          {
            ...problem('wording'),
            reason: '長'.repeat(900),
            subject: `${'名'.repeat(119)}😀`,
          },
        ],
      }),
      TYPES,
      products,
      1,
    );

    expect(result.problems[0]?.reason).toHaveLength(500);
    expect(result.problems[0]?.subject).toBe('名'.repeat(119));
    expect(saveAiOrderingEvalGradeRequestSchema.safeParse(result).success).toBe(
      true,
    );
  });

  it('refuses more problems than a result may hold', () => {
    const text = JSON.stringify({
      guestValid: true,
      problems: Array.from({ length: 101 }, () => ({
        ...problem('wrong_action'),
        subject: 'P1',
      })),
    });

    expect(() => parseGradingResponse(text, TYPES, products, 1)).toThrow();
  });

  it.each([
    ['text that is not JSON', 'sorry'],
    ['a missing level', answer({ level: undefined })],
    ['an unknown type', answer({ type: 'rudeness' })],
    ['an unknown product', answer({ subject: 'P9' })],
    ['turns out of order', answer({ firstTurn: 2, lastTurn: 1 })],
    ['a turn past the conversation', answer({ firstTurn: 1, lastTurn: 3 })],
    ['a missing field', JSON.stringify({ problems: [] })],
  ])('refuses %s', (_, text) => {
    expect(() => parseGradingResponse(text, TYPES, products, 2)).toThrow();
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
    const instructions = buildGradingInstructions(
      AI_ORDERING_MENU_FIXTURE,
      priced,
    ).text;
    const input = buildGradingInput(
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

  it('has no grading model where the route has no key', () => {
    expect(createGradingModel({}, {})).toBeNull();
  });
});
