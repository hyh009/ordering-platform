import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { gradeFinalCart } from '../src/modules/aiOrdering/evaluation/grading.js';
import { expectedFinalCart } from '../src/modules/aiOrdering/evaluation/simulator/expectedCart.js';

import type {
  SimulatorCartLine,
  SimulatorExpectedLine,
  SimulatorGoalStep,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';

const menu = AI_ORDERING_MENU_FIXTURE;

const step = (
  kind: SimulatorGoalStep['kind'],
  expectedCart?: SimulatorExpectedLine[],
): SimulatorGoalStep => ({
  text: 'step',
  kind,
  ...(expectedCart ? { expectedCart } : {}),
});

const line = (
  productId: string,
  quantity: number,
  optionIds: string[] = [],
): SimulatorCartLine => ({
  itemId: `item-${productId}-${quantity}-${optionIds.join('-')}`,
  productId,
  quantity,
  optionIds,
});

const rice = (quantity: number) => ({ productId: 'prod-rice', quantity });

/** The milk tea the fixture menu fills sugar and ice in for. */
const MILK_TEA = 'prod-milk-tea';
const MILK_TEA_DEFAULTS = ['opt-ice-normal', 'opt-sugar-full'];

const grade = (
  steps: SimulatorGoalStep[],
  finalOwnCart: SimulatorCartLine[],
  status: Parameters<typeof gradeFinalCart>[0]['status'] = 'finished',
  stopReason: Parameters<typeof gradeFinalCart>[0]['stopReason'] = 'done',
) =>
  gradeFinalCart({
    status,
    stopReason,
    goal: goal({ steps }),
    menu,
    finalOwnCart,
  });

describe('expectedFinalCart', () => {
  it('takes the last step that has one, with option defaults resolved', () => {
    expect(
      expectedFinalCart(
        goal({
          steps: [
            step('order', [rice(1)]),
            step('order', [{ productId: MILK_TEA, quantity: 2 }]),
            step('question'),
            step('end'),
          ],
        }),
        menu,
      ),
    ).toEqual([
      { productId: MILK_TEA, quantity: 2, optionIds: MILK_TEA_DEFAULTS },
    ]);
  });

  it.each(['order', 'landmine'] as const)(
    'is unknown when a later %s step has none',
    (kind) => {
      expect(
        expectedFinalCart(
          goal({ steps: [step('order', [rice(1)]), step(kind)] }),
          menu,
        ),
      ).toBeUndefined();
    },
  );

  it('is unknown when no step has one', () => {
    expect(
      expectedFinalCart(goal({ steps: [step('question')] }), menu),
    ).toBeUndefined();
  });

  it('is known again when a later step states the cart', () => {
    expect(
      expectedFinalCart(
        goal({ steps: [step('order'), step('order', [])] }),
        menu,
      ),
    ).toEqual([]);
  });

  it('is empty when an abandoning guest ends without stating a cart', () => {
    expect(
      expectedFinalCart(
        goal({
          endType: 'abandon',
          steps: [step('order', [rice(1)]), step('end')],
        }),
        menu,
      ),
    ).toEqual([]);
  });
});

describe('gradeFinalCart', () => {
  it('passes the same lines in any order, merging equal ones', () => {
    const steps = [
      step('order', [
        rice(1),
        { productId: MILK_TEA, quantity: 1, optionIds: [] },
        rice(2),
      ]),
    ];

    expect(
      grade(steps, [
        line(MILK_TEA, 1, MILK_TEA_DEFAULTS),
        line('prod-rice', 3),
      ]),
    ).toBe('pass');
  });

  it('treats a cart line written without its defaults as carrying them', () => {
    expect(
      grade(
        [
          step('order', [
            { productId: MILK_TEA, quantity: 1, optionIds: MILK_TEA_DEFAULTS },
          ]),
        ],
        [line(MILK_TEA, 1)],
      ),
    ).toBe('pass');
  });

  it.each([
    ['a wrong quantity', [line('prod-rice', 2)]],
    ['a missing line', []],
    ['an extra line', [line('prod-rice', 1), line(MILK_TEA, 1)]],
  ])('fails %s', (_name, cart) => {
    expect(grade([step('order', [rice(1)])], cart)).toBe('fail');
  });

  it('fails a different option', () => {
    expect(
      grade(
        [step('order', [{ productId: MILK_TEA, quantity: 1 }])],
        [line(MILK_TEA, 1, ['opt-ice-less', 'opt-sugar-full'])],
      ),
    ).toBe('fail');
  });

  it('expects an empty cart when the step says so', () => {
    expect(grade([step('order', [])], [])).toBe('pass');
    expect(grade([step('order', [])], [line('prod-rice', 1)])).toBe('fail');
  });

  it.each([
    'pending',
    'running',
    'cancelled',
    'interrupted',
    'failed',
  ] as const)('leaves a %s conversation ungraded', (status) => {
    expect(
      grade([step('order', [rice(1)])], [line('prod-rice', 1)], status),
    ).toBe('ungraded');
  });

  it.each([
    ['done', 'pass'],
    ['stalled', 'pass'],
    ['budget_exceeded', 'pass'],
    ['assistant_error', 'ungraded'],
    ['simulator_error', 'ungraded'],
    ['timeout', 'ungraded'],
    ['sim_format_error', 'ungraded'],
    ['cancelled', 'ungraded'],
    ['error', 'ungraded'],
    [undefined, 'ungraded'],
  ] as const)(
    'grades a matching cart stopped by %s as %s',
    (reason, result) => {
      expect(
        gradeFinalCart({
          status: 'finished',
          stopReason: reason,
          goal: goal({ steps: [step('order', [rice(1)])] }),
          menu,
          finalOwnCart: [line('prod-rice', 1)],
        }),
      ).toBe(result);
    },
  );

  it.each(['gave_up', 'stalled', 'budget_exceeded'] as const)(
    'fails a differing cart stopped by %s',
    (reason) => {
      expect(grade([step('order', [rice(1)])], [], 'finished', reason)).toBe(
        'fail',
      );
    },
  );

  it('does not pass an empty-cart goal the assistant crashed on', () => {
    expect(grade([step('order', [])], [], 'finished', 'assistant_error')).toBe(
      'ungraded',
    );
  });

  it('leaves a goal without an expected cart ungraded', () => {
    expect(grade([step('order')], [])).toBe('ungraded');
  });
});
