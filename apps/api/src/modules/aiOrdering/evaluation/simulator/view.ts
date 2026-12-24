/**
 * What the simulated guest sees on each call: the conversation, its own cart,
 * and what is on screen, all as text and by name.
 *
 * Buttons are rendered as text because the guest model cannot press anything:
 * it writes markers for the proposal card (see output.ts) and code presses
 * for it, and a reply matching an option button's text presses that button.
 */

import type { AiOrderingResponse, SupportedLocale } from '@repo/shared';
import type {
  CardProblem,
  CardProblemKind,
  ProposalCard,
} from '@src/modules/aiOrdering/evaluation/simulator/card';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type { SimulatorCartLine } from '@src/modules/aiOrdering/evaluation/simulator/types';

export type SimulatorTranscriptEntry =
  | { who: 'guest'; text: string }
  | { who: 'assistant'; text: string };

/** What is waiting on the guest's screen right now. */
export type SimulatorScreen = {
  choices?: { question: string; labels: string[] };
  /** A proposal waiting for the guest's accept or reject. */
  card?: ProposalCard;
};

const LABELS = {
  'zh-TW': {
    guest: '你',
    assistant: '助理',
    question: '問題',
    buttons: '選項按鈕',
    products: '商品卡片',
    proposal: '提案',
    applied: '已直接套用到購物車',
    card: '提案卡片（待你決定）',
    cardItem: (name: string) => `商品「${name}」`,
    notChosen: '尚未選擇',
    mustChoose: '必選',
    pickFrom: '可選',
    pickLimit: (min: number, max: number) =>
      min === max ? `選 ${max} 個` : `選 ${min}~${max} 個`,
    conversation: '目前的對話：',
    noConversation: '（還沒開始，請說第一句話）',
    cart: '你的購物車：',
    emptyCart: '（空的）',
    screen: '畫面上現在有：',
    nothingOnScreen: '（沒有待處理的按鈕）',
    notes: '注意：',
    instruction: '請直接打你要傳給助理的話。',
  },
  en: {
    guest: 'You',
    assistant: 'Assistant',
    question: 'Question',
    buttons: 'Option buttons',
    products: 'Product cards',
    proposal: 'Proposal',
    applied: 'applied to the cart directly',
    card: 'Proposal card (waiting for your decision)',
    cardItem: (name: string) => `Item "${name}"`,
    notChosen: 'not chosen',
    mustChoose: 'required',
    pickFrom: 'options',
    pickLimit: (min: number, max: number) =>
      min === max ? `pick ${max}` : `pick ${min}-${max}`,
    conversation: 'Conversation so far:',
    noConversation: '(not started yet: say your first message)',
    cart: 'Your cart:',
    emptyCart: '(empty)',
    screen: 'On screen now:',
    nothingOnScreen: '(no buttons waiting)',
    notes: 'Note:',
    instruction: 'Type what you send to the assistant.',
  },
} as const satisfies Record<
  SupportedLocale,
  Record<
    string,
    string | ((name: string) => string) | ((min: number, max: number) => string)
  >
>;

/** The pending card, item by item, as the real card would show it. */
export function renderProposalCard(
  card: ProposalCard,
  menu: SimulatorMenu,
): string[] {
  const labels = LABELS[menu.locale];
  const lines = [`[${labels.card}]`];

  for (const item of card.items) {
    const shownName = labels.cardItem(item.name);
    lines.push(
      item.headline === item.name
        ? `- ${shownName}`
        : `- ${shownName}: ${item.headline}`,
    );

    for (const choice of item.choices) {
      const selected = choice.selectedOptionIds.map((id) =>
        menu.optionName(id),
      );
      const hints = [
        ...(choice.minSelect > 0 ? [labels.mustChoose] : []),
        `${labels.pickFrom}: ${choice.options.map((option) => option.label).join(' | ')}`,
        ...(choice.maxSelect > 1
          ? [labels.pickLimit(choice.minSelect, choice.maxSelect)]
          : []),
      ];

      lines.push(
        `    ${choice.label} (${hints.join('; ')}): ${selected.length ? selected.join(', ') : labels.notChosen}`,
      );
    }
  }

  return lines;
}

type CardProblemRenderers = {
  [Kind in CardProblemKind]: (problem: CardProblem<Kind>) => string;
};

const CARD_PROBLEM_TEXT: Record<SupportedLocale, CardProblemRenderers> = {
  'zh-TW': {
    no_card: () => '畫面上沒有待你決定的提案卡片',
    both_decisions: () => '不能同時接受又拒絕',
    pick_without_accept: () => '選項要搭配 [ACCEPT] 一起回覆',
    reject_without_message: () => '拒絕提案時，要在同一則回覆裡說你想改成什麼',
    malformed_pick: (p) =>
      `「${p.text}」格式不對，要寫成 [PICK 商品 > 選項名稱 > 選項內容]`,
    unknown_item: (p) => `卡片上沒有「${p.item}」`,
    unknown_choice: (p) => `「${p.item}」沒有「${p.choice}」這個選項`,
    unknown_option: (p) =>
      `「${p.item}」的「${p.choice}」沒有「${p.option}」可選`,
    choice_open: (p) => `「${p.item}」的「${p.choice}」還沒選，卡片無法送出`,
    too_few: (p) => `「${p.item}」的「${p.choice}」至少要選 ${p.min} 個`,
    too_many: (p) => `「${p.item}」的「${p.choice}」最多只能選 ${p.max} 個`,
  },
  en: {
    no_card: () => 'there is no proposal card waiting for you',
    both_decisions: () => 'you cannot accept and reject at once',
    pick_without_accept: () => 'a pick must come with [ACCEPT]',
    reject_without_message: () =>
      'when you reject, say in the same reply what you want instead',
    malformed_pick: (p) =>
      `"${p.text}" is malformed; write [PICK item > choice > option]`,
    unknown_item: (p) => `"${p.item}" is not on the card`,
    unknown_choice: (p) => `"${p.item}" has no choice "${p.choice}"`,
    unknown_option: (p) =>
      `"${p.choice}" of "${p.item}" does not offer "${p.option}"`,
    choice_open: (p) =>
      `"${p.choice}" of "${p.item}" is not chosen; the card cannot be sent`,
    too_few: (p) => `"${p.choice}" of "${p.item}" needs at least ${p.min}`,
    too_many: (p) => `"${p.choice}" of "${p.item}" takes at most ${p.max}`,
  },
};

export function renderCardProblem<Kind extends CardProblemKind>(
  problem: CardProblem<Kind>,
  locale: SupportedLocale,
): string {
  const render: CardProblemRenderers[Kind] =
    CARD_PROBLEM_TEXT[locale][problem.kind];

  return render(problem);
}

export function renderAssistantResponse(
  response: AiOrderingResponse,
  menu: SimulatorMenu,
): string {
  const labels = LABELS[menu.locale];
  const lines: string[] = [response.reply];

  if (response.type === 'choices') {
    lines.push(
      `[${labels.question}] ${response.question}`,
      `[${labels.buttons}] ${response.options.map((option) => option.label).join(' | ')}`,
    );
  } else if (response.type === 'products') {
    lines.push(
      `[${labels.products}] ${response.productIds.map((id) => menu.productName(id)).join(' | ')}`,
    );
  } else if (response.type === 'proposal' && !response.confirmationRequired) {
    // A proposal waiting for the guest is shown as the card on screen, so the
    // history keeps only the reply. One applied directly has no card.
    lines.push(
      `[${labels.proposal}]`,
      ...response.operations.map((operation) => `- ${operation.summary}`),
      `(${labels.applied})`,
    );
  }

  return lines.join('\n');
}

export function renderCartLines(
  lines: SimulatorCartLine[],
  menu: SimulatorMenu,
): string[] {
  return lines.map((line) => {
    const options = line.optionIds.map((id) => menu.optionName(id));
    const suffix = options.length ? `（${options.join('、')}）` : '';

    return `- ${menu.productName(line.productId)}${suffix} x${line.quantity}`;
  });
}

export function renderSimulatorPrompt(input: {
  menu: SimulatorMenu;
  transcript: SimulatorTranscriptEntry[];
  cart: SimulatorCartLine[];
  screen: SimulatorScreen;
  notes: string[];
}): string {
  const labels = LABELS[input.menu.locale];
  const lines: string[] = [labels.conversation];

  if (input.transcript.length === 0) {
    lines.push(labels.noConversation);
  }

  for (const entry of input.transcript) {
    lines.push(
      `${entry.who === 'guest' ? labels.guest : labels.assistant}: ${entry.text}`,
    );
  }

  lines.push('', labels.cart);
  const cartLines = renderCartLines(input.cart, input.menu);
  lines.push(...(cartLines.length ? cartLines : [labels.emptyCart]));

  lines.push('', labels.screen);

  if (input.screen.choices) {
    lines.push(
      `[${labels.question}] ${input.screen.choices.question}`,
      `[${labels.buttons}] ${input.screen.choices.labels.join(' | ')}`,
    );
  }

  if (input.screen.card) {
    lines.push(...renderProposalCard(input.screen.card, input.menu));
  }

  if (!input.screen.choices && !input.screen.card) {
    lines.push(labels.nothingOnScreen);
  }

  if (input.notes.length) {
    lines.push('', labels.notes, ...input.notes.map((note) => `- ${note}`));
  }

  lines.push('', labels.instruction);

  return lines.join('\n');
}

/** Code's messages to the guest, in the goal's language. */
export const SIMULATOR_NOTES = {
  'zh-TW': {
    cardInvalid: (problems: string[]) =>
      `你剛才對提案卡片的操作沒有送出：${problems.join('；')}。請重新回覆。`,
    endAfterAnswer:
      '你剛才說要離開。看完助理的回覆後，如果還是要離開，只回 [END]；如果還有事要處理，就繼續。',
    retry: '你上一次沒有回任何內容。請打你要傳給助理的話，或只回 [END] 離開。',
  },
  en: {
    cardInvalid: (problems: string[]) =>
      `Your action on the proposal card was not sent: ${problems.join('; ')}. Reply again.`,
    endAfterAnswer:
      'You said you were leaving. Having read the reply, if you still want to leave, reply with just [END]; if something is left to do, carry on.',
    retry:
      'Your last reply was empty. Type what you send to the assistant, or reply with just [END] to leave.',
  },
} as const;
