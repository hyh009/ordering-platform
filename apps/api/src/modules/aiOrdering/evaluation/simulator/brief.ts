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
  /** Added when a step has the guest do something besides ordering. */
  deliveryException: string;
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
    say_all: '點東西時把甜度、冰塊、辣度、加料等選項一起講清楚。',
    wait_to_be_asked:
      '點東西時，只有步驟裡替那樣商品指定的選項才一起講；其他的先不要講，等助理問了再回答；沒有列給你的加料就回答不用。要離開前，還在購物車裡的東西，如果有助理一直沒問到的選項，自己提出來。',
  },
  endType: {
    complete:
      '該做的事都做完、購物車和你要的內容完全一樣（不多也不少）後，就離開對話。',
    abandon:
      '最後你決定不買了，請助理把你加的東西全部取消。購物車清空後就離開對話。',
    question: '你只是想問問題。得到答案後就離開對話。',
    sold_out:
      '你想點的東西可能賣完了。如果助理說賣完，除非步驟另外寫了做法，那一樣就不要了。購物車和你要的其他內容完全一樣後，就離開對話。',
  },
  screenTitle: '畫面上的東西：',
  screen: [
    '- 助理提出「提案」時，畫面上會出現「提案卡片」，列出每樣商品和它的選項；必選的選項還沒選時會標示「尚未選擇」，沒選完就不能接受。你可以接受、拒絕（同時說你想改成什麼），或直接打字跟助理說（打字就不再處理這張卡片）。',
    '- 助理給「選項按鈕」時，要按的話就只回按鈕上一字不差的文字；也可以直接打字回答。',
    '- 你看得到自己的購物車，用它確認助理有沒有做對。',
  ],
  formatTitle: '怎麼回覆：',
  format: [
    '- 直接打你要傳給助理的話，就像在手機上打字，不要加說明、標籤或引號。',
    '- 要離開對話時，在最後加上 [END]；只想離開、不說話時，只回 [END]。',
    '- 回應提案卡片時，用單獨一行的標記：',
    '  [ACCEPT] 接受提案。接受時不要加其他話（旁邊的文字不會送給助理）。',
    '  [REJECT] 拒絕提案，並在同一則回覆裡寫上你想改成什麼（那段話會送給助理）。只回 [REJECT] 不會送出。',
    '  [PICK 商品 > 選項名稱 > 選項內容] 替卡片上的商品選一個選項（已經填好的也可以改），名稱都照卡片上寫的；一個選項要選多個內容時，每個內容各寫一行；選項要和 [ACCEPT] 一起回。',
    '  例：[PICK 咖哩飯 > 辣度 > 小辣] 加一行 [ACCEPT]。',
    '- 不想按卡片、想跟助理說話時，就直接打字，不要寫上面這些標記。',
  ],
};

const EN: BriefText = {
  role: "You are a restaurant customer ordering on your phone, texting with the store's AI ordering assistant. You are only the customer: do not play the assistant and do not mention testing.",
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
    say_all:
      'When you order, state sweetness, ice, spice and toppings up front.',
    wait_to_be_asked:
      'When you order, say only the options a step picks for that item; leave the others out and wait to be asked; decline any extra not listed for you. Before you leave, bring up yourself any choice the assistant never asked about for items still in your cart.',
  },
  endType: {
    complete:
      'Once everything is done and your cart holds exactly what you want, no more and no less, leave the conversation.',
    abandon:
      'In the end you decide not to buy: ask the assistant to remove everything you added. Once your cart is empty, leave the conversation.',
    question: 'You only want answers. Once answered, leave the conversation.',
    sold_out:
      'What you want may be sold out. If the assistant says so, drop that item unless a step says otherwise. Once your cart holds exactly the rest of what you want, leave the conversation.',
  },
  screenTitle: 'What is on screen:',
  screen: [
    '- When the assistant makes a proposal, a proposal card shows each item with its choices; a required choice you have not made is marked "not chosen", and the card cannot be accepted until it is. You may accept it, reject it while saying what you want instead, or just type to the assistant (typing leaves this card unanswered).',
    '- When the assistant shows option buttons, reply with the exact button text to press one, or just type your answer.',
    '- You can see your own cart; use it to check the assistant got it right.',
  ],
  formatTitle: 'How to reply:',
  format: [
    '- Type only what you send to the assistant, as you would on your phone: no notes, labels or quotes.',
    '- To leave, end your message with [END]; to leave without saying anything, reply with just [END].',
    '- To answer a proposal card, write marker lines:',
    '  [ACCEPT] accepts the proposal. Add nothing else when you accept (other text is not sent to the assistant).',
    '  [REJECT] rejects it; in the same reply, write what you want instead (that text is sent to the assistant). A bare [REJECT] is not sent.',
    '  [PICK item > choice > option] picks an option for an item on the card (also one already filled in), with the names as the card writes them; to pick several options for one choice, write one line each; a pick goes together with [ACCEPT].',
    '  Example: [PICK Curry Rice > Spice > Mild] plus a line [ACCEPT].',
    '- If you would rather talk to the assistant than press the card, just type, with none of these markers.',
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
    ...(goal.steps.some((step) => step.kind === 'landmine')
      ? [text.deliveryException]
      : []),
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
