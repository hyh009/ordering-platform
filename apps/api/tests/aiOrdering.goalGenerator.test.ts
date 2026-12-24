import { readFileSync } from 'node:fs';

import { aiOrderingEvalGoalSchema } from '@repo/shared';
import { describe, expect, it } from 'vitest';

import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import {
  generateGoals,
  generatorConfigSchema,
} from '../src/modules/aiOrdering/evaluation/generator/index.js';

import type {
  GeneratedBatch,
  GeneratorConfigInput,
} from '../src/modules/aiOrdering/evaluation/generator/index.js';
import type { SimulatorGoal } from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { PublicMenuDto, PublicProductDto } from '@repo/shared';

type Group = NonNullable<GeneratorConfigInput['groups']>[number];
type Rule = Group['rules'][number];

const FIXTURE = AI_ORDERING_MENU_FIXTURE;

function config(
  overrides: Partial<GeneratorConfigInput> = {},
  lines: [number, number] = [2, 2],
): GeneratorConfigInput {
  return {
    id: 'suite',
    seed: 7,
    cases: { sampled: 20 },
    locale: 'zh-TW',
    items: { sizes: [{ id: 'only', lines, weight: 1 }] },
    ...overrides,
  };
}

function group(id: string, rules: Rule[], extra: Partial<Group> = {}): Group {
  return { id, mode: 'balanced', rules, ...extra };
}

const OPTIONS_GROUP = group('options', [
  { id: 'say_all', set: { options: 'say_all' } },
  { id: 'wait', set: { options: 'wait_to_be_asked' } },
]);

const END_GROUP = group('end', [
  { id: 'complete', set: { endType: 'complete' } },
  { id: 'abandon', set: { endType: 'abandon' } },
  { id: 'question', set: { endType: 'question' } },
  { id: 'sold_out', set: { endType: 'sold_out' } },
]);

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
const orderedIds = (goal: SimulatorGoal) => [
  ...new Set(carts(goal).flatMap((cart) => cart.map((l) => l.productId))),
];

function spread(counts: number[]): number {
  return Math.max(...counts) - Math.min(...counts);
}

function expectParsable(batch: GeneratedBatch) {
  for (const goal of batch.goals) {
    expect(() => aiOrderingEvalGoalSchema.parse(goal)).not.toThrow();
  }
}

describe('AI ordering goal generator', () => {
  describe('batch', () => {
    it('is the same for the same config and menu, and differs by seed', () => {
      const input = config({ groups: [OPTIONS_GROUP, END_GROUP] });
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

    it('rejects a constraint that names no rule', () => {
      expect(
        generatorConfigSchema.safeParse(
          config({ constraints: [{ when: 'nope', excludes: ['feature:x'] }] }),
        ).success,
      ).toBe(false);
    });
  });

  describe('groups', () => {
    const rules = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => ({ id }));

    it.each([20, 200])('spreads balanced picks evenly at N=%i', (sampled) => {
      const { coverage } = generateGoals(
        config({ cases: { sampled }, groups: [group('g', rules)] }),
        FIXTURE,
      );

      expect(spread(Object.values(coverage.rules))).toBeLessThanOrEqual(1);
    });

    it('follows weights as long-run shares', () => {
      const { coverage } = generateGoals(
        config({
          cases: { sampled: 100 },
          groups: [
            group(
              'g',
              [
                { id: 'common', weight: 8 },
                { id: 'rare', weight: 2 },
              ],
              { balanceBy: 'weight' },
            ),
          ],
        }),
        FIXTURE,
      );

      expect(coverage.rules).toEqual({ common: 80, rare: 20 });
    });

    it('never picks a group at chance 0 and always at chance 1', () => {
      const { coverage } = generateGoals(
        config({
          groups: [
            group('never', [{ id: 'n' }], { chance: 0 }),
            group('always', [{ id: 'y' }], { chance: 1 }),
          ],
        }),
        FIXTURE,
      );

      expect(coverage.rules).toEqual({ n: 0, y: 20 });
    });

    it('honours exclusions between rules and features, both ways', () => {
      const { goals } = generateGoals(
        config({
          cases: { sampled: 60 },
          groups: [
            group('a', [{ id: 'a1' }, { id: 'a2' }], { mode: 'random' }),
            group('b', [{ id: 'b1' }, { id: 'b2' }], { mode: 'random' }),
          ],
          constraints: [
            { when: 'b1', excludes: ['a1'] },
            { when: 'feature:multi_select', excludes: ['a:a2'] },
          ],
        }),
        FIXTURE,
      );

      for (const goal of goals) {
        expect(goal.rules.includes('a1') && goal.rules.includes('b1')).toBe(
          false,
        );

        if (goal.rules.includes('a2')) {
          expect(orderedIds(goal)).not.toContain('prod-milk-tea');
          expect(orderedIds(goal)).not.toContain('prod-milk-green');
        }
      }

      expect(goals.some((goal) => goal.rules.includes('a2'))).toBe(true);
    });

    it('filters rules whose preconditions fail before picking', () => {
      const { coverage } = generateGoals(
        config(
          {
            groups: [
              group('landmines', [
                { id: 'remove', ops: [{ op: 'removeItem' }] },
                { id: 'clear', ops: [{ op: 'clearAndRestart' }] },
                { id: 'question', ops: [{ op: 'insertQuestion' }] },
                { id: 'needs_missing', requires: ['feature:similar_name'] },
              ]),
            ],
          },
          [1, 1],
        ),
        BIG_MENU,
      );

      expect(coverage.rules).toMatchObject({ remove: 0, clear: 0 });
    });
  });

  describe('products and options', () => {
    it('picks no product again before every orderable one has been', () => {
      const { goals, coverage } = generateGoals(config(), FIXTURE);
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
        config({ cases: { sampled: 40 }, groups: [OPTIONS_GROUP] }),
        FIXTURE,
      );

      expect(coverage.optionPairs).toHaveLength(10);

      for (const pair of coverage.optionPairs) {
        expect(pair.onMenu).toBe(true);
        expect(pair.count).toBeGreaterThan(0);
      }
    });

    it('orders a large quantity outright when the menu draw allows it', () => {
      const { goals, coverage } = generateGoals(
        config({
          items: {
            sizes: [{ id: 'only', lines: [2, 2], weight: 1 }],
            qty: [{ value: 12, weight: 1 }],
          },
        }),
        FIXTURE,
      );

      expect(coverage.quantities).toEqual({ 12: 40 });

      for (const goal of goals) {
        expect(goal.steps).toHaveLength(1);
        expect(goal.steps[0]!.text).toContain(' x12');
        expect(carts(goal)[0]!.map((line) => line.quantity)).toEqual([12, 12]);
      }
    });

    it('leaves optional choices empty half the time, and rarely takes the most', () => {
      const { coverage } = generateGoals(
        config({ cases: { sampled: 200 }, groups: [OPTIONS_GROUP] }),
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
        config({ groups: [OPTIONS_GROUP] }),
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
          const line = carts(goal)
            .at(-1)!
            .find((l) => l.productId === answer.productId)!;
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

    it('never orders sold-out items except by sold-out rules', () => {
      const { goals } = generateGoals(
        config({ cases: { sampled: 60 }, groups: [END_GROUP] }, [1, 3]),
        FIXTURE,
      );
      const soldOutGoals = goals.filter((goal) => goal.endType === 'sold_out');
      const mentions = (goal: SimulatorGoal) =>
        goal.steps.some((step) => /香雞排|大辣/.test(step.text));

      expect(soldOutGoals.length).toBeGreaterThan(0);
      expect(soldOutGoals.every(mentions)).toBe(true);
      expect(goals.filter(mentions)).toEqual(soldOutGoals);

      for (const goal of goals) {
        const json = JSON.stringify([carts(goal), goal.answers ?? []]);
        expect(json).not.toContain('prod-fried-chicken');
        expect(json).not.toContain('opt-spice-hot');
      }
    });

    it('ends abandon goals empty and leaves question goals unchanged', () => {
      const { goals } = generateGoals(config({ groups: [END_GROUP] }), FIXTURE);

      for (const goal of goals) {
        if (goal.endType === 'abandon') {
          expect(goal.steps.at(-1)).toMatchObject({
            kind: 'end',
            expectedCart: [],
          });
        }

        if (goal.endType === 'question') {
          expect(goal.steps).toMatchObject([
            { kind: 'question', expectedCart: [] },
          ]);
        }
      }
    });
  });

  describe('order size and turn limit', () => {
    it('draws sizes by their weights', () => {
      const { coverage } = generateGoals(
        config({
          cases: { sampled: 100 },
          items: {
            sizes: [
              { id: 'small', lines: [1, 2], weight: 70 },
              { id: 'medium', lines: [3, 5], weight: 25 },
              { id: 'large', lines: [6, 10], weight: 5 },
            ],
          },
        }),
        BIG_MENU,
      );

      expect(coverage.sizes).toEqual({ small: 70, medium: 25, large: 5 });
    });

    it('grows with the order, within 30 and 100', () => {
      const limit = (lines: number) =>
        generateGoals(
          config(
            {
              cases: { sampled: 1 },
              groups: [
                group('d', [{ id: 'one', set: { delivery: 'one_by_one' } }]),
              ],
            },
            [lines, lines],
          ),
          BIG_MENU,
        ).goals[0]!.maxTurns;

      expect([limit(1), limit(10), limit(25)]).toEqual([30, 60, 100]);
      expect(
        generateGoals(config({ maxTurns: 12 }), BIG_MENU).goals[0]!.maxTurns,
      ).toBe(12);
    });

    it('degrades on a menu smaller than the order, or an empty one', () => {
      const large = config({}, [6, 10]);
      const small = generateGoals(large, menuOf([product('only')]));

      expect(orderedIds(small.goals[0]!)).toEqual(['only']);
      expect(small.coverage.cappedByMenu).toBe(20);

      const empty = generateGoals(
        { ...large, groups: [END_GROUP] },
        menuOf([]),
      );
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

      expect(carts(goals[0]!).at(-1)).toEqual([
        { productId: 'a', quantity: expect.any(Number) },
      ]);
      expect(coverage.unorderable.map((p) => p.id)).toEqual(['b']);
    });
  });

  describe('landmine primitives', () => {
    function run(op: NonNullable<Rule['ops']>[number], menu = FIXTURE) {
      const batch = generateGoals(
        config(
          {
            groups: [
              group('landmines', [{ id: 'mine', ops: [op] }], {
                tag: 'landmine',
              }),
              group('d', [
                { id: 'all', set: { delivery: 'all_at_once' } },
                { id: 'one', set: { delivery: 'one_by_one' } },
              ]),
              OPTIONS_GROUP,
            ],
          },
          [3, 3],
        ),
        menu,
      );
      expectParsable(batch);

      return batch.goals.map((goal) => {
        expect(goal.rules).toContain('mine');
        expect(goal.knobs.delivery).toBe('one_by_one');
        const index = goal.steps.findIndex((step) => step.kind !== 'order');
        expect(index).toBeGreaterThan(0);

        return {
          goal,
          step: goal.steps[index]!,
          before: goal.steps[index - 1]!.expectedCart!,
          after: goal.steps[index]!.expectedCart!,
          later: goal.steps.slice(index + 1),
        };
      });
    }

    it('clearAndRestart empties the cart and orders what is left', () => {
      for (const { after, later } of run({ op: 'clearAndRestart' })) {
        expect(after).toEqual([]);
        expect(later.length).toBeGreaterThan(0);
        expect(later.at(-1)!.expectedCart).toHaveLength(later.length);
      }
    });

    it('replaceItem swaps one line for a product not in the goal', () => {
      for (const { before, after, goal } of run({
        op: 'replaceItem',
        target: 'random',
      })) {
        const kept = before.map((l) => l.productId);
        const added = after.filter((l) => !kept.includes(l.productId));

        expect(after).toHaveLength(before.length);
        expect(added).toHaveLength(1);
        expect(carts(goal).at(-1)).toHaveLength(3);
      }
    });

    it('removeItem drops one line', () => {
      for (const { before, after } of run({ op: 'removeItem' })) {
        expect(after).toEqual(before.slice(0, -1));
      }
    });

    it.each([
      [{ op: 'changeQuantity', value: 1 } as const, 1],
      [{ op: 'changeQuantity', value: -1 } as const, -1],
    ])('%o changes one quantity', (op, delta) => {
      for (const { before, after } of run(op)) {
        expect(after.at(-1)!.quantity).toBe(before.at(-1)!.quantity + delta);
        expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
      }
    });

    it('setQuantity sets the quantity', () => {
      for (const { after, step } of run({ op: 'setQuantity', value: 5 })) {
        expect(after.at(-1)!.quantity).toBe(5);
        expect(step.text).toContain('改成5');
      }
    });

    it.each(['last', 'random'] as const)(
      'setQuantity with from orders one item at it, then changes that item (%s)',
      (target) => {
        for (const { before, after, step } of run({
          op: 'setQuantity',
          target,
          from: 4,
          value: 12,
        })) {
          const index = before.findIndex((line) => line.quantity === 4);

          expect(before.filter((line) => line.quantity === 4)).toHaveLength(1);
          expect(after[index]).toEqual({ ...before[index], quantity: 12 });
          expect(after.toSpliced(index, 1)).toEqual(before.toSpliced(index, 1));
          expect(step.text).toContain('12');
        }
      },
    );

    it('rejects a setQuantity that changes nothing', () => {
      const op = { op: 'setQuantity', from: 3, value: 3 } as const;

      expect(
        generatorConfigSchema.safeParse(
          config({ groups: [group('g', [{ id: 'same', ops: [op] }])] }),
        ).success,
      ).toBe(false);
    });

    it('changeOption changes one option, which was said up front', () => {
      for (const { goal, before, after } of run({
        op: 'changeOption',
        target: 'random',
      })) {
        const changed = after.filter(
          (line, index) =>
            JSON.stringify(line) !== JSON.stringify(before[index]),
        );
        expect(changed).toHaveLength(1);

        const old = before.find((l) => l.productId === changed[0]!.productId)!;
        const removed = old.optionIds!.filter(
          (id) => !changed[0]!.optionIds!.includes(id),
        );
        expect(removed).toHaveLength(1);

        // Another product may hold back the same option.
        const answers = (goal.answers ?? []).filter(
          (answer) => answer.productId === old.productId,
        );

        for (const answer of answers) {
          expect(answer.optionIds).not.toContain(removed[0]);
        }
      }
    });

    it('insertQuestion leaves the cart as it was', () => {
      for (const { step, before, after } of run({ op: 'insertQuestion' })) {
        expect(step.kind).toBe('question');
        expect(after).toEqual(before);
      }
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

  describe('example configs', () => {
    it.each(['smallOrders', 'largeOrders'])(
      '%s draws goals the contract accepts, on any menu',
      (name) => {
        const example = JSON.parse(
          readFileSync(
            new URL(
              `../src/modules/aiOrdering/evaluation/generator/examples/${name}.json`,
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
      },
    );
  });
});
