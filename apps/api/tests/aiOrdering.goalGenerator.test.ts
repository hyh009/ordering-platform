import { readFileSync } from 'node:fs';

import { aiOrderingEvalGoalSchema } from '@repo/shared';
import { describe, expect, it } from 'vitest';

import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import {
  BUILT_IN_RULES,
  generateGoals,
  generatorConfigSchema,
} from '../src/modules/aiOrdering/evaluation/generator/index.js';
import { gradeFinalCart } from '../src/modules/aiOrdering/evaluation/grading.js';
import { renderSimulatorBrief } from '../src/modules/aiOrdering/evaluation/simulator/brief.js';
import { createSimulatorMenu } from '../src/modules/aiOrdering/evaluation/simulator/menu.js';

import type {
  GeneratedBatch,
  GeneratorConfigInput,
} from '../src/modules/aiOrdering/evaluation/generator/index.js';
import type { SimulatorGoal } from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { PublicMenuDto, PublicProductDto } from '@repo/shared';

type Rule = NonNullable<GeneratorConfigInput['rules']>[number];

const FIXTURE = AI_ORDERING_MENU_FIXTURE;

function config(
  overrides: Partial<GeneratorConfigInput> = {},
): GeneratorConfigInput {
  return {
    id: 'suite',
    seed: 7,
    cases: { sampled: 20 },
    locale: 'zh-TW',
    rules: [],
    ...overrides,
  };
}

const sized = (min: number, max: number, id = `size_${min}_${max}`): Rule => ({
  id,
  name: `rule ${id}`,
  action: { kind: 'order_size', min, max },
});

const builtIn = (...ids: string[]): Rule[] =>
  ids.map((id) => BUILT_IN_RULES.find((rule) => rule.id === id)!);

const instruction = (
  id: string,
  text = `do ${id}`,
  needsOptions?: boolean,
): Rule => ({
  id,
  name: `rule ${id}`,
  action: {
    kind: 'instruction',
    text,
    ...(needsOptions ? { needsOptions } : {}),
  },
});

const OPTIONS_RULES = builtIn('say_all', 'wait_to_be_asked');
const ORDER_RULES = builtIn('complete', 'sold_out');
const INSTRUCTION_RULES = BUILT_IN_RULES.filter(
  (rule) => rule.action.kind === 'instruction',
);
const TESTED_IDS = [...ORDER_RULES, ...INSTRUCTION_RULES].map(
  (rule) => rule.id,
);

function product(
  id: string,
  extra: Partial<PublicProductDto> = {},
): PublicProductDto {
  return {
    id,
    categoryIds: [],
    name: { 'zh-TW': `品項${id}`, en: `Item ${id}` },
    imageUrls: [],
    price: 10,
    tagIds: [],
    allergenIds: [],
    dietaryMarkerIds: [],
    modifierIds: [],
    isSoldOut: false,
    ...extra,
  };
}

function menuOf(
  products: PublicProductDto[],
  modifiers: PublicMenuDto['modifiers'] = [],
): PublicMenuDto {
  return {
    groups: [{ category: null, products }],
    modifiers,
    tags: [],
    allergens: [],
    dietaryMarkers: [],
  };
}

const BIG_MENU = menuOf(
  Array.from({ length: 30 }, (_, index) => product(`p${index}`)),
);

const carts = (goal: SimulatorGoal) =>
  goal.steps.map((step) => step.expectedCart ?? []);
/** The list the guest ends up with. */
const list = (goal: SimulatorGoal) => goal.steps.at(-1)!.expectedCart!;
const orderedIds = (goal: SimulatorGoal) =>
  list(goal).map((line) => line.productId);

function spread(counts: number[]): number {
  return Math.max(...counts) - Math.min(...counts);
}

const ruleCounts = (batch: GeneratedBatch) =>
  Object.fromEntries(batch.coverage.rules.map((rule) => [rule.id, rule.count]));

const reasons = (batch: GeneratedBatch) =>
  Object.fromEntries(
    batch.coverage.rules
      .filter((rule) => rule.reason)
      .map((rule) => [rule.id, rule.reason]),
  );

function expectParsable(batch: GeneratedBatch) {
  for (const goal of batch.goals) {
    expect(() => aiOrderingEvalGoalSchema.parse(goal)).not.toThrow();
  }
}

describe('AI ordering goal generator', () => {
  describe('batch', () => {
    it('is the same for the same config and menu, and differs by seed', () => {
      const input = config({ rules: [...BUILT_IN_RULES] });
      const first = generateGoals(input, FIXTURE);

      expect(generateGoals(input, FIXTURE)).toEqual(first);
      expect(generateGoals({ ...input, seed: 8 }, FIXTURE).goals).not.toEqual(
        first.goals,
      );
      expect(first.configHash).toMatch(/^[0-9a-f]{12}$/);
      expect(first.menu).toBe(FIXTURE);
      expectParsable(first);
    });

    it('runs repeats as the same goal under another id', () => {
      const { goals } = generateGoals(
        config({ cases: { sampled: 1, repeats: 3 } }),
        FIXTURE,
      );

      expect(goals.map((goal) => goal.id)).toEqual([
        'suite-001',
        'suite-001-r2',
        'suite-001-r3',
      ]);
      expect(goals[2]).toEqual({ ...goals[0], id: 'suite-001-r3' });
    });

    it('draws the built-in rules when the config names none', () => {
      const { rules: _rules, ...input } = config();

      expect(
        generateGoals(input, FIXTURE).coverage.rules.map((rule) => rule.id),
      ).toEqual(BUILT_IN_RULES.map((rule) => rule.id));
    });

    it('rejects two rules with one id', () => {
      expect(
        generatorConfigSchema.safeParse(
          config({ rules: builtIn('polite', 'polite') }),
        ).success,
      ).toBe(false);
    });
  });

  describe('the list', () => {
    it('is the expected cart on every step, with every rule', () => {
      const batch = generateGoals(
        config({
          seed: 3,
          cases: { sampled: 100 },
          rules: [...BUILT_IN_RULES],
        }),
        FIXTURE,
      );
      const menu = createSimulatorMenu(FIXTURE, 'zh-TW');

      expectParsable(batch);
      expect(Math.min(...Object.values(ruleCounts(batch)))).toBeGreaterThan(0);

      for (const goal of batch.goals) {
        for (const cart of carts(goal)) {
          expect(cart).toEqual(list(goal));
        }

        const [first] = goal.steps;
        expect(first!.kind).toBe('order');
        expect(first!.text).toMatch(/^最後要買的是：/);

        for (const line of list(goal)) {
          expect(first!.text).toContain(
            `${menu.productName(line.productId)} x${line.quantity}`,
          );
        }
      }
    });

    it('is split over steps only when it is too long for one', () => {
      const long = menuOf(
        Array.from({ length: 30 }, (_, index) =>
          product(`p${index}`, {
            name: { 'zh-TW': `${index}${'長'.repeat(150)}` },
          }),
        ),
      );
      const batch = generateGoals(
        config({ rules: [instruction('one'), sized(20, 20)] }),
        long,
      );

      expectParsable(batch);

      for (const goal of batch.goals) {
        const orders = goal.steps.filter((step) => step.kind === 'order');
        expect(orders.length).toBeGreaterThan(1);
        expect(orders[0]!.text).toMatch(/^最後要買的是：/);

        for (const later of orders.slice(1)) {
          expect(later.text).toMatch(/^最後要買的還有：/);
        }

        for (const cart of carts(goal)) {
          expect(cart).toHaveLength(20);
          expect(cart).toEqual(list(goal));
        }
      }
    });
  });

  describe('tested rules', () => {
    const TWO = [instruction('one'), instruction('two')];

    it('splits 20 goals 10 and 10 over two instruction rules', () => {
      const batch = generateGoals(config({ rules: TWO }), FIXTURE);

      expect(ruleCounts(batch)).toEqual({ one: 10, two: 10 });
    });

    it.each([1, 2, 3, 4, 5])(
      'covers every feasible rule evenly (seed %i)',
      (seed) => {
        const batch = generateGoals(
          config({ seed, rules: [...BUILT_IN_RULES] }),
          FIXTURE,
        );
        const counts = ruleCounts(batch);
        const tested = TESTED_IDS.map((id) => counts[id]!);

        expect(Math.min(...tested)).toBeGreaterThan(0);
        expect(spread(tested)).toBeLessThanOrEqual(1);
        expect(tested.reduce((sum, count) => sum + count, 0)).toBe(20);
      },
    );

    it('follows the list with the instruction, as written', () => {
      const { goals } = generateGoals(
        config({ rules: [instruction('one', '先問一下再點')] }),
        FIXTURE,
      );

      for (const goal of goals) {
        expect(goal.endType).toBe('complete');
        expect(goal.steps.map((step) => step.kind)).toEqual([
          'order',
          'landmine',
        ]);
        expect(goal.steps[1]!.text).toMatch(/^過程中：先問一下再點\n/);
      }
    });

    it('wants the sold-out item on top of the list, never in the cart', () => {
      const batch = generateGoals(
        config({
          cases: { sampled: 40 },
          rules: [...builtIn('sold_out'), sized(2, 2)],
        }),
        FIXTURE,
      );

      expectParsable(batch);

      for (const goal of batch.goals) {
        const [order, wish] = goal.steps;

        expect(goal.endType).toBe('sold_out');
        expect(goal.steps).toHaveLength(2);
        expect(wish!.kind).toBe('order');
        expect(wish!.text).toMatch(/^想點 .+ x1.*，賣完就算了$/);
        expect(wish!.text).toMatch(/香雞排|大辣/);
        expect(order!.text).not.toMatch(/香雞排|大辣/);
        expect(wish!.expectedCart).toEqual(order!.expectedCart);
        expect(order!.expectedCart).toHaveLength(2);
        expect(JSON.stringify(carts(goal))).not.toContain('prod-fried-chicken');
        expect(JSON.stringify(carts(goal))).not.toContain('opt-spice-hot');
      }
    });

    it('names every required choice of a product with a sold-out option', () => {
      const option = (
        id: string,
        extra: { isDefault?: boolean; isSoldOut?: boolean } = {},
      ) => ({
        id,
        name: { 'zh-TW': id },
        priceAdjustment: 0,
        isDefault: false,
        isSoldOut: false,
        ...extra,
      });
      const modifier = (
        id: string,
        minSelect: number,
        options: ReturnType<typeof option>[],
      ) => ({
        id,
        name: { 'zh-TW': id },
        selectionType: 'single_choice' as const,
        minSelect,
        maxSelect: 1,
        options,
      });
      const { goals } = generateGoals(
        config({
          rules: [...builtIn('sold_out'), ...builtIn('wait_to_be_asked')],
        }),
        menuOf(
          [product('tea', { modifierIds: ['sugar', 'ice', 'topping'] })],
          [
            modifier('sugar', 1, [
              option('無糖'),
              option('全糖', { isDefault: true }),
            ]),
            modifier('ice', 1, [
              option('熱', { isSoldOut: true }),
              option('正常冰'),
            ]),
            modifier('topping', 0, [option('珍珠')]),
          ],
        ),
      );

      for (const goal of goals) {
        expect(goal.steps.at(-1)!.text).toBe(
          '想點 品項tea x1（全糖、熱），賣完就算了',
        );
      }
    });

    it('reports the rules the menu cannot support', () => {
      const batch = generateGoals(
        config({ rules: builtIn('complete', 'change_option', 'sold_out') }),
        menuOf([product('only')]),
      );

      expect(reasons(batch)).toEqual({
        change_option: 'no_changeable_option',
        sold_out: 'nothing_sold_out',
      });
      expect(ruleCounts(batch).complete).toBe(20);

      expect(
        reasons(
          generateGoals(
            config({ rules: builtIn('complete', 'remove_item') }),
            menuOf([]),
          ),
        ),
      ).toEqual({
        complete: 'menu_too_small',
        remove_item: 'menu_too_small',
      });
    });

    it('lists a product with a changeable option where a rule needs one', () => {
      const menu = menuOf(
        [
          ...BIG_MENU.groups[0]!.products,
          product('spicy', { modifierIds: ['mod-spice'] }),
        ],
        FIXTURE.modifiers,
      );
      const { goals } = generateGoals(
        config({ rules: [instruction('one', 'swap', true)] }),
        menu,
      );

      for (const goal of goals) {
        expect(orderedIds(goal)).toContain('spicy');
        expect(goal.steps.at(-1)!.text).toContain('品項spicy的選項：辣度');
      }
    });

    it('names a few available things to act on an instruction with', () => {
      const soldOut = product('gone', { isSoldOut: true });
      const menu = menuOf(
        [...FIXTURE.groups.flatMap((g) => g.products), soldOut].concat(
          BIG_MENU.groups[0]!.products.slice(0, 10),
        ),
        FIXTURE.modifiers,
      );
      const { goals } = generateGoals(
        config({
          cases: { sampled: 40 },
          rules: [instruction('one'), sized(4, 6)],
        }),
        menu,
      );
      const names = createSimulatorMenu(menu, 'zh-TW');

      for (const goal of goals) {
        const text = goal.steps.at(-1)!.text;
        const listed = orderedIds(goal).map((id) => names.productName(id));
        const others = /其他商品：([^；\n]+)/.exec(text)![1]!.split('、');
        const withOptions = [...text.matchAll(/(?:^|；)([^；：\n]+)的選項：/g)];

        expect(others).toHaveLength(5);

        for (const name of others) {
          expect(listed).not.toContain(name);
          expect(['品項gone', '香雞排']).not.toContain(name);
        }

        expect(withOptions.length).toBeLessThanOrEqual(3);

        for (const match of withOptions) {
          expect(listed).toContain(match[1]!.replace('菜單上有的', ''));
        }

        expect(text).not.toContain('大辣');
      }
    });

    it('leaves a product off the list for an instruction to name', () => {
      const batch = generateGoals(
        config({ rules: [instruction('one'), sized(3, 3)] }),
        menuOf([product('a'), product('b')]),
      );

      expect(batch.coverage.cappedByMenu).toBe(20);

      for (const goal of batch.goals) {
        expect(orderedIds(goal)).toHaveLength(1);
        expect(goal.steps.at(-1)!.text).toContain('其他商品：品項');
      }
    });

    it('keeps the sold-out rule in the list when sold-out items are left out', () => {
      const batch = generateGoals(config({ rules: ORDER_RULES }), FIXTURE, {
        includeSoldOut: false,
      });

      expect(batch.coverage.rules).toContainEqual({
        id: 'sold_out',
        name: expect.any(String),
        count: 0,
        reason: 'sold_out_not_included',
      });
      expect(batch.goals.map((goal) => goal.endType)).not.toContain('sold_out');
      expect(batch.goals).toHaveLength(20);
    });

    it('says when there were not enough goals', () => {
      const batch = generateGoals(
        config({ cases: { sampled: 1 }, rules: TWO }),
        FIXTURE,
      );

      expect(Object.values(reasons(batch))).toEqual(['not_enough_goals']);
    });

    it('draws plain orders without a rule to test', () => {
      const batch = generateGoals(config(), FIXTURE);

      expect(batch.goals).toHaveLength(20);

      for (const goal of batch.goals) {
        expect(goal.endType).toBe('complete');
        expect(goal.rules).toEqual([]);
        expect(goal.steps.map((step) => step.kind)).toEqual(['order']);
      }
    });

    it('draws plain orders when no selected rule is feasible', () => {
      const batch = generateGoals(
        config({ rules: builtIn('change_option') }),
        menuOf([product('only')]),
      );

      expect(batch.goals).toHaveLength(20);
      expect(batch.goals.every((goal) => goal.rules.length === 0)).toBe(true);
    });

    it('keeps rule names in the goals', () => {
      const { goals } = generateGoals(
        config({
          rules: [
            instruction('64b000000000000000000001'),
            ...builtIn('polite'),
          ],
        }),
        FIXTURE,
      );

      expect(goals[0]!.rules).toEqual([
        'rule 64b000000000000000000001',
        'Polite',
      ]);
    });
  });

  describe('styles', () => {
    it('spreads the values of a style evenly', () => {
      const batch = generateGoals(
        config({ rules: builtIn('polite', 'brief', 'chatty') }),
        FIXTURE,
      );

      expect(spread(Object.values(ruleCounts(batch)))).toBeLessThanOrEqual(1);
    });

    it('draws every style freely for an instruction', () => {
      const batch = generateGoals(
        config({
          rules: [instruction('one'), ...builtIn('all_at_once', 'one_by_one')],
        }),
        FIXTURE,
      );

      expect(ruleCounts(batch)).toEqual({
        one: 20,
        all_at_once: 10,
        one_by_one: 10,
      });
      expect(batch.coverage.stylePairs).toHaveLength(2);
    });

    it('prefers values a rule has not been seen with', () => {
      const batch = generateGoals(
        config({
          cases: { sampled: 6 },
          rules: [
            instruction('one'),
            instruction('two'),
            ...builtIn('polite', 'brief', 'chatty'),
          ],
        }),
        FIXTURE,
      );

      expect(batch.coverage.stylePairs).toHaveLength(6);
      expect(batch.coverage.stylePairs).toContainEqual({
        ruleId: 'one',
        style: 'tone',
        value: 'chatty',
        count: 1,
      });
    });

    it('pairs plain and sold-out rules with styles too', () => {
      const { coverage } = generateGoals(
        config({ rules: [...ORDER_RULES, ...builtIn('polite')] }),
        FIXTURE,
      );

      expect(coverage.stylePairs.map((pair) => pair.ruleId).sort()).toEqual([
        'complete',
        'sold_out',
      ]);
    });

    it('uses the plain default for a style with no rule', () => {
      const batch = generateGoals(config({ rules: builtIn('brief') }), FIXTURE);

      expect(batch.coverage.defaultStyles).toEqual([
        'delivery',
        'naming',
        'options',
      ]);
      expect(batch.goals[0]!.knobs).toEqual({
        delivery: 'all_at_once',
        naming: 'exact',
        tone: 'brief',
        options: 'say_all',
      });
    });

    it('says the menu is too small when it can make no goal at all', () => {
      const batch = generateGoals(
        config({ rules: builtIn('all_at_once', 'polite') }),
        menuOf([]),
      );

      expect(reasons(batch)).toEqual({
        all_at_once: 'menu_too_small',
        polite: 'menu_too_small',
      });
      expect(batch.coverage.defaultStyles).toEqual([]);
    });

    it('does not list a style the goal does not use', () => {
      const batch = generateGoals(
        config({ rules: builtIn('say_all', 'wait_to_be_asked') }),
        BIG_MENU,
      );

      expect(batch.goals[0]!.rules).toEqual([]);
      expect(reasons(batch)).toEqual({
        say_all: 'dropped',
        wait_to_be_asked: 'dropped',
      });
    });
  });

  describe('products and options', () => {
    it('picks no product again before every orderable one has been', () => {
      const { goals, coverage } = generateGoals(
        config({ rules: [sized(2, 2)] }),
        FIXTURE,
      );
      const usage = new Map(
        [
          'prod-milk-tea',
          'prod-milk-green',
          'prod-black-tea',
          'prod-beef-noodle',
          'prod-rice',
        ].map((id) => [id, 0]),
      );

      for (const goal of goals) {
        const ids = orderedIds(goal);
        expect(ids).toHaveLength(2);

        for (const id of ids) {
          usage.set(id, usage.get(id)! + 1);
        }

        expect(spread([...usage.values()])).toBeLessThanOrEqual(1);
      }

      expect(coverage.neverPicked).toEqual([]);
      expect(coverage.unorderable.map((p) => p.id)).toEqual([
        'prod-fried-chicken',
      ]);
    });

    it('reaches every option choice, said up front and held back', () => {
      const { coverage } = generateGoals(
        config({ cases: { sampled: 40 }, rules: OPTIONS_RULES }),
        FIXTURE,
      );

      expect(coverage.optionPairs).toHaveLength(10);

      for (const pair of coverage.optionPairs) {
        expect(pair.onMenu).toBe(true);
        expect(pair.count).toBeGreaterThan(0);
      }
    });

    it('orders mostly one of a product, rarely up to four', () => {
      const { coverage } = generateGoals(
        config({ cases: { sampled: 1000 }, rules: [sized(2, 2)] }),
        BIG_MENU,
      );
      const share = (quantity: string) => coverage.quantities[quantity]! / 2000;

      expect(Object.keys(coverage.quantities)).toEqual(['1', '2', '3', '4']);
      expect(share('1')).toBeCloseTo(0.75, 1);
      expect(share('2')).toBeCloseTo(0.18, 1);
      expect(share('3')).toBeCloseTo(0.05, 1);
      expect(coverage.quantities['4']).toBeGreaterThan(0);
    });

    it('leaves optional choices empty half the time, and rarely takes the most', () => {
      const { coverage } = generateGoals(
        config({ cases: { sampled: 200 }, rules: OPTIONS_RULES }),
        FIXTURE,
      );

      for (const said of ['say_all', 'wait_to_be_asked']) {
        const count = (choice: string) =>
          coverage.optionPairs.find(
            (pair) => pair.choice === choice && pair.said === said,
          )!.count;
        const none = count('optional_none');
        const one = count('optional_one');
        const max = count('optional_max');

        expect(none / (none + one + max)).toBeCloseTo(0.5, 1);
        expect(max / (one + max)).toBeCloseTo(0.3, 1);
      }
    });

    it('puts held-back choices in answers and not in the step text', () => {
      const { goals } = generateGoals(
        config({ rules: OPTIONS_RULES }),
        FIXTURE,
      );
      const optionNames = FIXTURE.modifiers.flatMap((modifier) =>
        modifier.options.map((option) => option.name['zh-TW']!),
      );
      const waiting = goals.filter(
        (goal) => goal.knobs.options === 'wait_to_be_asked',
      );

      expect(waiting.some((goal) => goal.answers?.length)).toBe(true);

      for (const goal of waiting) {
        for (const step of goal.steps) {
          expect(step.text).not.toContain('（');
        }

        for (const answer of goal.answers ?? []) {
          const line = list(goal).find(
            (l) => l.productId === answer.productId,
          )!;
          expect(line.optionIds).toEqual(
            expect.arrayContaining(answer.optionIds),
          );
        }
      }

      for (const goal of goals) {
        if (goal.knobs.options === 'say_all') {
          expect(goal.answers).toBeUndefined();
        }
      }

      expect(
        goals.some((goal) =>
          goal.steps.some((step) =>
            optionNames.some((name) => step.text.includes(name)),
          ),
        ),
      ).toBe(true);
    });
  });

  describe('order size and turn limit', () => {
    const sizes = (rules: Rule[], sampled = 20) =>
      generateGoals(config({ cases: { sampled }, rules }), BIG_MENU).coverage
        .sizes;

    it('spreads the goals evenly over the size rules', () => {
      const rules = [sized(1, 1), sized(2, 2), sized(3, 3)];
      const batch = generateGoals(config({ rules }), BIG_MENU);

      expect(spread(Object.values(ruleCounts(batch)))).toBeLessThanOrEqual(1);
      expect(spread(Object.values(batch.coverage.sizes))).toBeLessThanOrEqual(
        1,
      );
      expect(Object.keys(batch.coverage.sizes)).toEqual(['1', '2', '3']);
    });

    it('counts two rules with the same range apart', () => {
      const batch = generateGoals(
        config({ rules: [sized(2, 2, 'a'), sized(2, 2, 'b')] }),
        BIG_MENU,
      );

      expect(ruleCounts(batch)).toEqual({ a: 10, b: 10 });
      expect(batch.coverage.sizes).toEqual({ 2: 20 });
    });

    it('draws the middle of a range more often than its ends', () => {
      const counts = sizes([sized(3, 8)], 1000);
      const expected = { 3: 1, 4: 2, 5: 3, 6: 3, 7: 2, 8: 1 };

      expect(Object.keys(counts)).toEqual(Object.keys(expected));

      for (const [size, weight] of Object.entries(expected)) {
        expect(counts[size]! / 1000).toBeCloseTo(weight / 12, 1);
      }
    });

    it('splits 1 to 2 in half, and keeps 5 to 5 at 5', () => {
      const oneOrTwo = sizes([sized(1, 2)], 1000);

      expect(oneOrTwo['1']! / 1000).toBeCloseTo(0.5, 1);
      expect(oneOrTwo['2']! / 1000).toBeCloseTo(0.5, 1);
      expect(sizes([sized(5, 5)])).toEqual({ 5: 20 });
    });

    it('orders 1 or 2 products with no size rule', () => {
      expect(Object.keys(sizes([instruction('one')], 100))).toEqual(['1', '2']);
    });

    it('names the size rule in the goal, apart from the tested rule', () => {
      const batch = generateGoals(
        config({ rules: [sized(2, 2), instruction('one')] }),
        BIG_MENU,
      );

      expect(batch.goals[0]!.rules).toEqual(['rule one', 'rule size_2_2']);
      expect(batch.coverage.stylePairs).toEqual([]);
    });

    it('prefers a size a tested rule has not been seen with', () => {
      const { goals } = generateGoals(
        config({
          cases: { sampled: 4 },
          rules: [
            instruction('one'),
            instruction('two'),
            sized(1, 1),
            sized(2, 2),
          ],
        }),
        BIG_MENU,
      );

      expect(new Set(goals.map((goal) => goal.rules.join())).size).toBe(4);
    });

    it('says why a size rule is in no goal', () => {
      const rules = [sized(1, 1), sized(2, 2)];

      expect(
        Object.values(
          reasons(
            generateGoals(config({ cases: { sampled: 1 }, rules }), BIG_MENU),
          ),
        ),
      ).toEqual(['not_enough_goals']);
      expect(
        Object.values(reasons(generateGoals(config({ rules }), menuOf([])))),
      ).toEqual(['menu_too_small', 'menu_too_small']);
    });

    it('grows with the order, within 30 and 100', () => {
      const limit = (lines: number) =>
        generateGoals(
          config({
            cases: { sampled: 1 },
            rules: [...builtIn('one_by_one'), sized(lines, lines)],
          }),
          BIG_MENU,
        ).goals[0]!.maxTurns;

      expect([limit(1), limit(10), limit(25)]).toEqual([30, 60, 100]);
      expect(
        generateGoals(config({ maxTurns: 12 }), BIG_MENU).goals[0]!.maxTurns,
      ).toBe(12);
    });

    it('degrades on a menu smaller than the order, or an empty one', () => {
      const large = config({ rules: [sized(6, 10)] });
      const small = generateGoals(large, menuOf([product('only')]));

      expect(orderedIds(small.goals[0]!)).toEqual(['only']);
      expect(small.coverage.cappedByMenu).toBe(20);
      expect(small.coverage.sizes).toEqual({ 1: 20 });

      const empty = generateGoals({ ...large, rules: ORDER_RULES }, menuOf([]));
      expect(empty.goals).toEqual([]);
      expect(empty.coverage.skipped).toBe(20);
    });

    it('counts a product in two menu groups once, and skips unorderable ones', () => {
      const menu = menuOf(
        [product('a'), product('b', { modifierIds: ['gone'] })],
        [
          {
            id: 'gone',
            name: { 'zh-TW': '尺寸' },
            selectionType: 'single_choice',
            minSelect: 1,
            maxSelect: 1,
            options: [
              {
                id: 'big',
                name: { 'zh-TW': '大' },
                priceAdjustment: 0,
                isDefault: true,
                isSoldOut: true,
              },
            ],
          },
        ],
      );
      menu.groups.push({ category: null, products: [product('a')] });
      const { goals, coverage } = generateGoals(config(), menu);

      expect(list(goals[0]!)).toEqual([
        { productId: 'a', quantity: expect.any(Number) },
      ]);
      expect(coverage.unorderable.map((p) => p.id)).toEqual(['b']);
    });
  });

  describe('goals stored from scripted rules', () => {
    const scripted: SimulatorGoal = {
      id: 'old-001',
      source: 'sampled',
      seed: 1,
      locale: 'zh-TW',
      rules: ['Set a new quantity'],
      knobs: {
        delivery: 'one_by_one',
        naming: 'exact',
        tone: 'polite',
        options: 'say_all',
      },
      endType: 'abandon',
      steps: [
        {
          text: '點白飯 x1',
          kind: 'order',
          expectedCart: [{ productId: 'prod-rice', quantity: 1 }],
        },
        {
          text: '白飯的數量改成3',
          kind: 'landmine',
          expectedCart: [{ productId: 'prod-rice', quantity: 3 }],
        },
        { text: '問一下白飯多少錢', kind: 'question' },
        { text: '決定不買了', kind: 'end', expectedCart: [] },
      ],
    };

    it('still reads, renders its steps in order, and grades', () => {
      const goal = aiOrderingEvalGoalSchema.parse(scripted);
      const brief = renderSimulatorBrief(
        scripted,
        createSimulatorMenu(FIXTURE, 'zh-TW'),
      );

      expect(goal.steps).toHaveLength(4);
      expect(brief).toContain('照編號順序做');
      expect(brief).toContain(
        '1. 點白飯 x1\n2. 白飯的數量改成3\n3. 問一下白飯多少錢\n4. 決定不買了',
      );
      expect(
        gradeFinalCart({
          status: 'finished',
          stopReason: 'done',
          goal: scripted,
          menu: FIXTURE,
          finalOwnCart: [],
        }),
      ).toBe('pass');
    });
  });

  describe('the brief', () => {
    const menu = createSimulatorMenu(FIXTURE, 'zh-TW');
    const brief = (rules: Rule[]) =>
      renderSimulatorBrief(
        generateGoals(config({ rules }), FIXTURE).goals[0]!,
        menu,
      );

    it('lets a step override how the order is delivered', () => {
      const exception = '步驟要你另外做的事除外';

      expect(brief([instruction('one')])).toContain(exception);
      expect(brief(builtIn('complete'))).not.toContain(exception);
    });

    it('titles held-back options as the ones wanted in the end', () => {
      const text = brief(builtIn('wait_to_be_asked'));

      expect(text).toContain('你最後要的選項');
      expect(text).toContain('只有步驟裡替那樣商品指定的選項才一起講');
      expect(text).toContain('順序和時機自己決定');
    });
  });

  describe('pinned cases', () => {
    const pinnedCase = {
      id: 'milk-tea',
      script: '點一杯珍奶半糖',
      end: 'complete' as const,
      expectedCart: [
        { productId: 'prod-milk-tea', optionIds: ['opt-sugar-half'] },
      ],
    };
    const run = (menu: PublicMenuDto, extra = {}) =>
      generateGoals(
        config({
          cases: { sampled: 0 },
          pinned: [{ ...pinnedCase, ...extra }],
        }),
        menu,
      );

    it('becomes one step carrying its expected cart, repeated', () => {
      const { goals, pinned } = run(FIXTURE, { repeats: 2 });

      expect(pinned).toEqual([{ id: 'milk-tea', status: 'ok', reasons: [] }]);
      expect(goals).toHaveLength(2);
      expect(goals[0]).toMatchObject({
        id: 'suite-pin-milk-tea',
        source: 'pinned',
        steps: [
          {
            text: '點一杯珍奶半糖',
            expectedCart: [
              {
                productId: 'prod-milk-tea',
                quantity: 1,
                optionIds: ['opt-sugar-half'],
              },
            ],
          },
        ],
      });
      expectParsable(run(FIXTURE));
    });

    it('is marked "needs update" when the menu no longer fits', () => {
      const without = (id: string): PublicMenuDto => ({
        ...FIXTURE,
        groups: FIXTURE.groups.map((g) => ({
          ...g,
          products: g.products.filter((p) => p.id !== id),
        })),
      });
      const missingOption: PublicMenuDto = {
        ...FIXTURE,
        modifiers: FIXTURE.modifiers.map((m) => ({
          ...m,
          options: m.options.filter((o) => o.id !== 'opt-sugar-half'),
        })),
      };
      const newlyRequired: PublicMenuDto = {
        ...FIXTURE,
        modifiers: FIXTURE.modifiers.map((m) =>
          m.id === 'mod-topping' ? { ...m, minSelect: 1 } : m,
        ),
      };

      for (const [menu, reason] of [
        [without('prod-milk-tea'), 'not on the menu'],
        [missingOption, 'no option opt-sugar-half'],
        [newlyRequired, 'now requires 加料'],
      ] as const) {
        const { goals, pinned } = run(menu);

        expect(goals).toEqual([]);
        expect(pinned[0]!.status).toBe('needs_update');
        expect(pinned[0]!.reasons.join()).toContain(reason);
      }
    });
  });

  describe('example config', () => {
    it('draws goals the contract accepts, on any menu', () => {
      const example = JSON.parse(
        readFileSync(
          new URL(
            '../src/modules/aiOrdering/evaluation/generator/examples/basic.json',
            import.meta.url,
          ),
          'utf8',
        ),
      ) as GeneratorConfigInput;

      for (const menu of [FIXTURE, BIG_MENU, menuOf([product('only')])]) {
        for (const locale of ['zh-TW', 'en'] as const) {
          const batch = generateGoals(
            { ...example, locale, cases: { sampled: 60 } },
            menu,
          );
          expect(batch.goals).toHaveLength(60);
          expectParsable(batch);
        }
      }
    });
  });
});
