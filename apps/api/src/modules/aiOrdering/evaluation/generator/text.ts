/**
 * What a sampled step says: only what the guest wants. How it is said is the
 * simulated guest's job, through the knobs.
 */

import type { SupportedLocale } from '@repo/shared';

export type ItemText = {
  name: string;
  quantity: number;
  measure: string;
  /** Option names said up front. */
  options: string[];
};

export type StepTemplates = {
  order(items: ItemText[]): string;
  clear: string;
  replace(from: string, to: ItemText): string;
  remove(name: string): string;
  changeQuantity(name: string, delta: number, measure: string): string;
  setQuantity(name: string, quantity: number, measure: string): string;
  changeOption(name: string, modifier: string, option: string): string;
  questions: readonly ((name: string) => string)[];
  abandon: string;
};

const ZH_DIGITS = [
  '',
  '一',
  '兩',
  '三',
  '四',
  '五',
  '六',
  '七',
  '八',
  '九',
  '十',
];

const zhCount = (quantity: number) => ZH_DIGITS[quantity] ?? String(quantity);

const zhItem = ({ name, quantity, measure, options }: ItemText) =>
  `${zhCount(quantity)}${measure}${name}${options.length ? `（${options.join('、')}）` : ''}`;

const enItem = ({ name, quantity, options }: ItemText) =>
  `${quantity} x ${name}${options.length ? ` (${options.join(', ')})` : ''}`;

export const STEP_TEMPLATES: Record<SupportedLocale, StepTemplates> = {
  'zh-TW': {
    order: (items) => `點${items.map(zhItem).join('、')}`,
    clear: '前面點的全部取消，重新點',
    replace: (from, to) => `把${from}換成${zhItem(to)}`,
    remove: (name) => `${name}不要了`,
    changeQuantity: (name, delta, measure) =>
      `${name}${delta > 0 ? '再加' : '少'}${zhCount(Math.abs(delta))}${measure}`,
    setQuantity: (name, quantity, measure) =>
      `${name}改成${zhCount(quantity)}${measure}`,
    changeOption: (name, modifier, option) =>
      `${name}的${modifier}改成${option}`,
    questions: [
      (name) => `問一下${name}多少錢`,
      (name) => `問一下${name}有哪些選項可以選`,
      (name) => `問一下${name}裡面有什麼`,
    ],
    abandon: '決定不買了，把點的東西全部取消',
  },
  en: {
    order: (items) => `Order ${items.map(enItem).join(', ')}`,
    clear: 'Cancel everything ordered so far and start over',
    replace: (from, to) => `Replace ${from} with ${enItem(to)}`,
    remove: (name) => `Remove ${name}`,
    changeQuantity: (name, delta) =>
      delta > 0 ? `Add ${delta} more ${name}` : `Take off ${-delta} ${name}`,
    setQuantity: (name, quantity) => `Make it ${quantity} of ${name}`,
    changeOption: (name, modifier, option) =>
      `Change the ${modifier} of ${name} to ${option}`,
    questions: [
      (name) => `Ask how much ${name} costs`,
      (name) => `Ask what options ${name} comes with`,
      (name) => `Ask what is in ${name}`,
    ],
    abandon: 'Decide not to buy and cancel everything ordered',
  },
};
