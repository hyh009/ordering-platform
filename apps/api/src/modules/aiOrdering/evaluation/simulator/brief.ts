/**
 * The simulated guest's standing instructions, rendered by code from the goal.
 *
 * The model runs at temperature 0, so variety between conversations has to come
 * from here: the seed picks among phrasing variants. Same seed, same brief;
 * that is what makes a conversation re-runnable.
 *
 * Expected carts never reach this text: the brief tells the guest what it
 * wants, not what the right answer looks like. The turn prompt of some goals
 * does say how the cart differs from the expected one (view.ts).
 */

import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorGoal,
  SimulatorKnobs,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/**
 * mulberry32: small, fast and well spread from the first draw. The prototype's
 * LCG gave neighbouring seeds the same first pick.
 */
export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(random: () => number, values: readonly T[]): T {
  return values[Math.floor(random() * values.length)] as T;
}

type BriefText = {
  role: string;
  stepsTitle: string;
  answersTitle: string;
  answerLine: (product: string, modifier: string, options: string) => string;
  delivery: Record<SimulatorKnobs['delivery'], string>;
  /** Added when a step has the guest do something besides ordering. */
  deliveryException: string;
  naming: Record<SimulatorKnobs['naming'], string>;
  tone: Record<SimulatorKnobs['tone'], readonly string[]>;
  options: Record<SimulatorKnobs['options'], string>;
  endType: Record<SimulatorGoal['endType'], string>;
  repliesTitle: string;
  /** What an assistant reply may be and what to do with each, then ending. */
  replies: string[];
  formatTitle: string;
  format: string[];
  /** Added to the format for a goal with a one-off task, by its number. */
  notes: (task: number) => string[];
};

const ZH_TW: BriefText = {
  role: '你是一位在餐廳用手機點餐的顧客，正在跟店家的 AI 點餐助理用文字對話。',
  stepsTitle:
    '你這次要做的事（順序和時機自己決定；如果是一步一步的操作指示，就照編號順序做）：',
  answersTitle:
    '你最後要的選項（助理問到時照這樣回答；步驟要你先選別的時除外）：',
  answerLine: (product, modifier, options) =>
    `- ${product} 的${modifier}：${options}`,
  delivery: {
    all_at_once: '第一句話就把要點的東西一次講完。',
    one_by_one: '一次只講一樣東西，助理處理好再講下一樣。',
  },
  deliveryException: '上面這點，步驟要你另外做的事除外：那些照步驟做。',
  naming: {
    exact: '品項用菜單上的完整名稱。',
    casual: '品項用一般人口語的簡稱，不一定是菜單上的完整名稱。',
  },
  tone: {
    polite: ['語氣客氣有禮。', '說話客氣，偶爾說謝謝。', '有禮貌但不囉嗦。'],
    brief: ['話很少，能短就短。', '像在趕時間，只講重點。', '用很短的句子。'],
    chatty: [
      '比較愛聊天，偶爾多說一兩句無關的話。',
      '語氣輕鬆，像在跟店員閒聊。',
      '會順便問一些小問題。',
    ],
  },
  options: {
    say_all: '點每樣東西時，把你要的選項一起講清楚。',
    wait_to_be_asked:
      '點東西時，只有步驟裡替那樣商品指定的選項才一起講；其他的先不要講，等助理問了再回答；助理問要不要多加沒有列給你的東西，就回答不用。要結束前，還在購物車裡的東西，如果有助理一直沒問到的選項，自己提出來。',
  },
  endType: {
    complete:
      '該做的事都做完、購物車和你要的內容完全一樣（不多也不少）後，就送出訂單。',
    abandon:
      '最後你決定不買了，請助理把你加的東西全部取消。購物車清空後就結束對話。',
    question: '你只是想問問題。得到答案後就結束對話。',
    sold_out:
      '如果助理說賣完，除非步驟另外寫了做法，那一樣就不要了。其他要買的都在購物車裡後，就送出訂單；如果沒有東西可以買，就結束對話。',
  },
  repliesTitle: '助理每次回覆會是下面 1～4 其中一種：',
  replies: [
    '1. 純文字：直接打字回。',
    '2. 提案卡：列出要幫你加、改或刪的商品。',
    '   - 內容都對，選項也都選好了：只回 [ACCEPT]。',
    '   - 有標「尚未選擇」的必選選項：照提案卡下面寫的方式回。',
    '   - 不對、不想要、或想先問問題：直接打字說。',
    '3. 選項題：照其中一個選項的字回，或直接打字。',
    '4. 商品清單：打字說你要哪個，或繼續問。',
    '5. 要買的都在購物車裡了：只回 [SUBMIT]，送出訂單並結束對話。',
    '6. 沒有要買東西：只回 [END]，結束對話。',
    '7. 同一件事你已經要求至少 3 次，助理給的卡片內容還是不對，或一直沒有照你說的處理：只回 [GIVEUP]，放棄並結束對話。',
  ],
  formatTitle: '怎麼回覆：',
  format: ['- 當作你在跟店員對話，一次說一則你現在要說的話。'],
  notes: (task) => [
    `- 第 ${task} 項的一次性任務做到一半時，在回覆最後加一行筆記，寫接下來要補做什麼，例如：[NOTE] 第 ${task} 項還沒做完：那道菜要再請助理少一份`,
    `- 補做完後，再加一行筆記，例如：[NOTE] 第 ${task} 項做完了：那道菜多加的那一份已經拿掉`,
    '- 筆記會全部留著給你看；寫了「做完了」的任務不用再做',
  ],
};

const EN: BriefText = {
  role: "You are a restaurant customer ordering on your phone, texting with the store's AI ordering assistant.",
  stepsTitle:
    'What you do this time (you decide the order and timing; step-by-step actions are done in numbered order):',
  answersTitle:
    'The options you want in the end (answer with these when asked, unless a step has you choose something else first):',
  answerLine: (product, modifier, options) =>
    `- ${modifier} for ${product}: ${options}`,
  delivery: {
    all_at_once: 'Say everything you want in your first message.',
    one_by_one:
      'Ask for one thing per message, and wait for it to be handled before the next.',
  },
  deliveryException:
    'That does not apply to anything else a step has you do: do that as the step says.',
  naming: {
    exact: 'Use the full menu names.',
    casual: 'Use the short names people say, not always the full menu name.',
  },
  tone: {
    polite: [
      'Be polite.',
      'Be courteous and say thanks now and then.',
      'Polite, not wordy.',
    ],
    brief: [
      'Say as little as you can.',
      'You are in a hurry: only the essentials.',
      'Use very short sentences.',
    ],
    chatty: [
      'Be chatty; add an unrelated line now and then.',
      'Relaxed, like chatting with staff.',
      'Ask small side questions along the way.',
    ],
  },
  options: {
    say_all: 'When you order an item, state the options you want for it.',
    wait_to_be_asked:
      'When you order, say only the options a step picks for that item; leave the others out and wait to be asked; decline any extra not listed for you. Before you finish, bring up yourself any choice the assistant never asked about for items still in your cart.',
  },
  endType: {
    complete:
      'Once everything is done and your cart holds exactly what you want, no more and no less, submit the order.',
    abandon:
      'In the end you decide not to buy: ask the assistant to remove everything you added. Once your cart is empty, end the conversation.',
    question: 'You only want answers. Once answered, end the conversation.',
    sold_out:
      'If the assistant says something is sold out, drop that item unless a step says otherwise. Once the other things you want to buy are in your cart, submit the order. If there is nothing you can buy, end the conversation.',
  },
  repliesTitle: 'Each reply from the assistant is one of 1-4 below:',
  replies: [
    '1. Plain text: type your answer.',
    '2. Proposal card: lists the items to add, change or remove for you.',
    '   - Everything is right and every choice is made: reply with just [ACCEPT].',
    '   - A required choice is marked "not chosen": answer as written under the proposal card.',
    '   - Wrong, unwanted, or you want to ask something first: just type it.',
    '3. Option question: reply with the text of one option, or just type.',
    '4. Product list: type which one you want, or keep asking.',
    '5. Everything you want to buy is in your cart: reply with just [SUBMIT] to submit the order and end the conversation.',
    '6. Nothing to buy: reply with just [END] to end the conversation.',
    "7. You have asked for the same thing at least 3 times and the assistant's card is still wrong, or it still has not handled what you said: reply with just [GIVEUP] to give up and end the conversation.",
  ],
  formatTitle: 'How to reply:',
  format: [
    '- Talk as if you were speaking with a member of staff, one message at a time.',
  ],
  notes: (task) => [
    `- When the one-off task in step ${task} is half done, end your reply with a line noting what you still have to do, for example: [NOTE] step ${task} not done yet: ask to take one of that dish off`,
    `- Once it is finished, add a line again, for example: [NOTE] step ${task} done: the extra one of that dish is gone`,
    '- All your notes are kept and shown to you; a task noted as done need not be done again',
  ],
};

/**
 * The number, as the brief lists it, of the one-off task the guest does on the
 * way to the final cart. Its guest keeps a note of what is left of it. A
 * sampled goal has one at most.
 */
export function oneOffTaskNumber(goal: SimulatorGoal): number | undefined {
  const index = goal.steps.findIndex((step) => step.kind === 'landmine');

  return index < 0 ? undefined : index + 1;
}

export function renderSimulatorBrief(
  goal: SimulatorGoal,
  menu: SimulatorMenu,
): string {
  const text = goal.locale === 'en' ? EN : ZH_TW;
  const random = createSeededRandom(goal.seed);
  const task = oneOffTaskNumber(goal);
  const lines: string[] = [text.role, '', text.stepsTitle];

  goal.steps.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.text}`);
  });

  if (goal.answers?.length) {
    lines.push('', text.answersTitle);

    for (const answer of goal.answers) {
      lines.push(
        text.answerLine(
          menu.productName(answer.productId),
          menu.modifierName(answer.modifierId),
          answer.optionIds.map((id) => menu.optionName(id)).join(', '),
        ),
      );
    }
  }

  lines.push(
    '',
    text.delivery[goal.knobs.delivery],
    ...(task ? [text.deliveryException] : []),
    text.naming[goal.knobs.naming],
    pick(random, text.tone[goal.knobs.tone]),
    text.options[goal.knobs.options],
    text.endType[goal.endType],
    '',
    text.repliesTitle,
    ...text.replies,
    '',
    text.formatTitle,
    ...text.format,
    ...(task ? text.notes(task) : []),
  );

  return lines.join('\n');
}
