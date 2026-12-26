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

/** The available options of one listed product. */
export type ProductOptionsText = {
  name: string;
  modifiers: { name: string; options: string[] }[];
};

export type StepTemplates = {
  /** `continued`: a later part of a list too long for one step. */
  list(items: ItemText[], continued: boolean): string;
  /** The menu names let the guest act without inventing items. */
  instruction(
    text: string,
    others: string[],
    choices: ProductOptionsText[],
  ): string;
  soldOut(item: ItemText): string;
};

/** No measure word: the menu has none, and the guest can pick its own. */
const zhItem = ({ name, quantity, options }: ItemText) =>
  `${name} x${quantity}${options.length ? `（${options.join('、')}）` : ''}`;

const enItem = ({ name, quantity, options }: ItemText) =>
  `${quantity} x ${name}${options.length ? ` (${options.join(', ')})` : ''}`;

export const STEP_TEMPLATES: Record<SupportedLocale, StepTemplates> = {
  'zh-TW': {
    list: (items, continued) =>
      `最後要買的${continued ? '還有' : '是'}：${items.map(zhItem).join('、')}`,
    instruction: (text, others, choices) => {
      const names = [
        ...(others.length ? [`其他商品：${others.join('、')}`] : []),
        ...choices.map(
          ({ name, modifiers }) =>
            `${name}的選項：${modifiers
              .map((m) => `${m.name}（${m.options.join('、')}）`)
              .join('、')}`,
        ),
      ];

      return `過程中：${text}${names.length ? `\n菜單上有的${names.join('；')}` : ''}`;
    },
    soldOut: (item) => `想點 ${zhItem(item)}，賣完就算了`,
  },
  en: {
    list: (items, continued) =>
      `${continued ? 'You also want to end up with' : 'What you want to end up with'}: ${items.map(enItem).join(', ')}`,
    instruction: (text, others, choices) => {
      const names = [
        ...(others.length ? [`other items: ${others.join(', ')}`] : []),
        ...choices.map(
          ({ name, modifiers }) =>
            `options of ${name}: ${modifiers
              .map((m) => `${m.name} (${m.options.join(', ')})`)
              .join(', ')}`,
        ),
      ];

      return `Along the way: ${text}${names.length ? `\nOn the menu, ${names.join('; ')}` : ''}`;
    },
    soldOut: (item) =>
      `You would like ${enItem(item)}; if it is sold out, let it go`,
  },
};
