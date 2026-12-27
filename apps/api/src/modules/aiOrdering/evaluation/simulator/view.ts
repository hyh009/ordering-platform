/**
 * What the simulated guest sees on each call: the earlier conversation, its own
 * cart, and apart from both the reply it is answering, all as text and by name.
 *
 * The guest model cannot press anything, so what the assistant's last reply
 * offers is written out under it: it writes [ACCEPT] for a proposal card and
 * code presses for it, and a reply matching an option's text presses that
 * option. The pick marker is still understood (see output.ts) but no text
 * here teaches it: a guest with a choice to make types it to the assistant.
 *
 * The labels and markers of a card or question appear only while it is waiting:
 * a marker the guest reads is a marker it writes. Past ones are plain records.
 */

import type { AiOrderingResponse, SupportedLocale } from '@repo/shared';
import type {
  CardProblem,
  CardProblemKind,
  ProposalCard,
} from '@src/modules/aiOrdering/evaluation/simulator/card';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorCartLine,
  SimulatorResolvedChoice,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

export type SimulatorTranscriptEntry =
  | { who: 'guest'; text: string }
  | {
      who: 'assistant';
      text: string;
      /** What the reply offered, once it is no longer waiting. */
      record?: string;
    };

/** What the assistant's last reply is waiting on, at most one of these. */
export type SimulatorPending = {
  /** A proposal waiting for the guest to accept it or type something. */
  card?: ProposalCard;
  question?: { question: string; labels: string[] };
  /** Names of the products the reply listed. */
  products?: string[];
};

const LABELS = {
  'zh-TW': {
    guest: '你',
    assistant: '助理',
    card: '提案卡',
    question: '選項題',
    products: '商品清單',
    askedRecord: (question: string, options: string) =>
      `（問了：${question} 選項：${options}）`,
    productsRecord: (names: string) => `（列了商品：${names}）`,
    appliedRecord: (operations: string) =>
      `（已直接套用到購物車：${operations}）`,
    notChosen: '尚未選擇',
    // Not 「不加」: beside options like 「不加蔥」 it reads as one of them picked.
    none: '沒有選',
    mustChoose: '必選',
    mayChoose: '選填',
    single: '單選',
    multiple: '多選',
    upTo: (max: number) => `最多 ${max} 個`,
    pickLimit: (min: number, max: number) =>
      min === max ? `選 ${max} 個` : `選 ${min}~${max} 個`,
    choiceLine: (
      label: string,
      hints: string[],
      options: string,
      selected: string,
    ) => `    ${label}（${hints.join('，')}：${options}）：${selected}`,
    itemLine: (name: string, headline: string) => `- ${name}：${headline}`,
    listSeparator: '、',
    recordSeparator: '；',
    history: '之前的對話：',
    noHistory: '（還沒開始）',
    latestReply: '此輪你需回覆的內容：',
    cart: '目前的購物車：',
    emptyCart: '（空的）',
    accepted: (items: string) => `（接受了提案卡：${items}）`,
    acceptedItem: {
      add_item: '加入',
      update_own_item: '修改',
      remove_own_item: '移除',
    },
    closingCard:
      '助理剛給你一張提案卡：對就回 [ACCEPT]，不對就打字說要改什麼。',
    closingOpenChoice:
      '助理剛給你一張提案卡，還有必選的選項沒選：打字告訴助理你要哪個。',
    closingQuestion: '助理剛問你一個選項題：照其中一個選項的字回，或直接打字。',
    closingFirst: '請說第一句話。',
  },
  en: {
    guest: 'You',
    assistant: 'Assistant',
    card: 'Proposal card',
    question: 'Option question',
    products: 'Product list',
    askedRecord: (question: string, options: string) =>
      `(asked: ${question} options: ${options})`,
    productsRecord: (names: string) => `(listed products: ${names})`,
    appliedRecord: (operations: string) =>
      `(applied to the cart directly: ${operations})`,
    notChosen: 'not chosen',
    none: 'nothing chosen',
    mustChoose: 'required',
    mayChoose: 'optional',
    single: 'single choice',
    multiple: 'multiple choice',
    upTo: (max: number) => `up to ${max}`,
    pickLimit: (min: number, max: number) =>
      min === max ? `choose ${max}` : `choose ${min}-${max}`,
    choiceLine: (
      label: string,
      hints: string[],
      options: string,
      selected: string,
    ) => `    ${label} (${hints.join(', ')}: ${options}): ${selected}`,
    itemLine: (name: string, headline: string) => `- ${name}: ${headline}`,
    listSeparator: ', ',
    recordSeparator: '; ',
    history: 'Earlier conversation:',
    noHistory: '(not started yet)',
    latestReply: 'What you need to reply to this turn:',
    cart: 'Current cart:',
    emptyCart: '(empty)',
    accepted: (items: string) => `(accepted the proposal card: ${items})`,
    acceptedItem: {
      add_item: 'add',
      update_own_item: 'change',
      remove_own_item: 'remove',
    },
    closingCard:
      'The assistant just gave you a proposal card: reply [ACCEPT] if it is right, or type what to change.',
    closingOpenChoice:
      'The assistant just gave you a proposal card with a required choice not made yet: type to the assistant which one you want.',
    closingQuestion:
      'The assistant just asked you an option question: reply with the text of one option, or just type.',
    closingFirst: 'Say your first message.',
  },
} as const;

/**
 * A card the guest accepted, as its own line of the history: what each item
 * did, with the options it was accepted with.
 */
export function renderCardPress(
  card: ProposalCard,
  resolvedChoices: SimulatorResolvedChoice[],
  menu: SimulatorMenu,
): string {
  const labels = LABELS[menu.locale];
  const items = card.items.map((item) => {
    const options = item.choices.flatMap((choice) => {
      const picked = resolvedChoices.find(
        (resolved) =>
          resolved.operationId === item.operationId &&
          resolved.modifierId === choice.modifierId,
      );

      return (picked?.optionIds ?? choice.selectedOptionIds).map((id) =>
        menu.optionName(id),
      );
    });
    // The verb says what the summary's leading sign does.
    const headline = item.headline.replace(/^[+−]\s*/, '');

    return `${labels.acceptedItem[item.type]} ${[headline, ...options].join(' · ')}`;
  });

  return labels.accepted(items.join(labels.recordSeparator));
}

/**
 * One item of the card. A pick names the item, so its name has to be readable:
 * a headline that is only the name and a quantity is enough, any other one
 * gets the name in front.
 */
function renderCardItem(
  { name, headline }: ProposalCard['items'][number],
  locale: SupportedLocale,
): string {
  const added = headline.replace(/^\+\s*/, '');
  const namesItself =
    added === name ||
    (added.startsWith(`${name} ×`) &&
      /^\d+$/.test(added.slice(name.length + 2)));

  return namesItself ? `- ${added}` : LABELS[locale].itemLine(name, headline);
}

/** The pending card, item by item. */
export function renderProposalCard(
  card: ProposalCard,
  menu: SimulatorMenu,
): string[] {
  const labels = LABELS[menu.locale];
  const lines = [`[${labels.card}]`];

  for (const item of card.items) {
    lines.push(renderCardItem(item, menu.locale));

    for (const choice of item.choices) {
      const selected = choice.selectedOptionIds.map((id) =>
        menu.optionName(id),
      );
      const required = choice.minSelect > 0;
      const hints: string[] = [
        required ? labels.mustChoose : labels.mayChoose,
        ...(choice.maxSelect > 1
          ? [
              labels.multiple,
              choice.minSelect > 1
                ? labels.pickLimit(choice.minSelect, choice.maxSelect)
                : labels.upTo(choice.maxSelect),
            ]
          : [labels.single]),
      ];
      const empty = required ? labels.notChosen : labels.none;

      lines.push(
        labels.choiceLine(
          choice.label,
          hints,
          choice.options.map((option) => option.label).join(' | '),
          selected.length ? selected.join(labels.listSeparator) : empty,
        ),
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
    no_card: () => '現在沒有提案卡，直接打一則訊息就好',
    pick_without_accept: () => '要指定選項，直接打字告訴助理你要哪個',
    malformed_pick: (p) => `「${p.text}」看不懂，直接打字告訴助理你要哪個`,
    unknown_item: (p) => `卡片上沒有「${p.item}」`,
    unknown_choice: (p) => `「${p.item}」沒有「${p.choice}」這個選項`,
    unknown_option: (p) =>
      `「${p.item}」的「${p.choice}」沒有「${p.option}」可選`,
    choice_open: (p) =>
      `「${p.item}」的「${p.choice}」還沒選，打字告訴助理你要哪個`,
    too_few: (p) =>
      `「${p.item}」的「${p.choice}」至少要選 ${p.min} 個，打字告訴助理你要哪些`,
    too_many: (p) => `「${p.item}」的「${p.choice}」最多只能選 ${p.max} 個`,
  },
  en: {
    no_card: () => 'there is no proposal card now, just type one message',
    pick_without_accept: () =>
      'to choose an option, just type to the assistant which one you want',
    malformed_pick: (p) =>
      `"${p.text}" could not be read; just type to the assistant which option you want`,
    unknown_item: (p) => `"${p.item}" is not on the card`,
    unknown_choice: (p) => `"${p.item}" has no choice "${p.choice}"`,
    unknown_option: (p) =>
      `"${p.choice}" of "${p.item}" does not offer "${p.option}"`,
    choice_open: (p) =>
      `"${p.choice}" of "${p.item}" is not chosen; type to the assistant which one you want`,
    too_few: (p) =>
      `"${p.choice}" of "${p.item}" needs at least ${p.min}; type to the assistant which ones you want`,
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

/** An assistant reply as the history keeps it. */
export function renderAssistantEntry(
  response: AiOrderingResponse,
  menu: SimulatorMenu,
): SimulatorTranscriptEntry {
  const labels = LABELS[menu.locale];
  const text = response.reply;

  if (response.type === 'choices') {
    const options = response.options.map((option) => option.label).join(' | ');

    return {
      who: 'assistant',
      text,
      record: labels.askedRecord(response.question, options),
    };
  }

  if (response.type === 'products') {
    const names = response.productIds.map((id) => menu.productName(id));

    return {
      who: 'assistant',
      text,
      record: labels.productsRecord(names.join(' | ')),
    };
  }

  // A proposal waiting for the guest is its card while it waits, and only the
  // reply afterwards. One applied directly has no card, so it says what it did.
  if (response.type === 'proposal' && !response.confirmationRequired) {
    const operations = response.operations.map(
      (operation) => operation.summary,
    );

    return {
      who: 'assistant',
      text,
      record: labels.appliedRecord(operations.join(labels.recordSeparator)),
    };
  }

  return { who: 'assistant', text };
}

/** What the last reply offers, written under it. Empty when nothing waits. */
function renderPending(
  pending: SimulatorPending,
  menu: SimulatorMenu,
): string[] {
  const labels = LABELS[menu.locale];

  if (pending.card) {
    return renderProposalCard(pending.card, menu);
  }

  if (pending.question) {
    return [
      `[${labels.question}] ${pending.question.question}`,
      `    ${pending.question.labels.join(' | ')}`,
    ];
  }

  return pending.products
    ? [`[${labels.products}] ${pending.products.join(' | ')}`]
    : [];
}

/** How to answer what is waiting; none when the guest just types. */
function renderClosingLine(
  pending: SimulatorPending,
  started: boolean,
  locale: SupportedLocale,
): string | undefined {
  const labels = LABELS[locale];

  if (pending.card) {
    const open = pending.card.items.some((item) =>
      item.choices.some(
        (choice) => choice.selectedOptionIds.length < choice.minSelect,
      ),
    );

    // A card with a required choice open cannot be accepted yet.
    return open ? labels.closingOpenChoice : labels.closingCard;
  }

  if (pending.question) {
    return labels.closingQuestion;
  }

  return started ? undefined : labels.closingFirst;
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
  pending: SimulatorPending;
}): string {
  const labels = LABELS[input.menu.locale];
  const lines: string[] = [labels.history];
  const last = input.transcript.at(-1);
  // None after a card press the assistant said nothing to.
  const latestReply = last?.who === 'assistant' ? last : undefined;
  const history = latestReply
    ? input.transcript.slice(0, -1)
    : input.transcript;

  if (history.length === 0) {
    lines.push(labels.noHistory);
  }

  for (const entry of history) {
    lines.push(
      `${entry.who === 'guest' ? labels.guest : labels.assistant}: ${entry.text}`,
    );

    if (entry.who === 'assistant' && entry.record) {
      lines.push(entry.record);
    }
  }

  lines.push('', labels.cart);
  const cartLines = renderCartLines(input.cart, input.menu);
  lines.push(...(cartLines.length ? cartLines : [labels.emptyCart]));

  if (latestReply) {
    const waiting = renderPending(input.pending, input.menu);

    lines.push('', labels.latestReply, latestReply.text);

    // An offer still waiting is written out in full instead of as a record.
    if (waiting.length) {
      lines.push(...waiting);
    } else if (latestReply.record) {
      lines.push(latestReply.record);
    }
  }

  const closing = renderClosingLine(
    input.pending,
    input.transcript.length > 0,
    input.menu.locale,
  );

  if (closing) {
    lines.push('', closing);
  }

  return lines.join('\n');
}

/** Code's messages to the guest, in the goal's language. */
export const SIMULATOR_NOTES = {
  'zh-TW': {
    cardInvalid: (problems: string[]) =>
      `你剛才對提案卡的操作沒有送出：${problems.join('；')}。請重新回覆。`,
    retry: '你上一次沒有回任何內容。請打你要傳給助理的話。',
    retryWithCard: '你上一次沒有回任何內容。請照上面的提案卡回覆。',
  },
  en: {
    cardInvalid: (problems: string[]) =>
      `Your action on the proposal card was not sent: ${problems.join('; ')}. Reply again.`,
    retry: 'Your last reply was empty. Type what you send to the assistant.',
    retryWithCard:
      'Your last reply was empty. Reply to the proposal card above.',
  },
} as const;
