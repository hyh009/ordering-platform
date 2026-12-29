import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { gradeFinalCart } from '../src/modules/aiOrdering/evaluation/grading.js';
import { expectedFinalCart } from '../src/modules/aiOrdering/evaluation/simulator/expectedCart.js';
import { diffGoalCart } from '../src/modules/aiOrdering/evaluation/simulator/goalDiff.js';
import { createSimulatorMenu } from '../src/modules/aiOrdering/evaluation/simulator/menu.js';

import type {
  SimulatorCartLine,
  SimulatorExpectedLine,
} from '../src/modules/aiOrdering/evaluation/simulator/index.js';

const menu = AI_ORDERING_MENU_FIXTURE;
const simulatorMenu = createSimulatorMenu(menu, 'zh-TW');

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

const goalOf = (expected: SimulatorExpectedLine[]) =>
  goal({
    source: 'sampled',
    steps: [{ text: 'step', kind: 'order', expectedCart: expected }],
  });

const diff = (expected: SimulatorExpectedLine[], cart: SimulatorCartLine[]) =>
  diffGoalCart(expectedFinalCart(goalOf(expected), menu)!, cart, simulatorMenu);

const rice = (quantity: number) => ({ productId: 'prod-rice', quantity });
const noodle = (quantity: number, spice: string) => ({
  productId: 'prod-beef-noodle',
  quantity,
  optionIds: [spice],
});

const MILK_TEA = 'prod-milk-tea';
const TEA_DEFAULTS = ['opt-ice-normal', 'opt-sugar-full'];

describe('diffGoalCart', () => {
  it('is empty for the same cart, split and written without defaults', () => {
    expect(
      diff(
        [rice(3), { productId: MILK_TEA, quantity: 1 }],
        [
          line(MILK_TEA, 1, TEA_DEFAULTS),
          line('prod-rice', 1),
          line('prod-rice', 2),
        ],
      ),
    ).toEqual([]);
  });

  it('names a missing line', () => {
    expect(diff([rice(2)], [])).toEqual([
      expect.objectContaining({
        kind: 'missing',
        productId: 'prod-rice',
        quantity: 2,
        sharedProduct: false,
      }),
    ]);
  });

  it.each([1, 5])('gives the quantity wanted and held (%i)', (have) => {
    expect(diff([rice(2)], [line('prod-rice', have)])).toEqual([
      expect.objectContaining({ kind: 'quantity', wanted: 2, have }),
    ]);
  });

  it('gives a wrong option, and the quantity when that differs too', () => {
    expect(
      diff(
        [noodle(2, 'opt-spice-mild')],
        [line('prod-beef-noodle', 1, ['opt-spice-none'])],
      ),
    ).toEqual([
      expect.objectContaining({
        kind: 'option',
        modifierId: 'mod-spice',
        wantedOptionIds: ['opt-spice-mild'],
        haveOptionIds: ['opt-spice-none'],
      }),
      expect.objectContaining({ kind: 'quantity', wanted: 2, have: 1 }),
    ]);
  });

  it('gives an optional modifier that should be empty', () => {
    expect(
      diff(
        [{ productId: MILK_TEA, quantity: 1 }],
        [line(MILK_TEA, 1, [...TEA_DEFAULTS, 'opt-topping-pearl'])],
      ),
    ).toEqual([
      expect.objectContaining({
        kind: 'option',
        modifierId: 'mod-topping',
        wantedOptionIds: [],
        haveOptionIds: ['opt-topping-pearl'],
      }),
    ]);
  });

  it('names an extra line', () => {
    expect(
      diff([rice(1)], [line('prod-rice', 1), line('prod-fried-chicken', 1)]),
    ).toEqual([
      expect.objectContaining({
        kind: 'extra',
        productId: 'prod-fried-chicken',
        quantity: 1,
      }),
    ]);
  });

  it('pairs the most alike lines of the same product first', () => {
    const tea = (optionIds: string[]) => ({
      productId: MILK_TEA,
      quantity: 1,
      optionIds,
    });
    const result = diff(
      [
        tea(['opt-ice-less', 'opt-sugar-half']),
        tea(['opt-ice-none', 'opt-sugar-free']),
      ],
      [
        // One modifier from the second goal line, two from the first.
        line(MILK_TEA, 1, ['opt-ice-none', 'opt-sugar-full']),
      ],
    );

    expect(result).toEqual([
      expect.objectContaining({ kind: 'missing', sharedProduct: true }),
      expect.objectContaining({
        kind: 'option',
        modifierId: 'mod-sugar',
        wantedOptionIds: ['opt-sugar-free'],
        sharedProduct: true,
      }),
    ]);
  });

  it('does not lose an option no modifier of the product has', () => {
    expect(
      diff([rice(1)], [line('prod-rice', 1, ['opt-unknown'])]).map(
        (entry) => entry.kind,
      ),
    ).toEqual(['missing', 'extra']);
  });

  it('is empty exactly when the cart would pass', () => {
    const expected = [
      rice(2),
      noodle(1, 'opt-spice-none'),
      { productId: MILK_TEA, quantity: 1 },
    ];
    const right = [
      line('prod-rice', 2),
      // The required default left out.
      line('prod-beef-noodle', 1),
      line(MILK_TEA, 1),
    ];
    const carts = [
      right,
      [...right].reverse(),
      [],
      right.slice(1),
      [...right, line('prod-rice', 1)],
      [...right.slice(0, 2), line(MILK_TEA, 1, ['opt-topping-pudding'])],
      [...right.slice(0, 2), line(MILK_TEA, 2)],
      [right[0]!, line('prod-beef-noodle', 1, ['opt-spice-mild']), right[2]!],
      [...right, line('prod-rice', 1, ['opt-unknown'])],
    ];
    const grades = carts.map((finalOwnCart) =>
      gradeFinalCart({
        status: 'finished',
        stopReason: 'done',
        goal: goalOf(expected),
        menu,
        finalOwnCart,
      }),
    );

    expect(grades).toContain('pass');
    expect(grades).toContain('fail');
    expect(
      carts.map((cart) =>
        diff(expected, cart).length === 0 ? 'pass' : 'fail',
      ),
    ).toEqual(grades);
  });
});
