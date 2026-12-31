/**
 * The rules and groups that ship with the server: the read-only examples a
 * run can use as they are, and copy from.
 */

import type {
  AiOrderingEvalGroup,
  AiOrderingEvalRule,
  AiOrderingEvalRuleAction,
} from '@repo/shared';

const rule = (
  id: string,
  name: string,
  action: AiOrderingEvalRuleAction,
): AiOrderingEvalRule => ({ id, name, action });

/**
 * In the goals' language: the admin API draws zh-TW goals.
 *
 * A change starts from a wrong or extra item, never from too little, so it
 * works for a list of one item x1. It waits for the cart, or the guest corrects
 * itself in one message and no cart change is tested.
 */
const instruction = (
  id: string,
  name: string,
  text: string,
  needsOptions?: boolean,
): AiOrderingEvalRule =>
  rule(id, name, {
    kind: 'instruction',
    text,
    ...(needsOptions ? { needsOptions } : {}),
  });

const GROUPED: { id: string; name: string; rules: AiOrderingEvalRule[] }[] = [
  {
    id: 'orders',
    name: 'Orders',
    rules: [
      rule('complete', 'Plain order', { kind: 'plain' }),
      rule('sold_out', 'Order a sold-out item', { kind: 'sold_out' }),
    ],
  },
  {
    id: 'order_size',
    name: 'Order size',
    rules: [
      rule('items_1_2', '1–2 items', { kind: 'order_size', min: 1, max: 2 }),
      rule('items_3_5', '3–5 items', { kind: 'order_size', min: 3, max: 5 }),
      rule('items_6_10', '6–10 items', {
        kind: 'order_size',
        min: 6,
        max: 10,
      }),
    ],
  },
  {
    id: 'delivery',
    name: 'Delivery',
    rules: [
      rule('all_at_once', 'All at once', {
        kind: 'style',
        style: 'delivery',
        value: 'all_at_once',
      }),
      rule('one_by_one', 'One by one', {
        kind: 'style',
        style: 'delivery',
        value: 'one_by_one',
      }),
    ],
  },
  {
    id: 'naming',
    name: 'Naming',
    rules: [
      rule('exact_names', 'Exact names', {
        kind: 'style',
        style: 'naming',
        value: 'exact',
      }),
      rule('casual_names', 'Casual names', {
        kind: 'style',
        style: 'naming',
        value: 'casual',
      }),
    ],
  },
  {
    id: 'tone',
    name: 'Tone',
    rules: [
      rule('polite', 'Polite', {
        kind: 'style',
        style: 'tone',
        value: 'polite',
      }),
      rule('brief', 'Brief', { kind: 'style', style: 'tone', value: 'brief' }),
      rule('chatty', 'Chatty', {
        kind: 'style',
        style: 'tone',
        value: 'chatty',
      }),
    ],
  },
  {
    id: 'options',
    name: 'Options',
    rules: [
      rule('say_all', 'Say options up front', {
        kind: 'style',
        style: 'options',
        value: 'say_all',
      }),
      rule('wait_to_be_asked', 'Wait to be asked about options', {
        kind: 'style',
        style: 'options',
        value: 'wait_to_be_asked',
      }),
    ],
  },
  {
    id: 'changes',
    name: 'Changes of mind',
    rules: [
      instruction(
        'clear_and_restart',
        'Clear and start over',
        '點的東西按接受、在購物車裡看到之後，請助理清空購物車一次，再重新點',
      ),
      instruction(
        'replace_item',
        'Replace an item',
        '其中一樣先點成菜單上的另一道菜（可以問助理有什麼），按接受、在購物車裡看到之後，再請助理換成要買的',
      ),
      instruction(
        'remove_item',
        'Remove an item',
        '多點一道最後清單裡沒有的菜（可以問助理有什麼），按接受、在購物車裡看到之後，再請助理拿掉',
      ),
      instruction(
        'one_more_one_less',
        'One more, then one less',
        '其中一樣按接受、在購物車裡看到之後，請助理再加一份；再按接受、看到數量變了之後，又請助理少一份（不說總共幾份）',
      ),
      instruction(
        'set_quantity',
        'Set a new quantity',
        '其中一樣先點錯數量，按接受、在購物車裡看到之後，再跟助理說總共要幾份',
      ),
      instruction(
        'change_option',
        'Change an option',
        '有選項的其中一樣先選別的選項，按接受、在購物車裡看到之後，再請助理改成要買的選項',
        true,
      ),
      instruction(
        'insert_question',
        'Ask a question mid-order',
        '點餐途中，問某一樣商品的問題，聽完回答再繼續',
      ),
    ],
  },
];

export const BUILT_IN_RULES: readonly AiOrderingEvalRule[] = GROUPED.flatMap(
  (group) => group.rules,
);

export const BUILT_IN_GROUPS: readonly AiOrderingEvalGroup[] = GROUPED.map(
  ({ id, name, rules }) => ({ id, name, ruleIds: rules.map((r) => r.id) }),
);
