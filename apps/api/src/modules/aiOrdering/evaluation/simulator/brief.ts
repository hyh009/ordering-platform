/**
 * The simulated guest's standing instructions, rendered by code from the goal.
 *
 * The model runs at temperature 0, so variety between conversations has to come
 * from here: the seed picks among phrasing variants. Same seed, same brief;
 * that is what makes a conversation re-runnable.
 *
 * Expected carts never reach this text. The guest is told what it wants, never
 * what the right answer looks like.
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
  naming: Record<SimulatorKnobs['naming'], string>;
  tone: Record<SimulatorKnobs['tone'], readonly string[]>;
  options: Record<SimulatorKnobs['options'], string>;
  endType: Record<SimulatorGoal['endType'], string>;
  screenTitle: string;
  screen: string[];
  formatTitle: string;
  format: string[];
};

const ZH_TW: BriefText = {
  role: '你是一位在餐廳用手機點餐的顧客，正在跟店家的 AI 點餐助理用文字對話。你只是顧客，不要扮演助理，也不要解釋你在做測試。',
  stepsTitle: '你這次要做的事（照順序）：',
  answersTitle: '如果助理問到你沒說的選項，這樣回答：',
  answerLine: (product, modifier, options) =>
    `- ${product} 的${modifier}：${options}`,
  delivery: {
    all_at_once: '第一句話就把要點的東西一次講完。',
    one_by_one: '一次只講一樣東西，助理處理好再講下一樣。',
  },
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
    say_all: '點東西時把甜度、冰塊、辣度、加料等選項一起講清楚。',
    wait_to_be_asked: '點東西時先不要講選項，等助理問了再回答。',
  },
  endType: {
    complete: '購物車變成你要的內容後，就結束對話（status 設為 done）。',
    abandon:
      '最後你決定不買了，請助理把你加的東西全部取消。購物車清空後結束對話（status 設為 done）。',
    question: '你只是想問問題。得到答案後就結束對話（status 設為 done）。',
    sold_out:
      '你想點的東西可能賣完了。如果助理說賣完，就照步驟決定換別的或放棄；放棄時 status 設為 give_up。',
  },
  screenTitle: '畫面怎麼操作：',
  screen: [
    '- 助理提出「提案」時，畫面上會有「接受」「拒絕」按鈕。要按的話把 proposalDecision 設成 accept 或 reject；不按、直接打字就設成 ignore。',
    '- 助理給「選項按鈕」時，要按的話把 selectedOption 設成按鈕上一字不差的文字；也可以不按，直接打字。',
    '- 畫面上有提案還沒決定時，不能結束對話。',
    '- 你看得到自己的購物車，用它確認助理有沒有做對。',
  ],
  formatTitle: '每次只回一個 JSON 物件，不要有其他文字：',
  format: [
    '{',
    '  "message": "你要打給助理的話；只按按鈕時可以是空字串",',
    '  "requested": [{ "action": "add|update|remove|ask|other", "product": "品項名稱", "quantity": 1, "options": ["選項名稱"] }],',
    '  "currentStep": 1,',
    '  "proposalDecision": "accept|reject|ignore（只有畫面上有提案時才填）",',
    '  "selectedOption": "按鈕文字（只有按選項按鈕時才填）",',
    '  "status": "continue|done|give_up",',
    '  "reason": "一句話說明你為什麼這樣回"',
    '}',
    'requested 只列你這句話實際要求的東西；currentStep 是你現在在做第幾個步驟。',
  ],
};

const EN: BriefText = {
  role: "You are a restaurant customer ordering on your phone, texting with the store's AI ordering assistant. You are only the customer: do not play the assistant and do not mention testing.",
  stepsTitle: 'What you do this time (in order):',
  answersTitle:
    'If the assistant asks about an option you did not mention, answer:',
  answerLine: (product, modifier, options) =>
    `- ${modifier} for ${product}: ${options}`,
  delivery: {
    all_at_once: 'Say everything you want in your first message.',
    one_by_one:
      'Ask for one thing per message, and wait for it to be handled before the next.',
  },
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
    say_all:
      'When you order, state sweetness, ice, spice and toppings up front.',
    wait_to_be_asked:
      'When you order, leave options out and answer only when asked.',
  },
  endType: {
    complete:
      'Once your cart holds what you want, end the conversation (status done).',
    abandon:
      'In the end you decide not to buy: ask the assistant to remove everything you added. Once your cart is empty, end the conversation (status done).',
    question:
      'You only want answers. Once answered, end the conversation (status done).',
    sold_out:
      'What you want may be sold out. If the assistant says so, follow your steps to pick something else or give up; to give up, set status give_up.',
  },
  screenTitle: 'How the screen works:',
  screen: [
    '- When the assistant makes a proposal, Accept and Reject buttons show. To press one, set proposalDecision to accept or reject; to type instead, set it to ignore.',
    '- When the assistant shows option buttons, set selectedOption to the exact button text to press one, or just type.',
    '- You cannot end while a proposal is undecided.',
    '- You can see your own cart; use it to check the assistant got it right.',
  ],
  formatTitle: 'Reply with one JSON object and nothing else:',
  format: [
    '{',
    '  "message": "what you type to the assistant; may be empty when you only press a button",',
    '  "requested": [{ "action": "add|update|remove|ask|other", "product": "item name", "quantity": 1, "options": ["option name"] }],',
    '  "currentStep": 1,',
    '  "proposalDecision": "accept|reject|ignore (only when a proposal is on screen)",',
    '  "selectedOption": "button text (only when pressing an option button)",',
    '  "status": "continue|done|give_up",',
    '  "reason": "one line on why"',
    '}',
    'requested lists only what this message actually asks for; currentStep is the step you are on.',
  ],
};

export function renderSimulatorBrief(
  goal: SimulatorGoal,
  menu: SimulatorMenu,
): string {
  const text = goal.locale === 'en' ? EN : ZH_TW;
  const random = createSeededRandom(goal.seed);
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
    text.naming[goal.knobs.naming],
    pick(random, text.tone[goal.knobs.tone]),
    text.options[goal.knobs.options],
    text.endType[goal.endType],
    '',
    text.screenTitle,
    ...text.screen,
    '',
    text.formatTitle,
    ...text.format,
  );

  return lines.join('\n');
}
