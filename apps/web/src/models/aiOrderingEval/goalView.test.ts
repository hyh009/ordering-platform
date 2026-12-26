import { describe, expect, it } from 'vitest';

import { toEvalGoalView } from './goalView';

import type { EvalMenuNames } from './menuNames';
import type { EvalGoal } from './types';

const names: EvalMenuNames = {
  product: (id) => `product ${id}`,
  modifier: (id) => `modifier ${id}`,
  option: (id) => `option ${id}`,
};

const goal = (patch: Partial<EvalGoal>): EvalGoal => ({
  id: 'eval-001',
  source: 'sampled',
  seed: 1,
  locale: 'zh-TW',
  rules: [],
  knobs: {
    delivery: 'all_at_once',
    naming: 'exact',
    tone: 'polite',
    options: 'say_all',
  },
  endType: 'complete',
  steps: [],
  ...patch,
});

const line = (productId: string, quantity: number) => ({ productId, quantity });

describe('toEvalGoalView', () => {
  it('splits the list to buy from what happens along the way', () => {
    const view = toEvalGoalView(
      goal({
        steps: [
          { kind: 'order', text: 'order', expectedCart: [line('tea', 1)] },
          {
            kind: 'landmine',
            text: 'one more',
            expectedCart: [line('tea', 2)],
          },
          { kind: 'question', text: 'ask' },
        ],
        answers: [{ productId: 'tea', modifierId: 'ice', optionIds: ['less'] }],
      }),
      names,
    );

    expect(view.list).toEqual([
      { name: 'product tea', quantity: 2, options: [] },
    ]);
    expect(view.alongTheWay).toEqual(['one more', 'ask']);
    expect(view.answers).toEqual([
      {
        product: 'product tea',
        modifier: 'modifier ice',
        options: ['option less'],
      },
    ]);
  });

  it('keeps the closing wish for a sold-out item along the way', () => {
    const view = toEvalGoalView(
      goal({
        endType: 'sold_out',
        steps: [
          { kind: 'order', text: 'order', expectedCart: [line('tea', 1)] },
          { kind: 'order', text: 'also the pie' },
        ],
      }),
      names,
    );

    expect(view.alongTheWay).toEqual(['also the pie']);
  });

  it('shows the whole script of a pinned goal, and no list without a cart', () => {
    const view = toEvalGoalView(
      goal({
        source: 'pinned',
        endType: 'question',
        steps: [{ kind: 'order', text: 'script' }],
      }),
      names,
    );

    expect(view.list).toBeNull();
    expect(view.alongTheWay).toEqual(['script']);
  });
});
