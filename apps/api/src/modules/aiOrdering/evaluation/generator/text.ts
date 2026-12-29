/**
 * What a sampled step says: what the guest wants to end up with, and what to do
 * along the way. How it is said is the simulated guest's job, through the knobs.
 */

import type { SupportedLocale } from '@repo/shared';

export type ItemText = {
  name: string;
  quantity: number;
  /** Option names said up front. */
  options: string[];
};

export type StepTemplates = {
  /** `continued`: a later part of a list too long for one step. */
  list(items: ItemText[], continued: boolean): string;
  /** No menu names: a guest who needs another product asks the assistant. */
  instruction(text: string): string;
  soldOut(item: ItemText): string;
};

/** No measure word: the menu has none, and the guest can pick its own. */
const zhItem = ({ name, quantity, options }: ItemText) =>
  `${name} x${quantity}${options.length ? `（${options.join('、')}）` : ''}`;

const enItem = ({ name, quantity, options }: ItemText) =>
  `${quantity} x ${name}${options.length ? ` (${options.join(', ')})` : ''}`;

/**
 * One line per product, indented under the step's number, so options stay with
 * their product. Dashes, not numbers: the brief's numbers are an order to follow.
 */
const zhListLine = ({ name, quantity, options }: ItemText) =>
  `\n   - ${name} x${quantity}${options.length ? `：${options.join('、')}` : ''}`;

const enListLine = ({ name, quantity, options }: ItemText) =>
  `\n   - ${quantity} x ${name}${options.length ? `: ${options.join(', ')}` : ''}`;

export const STEP_TEMPLATES: Record<SupportedLocale, StepTemplates> = {
  'zh-TW': {
    list: (items, continued) =>
      `最後要買的${continued ? '還有' : '是'}：${items.map(zhListLine).join('')}`,
    instruction: (text) => `點餐途中的一次性任務：${text}`,
    soldOut: (item) => `想點 ${zhItem(item)}，賣完就算了`,
  },
  en: {
    list: (items, continued) =>
      `${continued ? 'You also want to end up with' : 'What you want to end up with'}:${items.map(enListLine).join('')}`,
    instruction: (text) => `One-off task while ordering: ${text}`,
    soldOut: (item) =>
      `You would like ${enItem(item)}; if it is sold out, let it go`,
  },
};
