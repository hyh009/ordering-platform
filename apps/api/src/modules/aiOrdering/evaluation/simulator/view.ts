/**
 * What the simulated guest sees on each call: the earlier conversation, its own
 * cart, and apart from both the reply it is answering, all as text and by name.
 *
 * The guest model cannot press anything, so what the assistant's last reply
 * offers is written out under it: it writes [ACCEPT] for a proposal card and
 * code presses for it, and a reply matching an option's text presses that
 * option. Whether the pick marker (see output.ts) is taught under a card with
 * choices, and after a blocked accept, depends on its style (cardStyle.ts).
 *
 * The labels and markers of a card or question appear only while it is waiting:
 * a marker the guest reads is a marker it writes. Past ones are plain records.
 *
 * For a sampled goal that ends in an order, the prompt also says how the cart
 * differs from it, worked out by code (goalDiff.ts). For a goal with a
 * one-off task, it shows the guest the last note it wrote to itself.
 */

import {
  hasOpenRequiredChoice,
  openChoices,
} from '@src/modules/aiOrdering/evaluation/simulator/card';

import type { AiOrderingResponse, SupportedLocale } from '@repo/shared';
import type {
  CardProblem,
  CardProblemKind,
  ProposalCard,
} from '@src/modules/aiOrdering/evaluation/simulator/card';
import type { SimulatorCardStyle } from '@src/modules/aiOrdering/evaluation/simulator/cardStyle';
import type { GoalDiffLine } from '@src/modules/aiOrdering/evaluation/simulator/goalDiff';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorCartLine,
  SimulatorResolvedChoice,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

export type SimulatorTranscriptEntry = {
  /** The turn it was said in; the history is headed by it. */
  turn?: number | undefined;
} & (
  | { who: 'guest'; text: string }
  | {
      who: 'assistant';
      text: string;
      /** What the reply offered, once it is no longer waiting. */
      record?: string;
    }
);

/** What the assistant's last reply is waiting on, at most one of these. */
export type SimulatorPending = {
  /** A proposal waiting for the guest to accept it or type something. */
  card?: ProposalCard;
  /** How the card's options are to be chosen; `either` when left out. */
  cardStyle?: SimulatorCardStyle;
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
    // Says who spoke: read as "what to reply", the guest copies it.
    latestReply: '此輪助理的回覆，接著你要扮演顧客回覆這則訊息：',
    cart: '目前的購物車：',
    emptyCart: '（空的）',
    goalDiff: '目前的購物車離目標還差：',
    noGoalDiff: '（沒有，都對了）',
    notes: '你的筆記：',
    noNotes: '（還沒有）',
    turnHead: (turn: number) => `【第 ${turn} 輪】`,
    currentTurn: (turn: number) => `現在是第 ${turn} 輪。`,
    missing: (item: string, quantity: number) =>
      `- 還沒加：${item} x${quantity}`,
    wrongQuantity: (item: string, wanted: number, have: number) =>
      `- 數量不對：${item} 要 ${wanted}，現在 ${have}`,
    wrongOption: (
      item: string,
      modifier: string,
      wanted: string,
      have: string,
    ) => `- 選項不對：${item} 的 ${modifier} 要 ${wanted}，現在 ${have}`,
    extra: (item: string, quantity: number) =>
      `- 不該有的：${item} x${quantity}`,
    accepted: (items: string) => `（接受了提案卡：${items}）`,
    acceptedItem: {
      add_item: '加入',
      update_own_item: '修改',
      remove_own_item: '移除',
    },
    closingCard: {
      either: [
        '助理剛給你一張提案卡。下面選一種回：',
        '1. 照卡片買：回 [ACCEPT]',
        '2. 卡片上有想加或想換的選項：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
        '3. 不按接受：打字說你要什麼，也可以直接跟助理說選項要什麼，讓它直接更新提案卡',
      ].join('\n'),
      click: [
        '助理剛給你一張提案卡。下面選一種回：',
        '1. 照卡片買：回 [ACCEPT]',
        '2. 卡片上有想加或想換的選項：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
        '3. 不按接受：打字說你要什麼',
      ].join('\n'),
      talk: [
        '助理剛給你一張提案卡。下面選一種回：',
        '1. 照卡片買：回 [ACCEPT]',
        '2. 不按接受：打字說你要什麼，也可以直接跟助理說選項要什麼，讓它直接更新提案卡',
      ].join('\n'),
    },
    closingPlainCard: [
      '助理剛給你一張提案卡。下面選一種回：',
      '1. 照卡片買：回 [ACCEPT]',
      '2. 不按接受：打字說你要什麼',
    ].join('\n'),
    closingOpenChoice: {
      click: [
        '助理剛給你一張提案卡，還有必選的選項沒選。下面選一種回：',
        '1. 要買：回 [ACCEPT]，並在下面一行一個寫 [PICK 商品 > 選項名稱 > 你要的]',
        '2. 不按接受：打字說你要什麼',
      ].join('\n'),
      talk: '助理剛給你一張提案卡，還有必選的選項沒選。打字說你要什麼，選項也直接跟助理說，讓它更新提案卡。',
    },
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
    latestReply:
      "The assistant's reply this turn; next, answer this message as the customer:",
    cart: 'Current cart:',
    emptyCart: '(empty)',
    goalDiff: 'How the current cart still differs from your goal:',
    noGoalDiff: '(nothing, it is all correct)',
    notes: 'Your notes:',
    noNotes: '(none yet)',
    turnHead: (turn: number) => `[Turn ${turn}]`,
    currentTurn: (turn: number) => `This is turn ${turn}.`,
    missing: (item: string, quantity: number) =>
      `- not added yet: ${item} x${quantity}`,
    wrongQuantity: (item: string, wanted: number, have: number) =>
      `- wrong quantity: ${item} should be ${wanted}, now ${have}`,
    wrongOption: (
      item: string,
      modifier: string,
      wanted: string,
      have: string,
    ) =>
      `- wrong option: ${modifier} of ${item} should be ${wanted}, now ${have}`,
    extra: (item: string, quantity: number) =>
      `- should not be there: ${item} x${quantity}`,
    accepted: (items: string) => `(accepted the proposal card: ${items})`,
    acceptedItem: {
      add_item: 'add',
      update_own_item: 'change',
      remove_own_item: 'remove',
    },
    closingCard: {
      either: [
        'The assistant just gave you a proposal card. Reply in one of these ways:',
        '1. Buy as the card shows: reply [ACCEPT]',
        '2. The card has an option you want to add or change: reply [ACCEPT], and below it one line each [PICK item > choice name > what you want]',
        '3. Without accepting: type what you want; you can also tell the assistant which options you want and have it update the card',
      ].join('\n'),
      click: [
        'The assistant just gave you a proposal card. Reply in one of these ways:',
        '1. Buy as the card shows: reply [ACCEPT]',
        '2. The card has an option you want to add or change: reply [ACCEPT], and below it one line each [PICK item > choice name > what you want]',
        '3. Without accepting: type what you want',
      ].join('\n'),
      talk: [
        'The assistant just gave you a proposal card. Reply in one of these ways:',
        '1. Buy as the card shows: reply [ACCEPT]',
        '2. Without accepting: type what you want; you can also tell the assistant which options you want and have it update the card',
      ].join('\n'),
    },
    closingPlainCard: [
      'The assistant just gave you a proposal card. Reply in one of these ways:',
      '1. Buy as the card shows: reply [ACCEPT]',
      '2. Without accepting: type what you want',
    ].join('\n'),
    closingOpenChoice: {
      click: [
        'The assistant just gave you a proposal card with a required choice not made yet. Reply in one of these ways:',
        '1. To buy: reply [ACCEPT], and below it one line each [PICK item > choice name > what you want]',
        '2. Without accepting: type what you want',
      ].join('\n'),
      talk: 'The assistant just gave you a proposal card with a required choice not made yet. Type what you want, and tell the assistant the options too, so it updates the card.',
    },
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
    pick_without_accept: () => '要指定選項，要和 [ACCEPT] 一起回',
    malformed_pick: (p) =>
      `「${p.text}」看不懂，格式是 [PICK 商品 > 選項名稱 > 你要的]`,
    unknown_item: (p) => `卡片上沒有「${p.item}」`,
    unknown_choice: (p) => `「${p.item}」沒有「${p.choice}」這個選項`,
    unknown_option: (p) =>
      `「${p.item}」的「${p.choice}」沒有「${p.option}」可選`,
    choice_open: (p) => `「${p.item}」的「${p.choice}」還沒選`,
    too_few: (p) => `「${p.item}」的「${p.choice}」至少要選 ${p.min} 個`,
    too_many: (p) => `「${p.item}」的「${p.choice}」最多只能選 ${p.max} 個`,
  },
  en: {
    no_card: () => 'there is no proposal card now, just type one message',
    pick_without_accept: () => 'to choose an option, send it with [ACCEPT]',
    malformed_pick: (p) =>
      `"${p.text}" could not be read; the format is [PICK item > choice name > what you want]`,
    unknown_item: (p) => `"${p.item}" is not on the card`,
    unknown_choice: (p) => `"${p.item}" has no choice "${p.choice}"`,
    unknown_option: (p) =>
      `"${p.choice}" of "${p.item}" does not offer "${p.option}"`,
    choice_open: (p) => `"${p.choice}" of "${p.item}" is not chosen`,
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

/**
 * The message after a card action the card would not take. An accept blocked by
 * an open choice also gets what each one offers and the lines to reply with.
 * Those cover every choice open on the card, picked last time or not: nothing
 * of that reply was sent.
 */
export function renderCardRetry(
  card: ProposalCard | null,
  problems: CardProblem[],
  locale: SupportedLocale,
  style: SimulatorCardStyle,
): string {
  const notes = SIMULATOR_NOTES[locale];
  const labels = LABELS[locale];
  const describe = (list: CardProblem[]) =>
    list.map((problem) => renderCardProblem(problem, locale));

  if (!card || !problems.some((problem) => problem.kind === 'choice_open')) {
    return notes.cardInvalid(describe(problems));
  }

  // Two lines of one product read the same, so they are asked for once.
  const open = [
    ...new Map(
      openChoices(card).map((entry) => [
        JSON.stringify([entry.item, entry.choice.label]),
        entry,
      ]),
    ).values(),
  ];

  const others = describe(
    problems.filter((problem) => problem.kind !== 'choice_open'),
  );
  const lines = open.map(({ item, choice }) =>
    notes.openLine(
      item,
      choice.label,
      choice.options.map((option) => option.label).join(labels.listSeparator),
    ),
  );

  return style === 'talk'
    ? notes.cardOpenTalk(others, lines)
    : notes.cardOpen(
        others,
        lines,
        open.map(({ item, choice }) => notes.pickLine(item, choice.label)),
      );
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
    const style = pending.cardStyle ?? 'either';

    // A card with a required choice open cannot be accepted without picks.
    if (hasOpenRequiredChoice(pending.card)) {
      return labels.closingOpenChoice[style === 'talk' ? 'talk' : 'click'];
    }

    const choosable = pending.card.items.some(
      (item) => item.choices.length > 0,
    );

    return choosable ? labels.closingCard[style] : labels.closingPlainCard;
  }

  if (pending.question) {
    return labels.closingQuestion;
  }

  return started ? undefined : labels.closingFirst;
}

/** A product's name with its options in brackets. */
function renderCartItem(
  productId: string,
  optionIds: string[],
  menu: SimulatorMenu,
): string {
  const options = optionIds.map((id) => menu.optionName(id));
  const suffix = options.length ? `（${options.join('、')}）` : '';

  return `${menu.productName(productId)}${suffix}`;
}

export function renderCartLines(
  lines: SimulatorCartLine[],
  menu: SimulatorMenu,
): string[] {
  return lines.map(
    (line) =>
      `- ${renderCartItem(line.productId, line.optionIds, menu)} x${line.quantity}`,
  );
}

/**
 * One line of the difference from the goal. Options are left off a product's
 * name, except to tell its lines apart and on a line that should not be there.
 * A missing item's options stay unsaid: some guests wait to be asked.
 */
function renderGoalDiffLine(line: GoalDiffLine, menu: SimulatorMenu): string {
  const labels = LABELS[menu.locale];
  const item = renderCartItem(
    line.productId,
    line.sharedProduct || line.kind === 'extra' ? line.optionIds : [],
    menu,
  );
  const names = (optionIds: string[]) =>
    optionIds.map((id) => menu.optionName(id)).join(labels.listSeparator) ||
    labels.none;

  switch (line.kind) {
    case 'missing':
      return labels.missing(item, line.quantity);
    case 'extra':
      return labels.extra(item, line.quantity);
    case 'quantity':
      return labels.wrongQuantity(item, line.wanted, line.have);
    case 'option':
      return labels.wrongOption(
        item,
        menu.modifierName(line.modifierId),
        names(line.wantedOptionIds),
        names(line.haveOptionIds),
      );
  }
}

export function renderSimulatorPrompt(input: {
  menu: SimulatorMenu;
  transcript: SimulatorTranscriptEntry[];
  cart: SimulatorCartLine[];
  pending: SimulatorPending;
  /** Absent for a goal whose prompt shows no difference. */
  goalDiff?: GoalDiffLine[];
  /**
   * Exactly for a goal with a one-off task: the guest's notes so far.
   */
  oneOffTask?: { notes: { turn: number; text: string }[] };
  /** The turn the guest is about to play. */
  turnNumber?: number;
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

  let headedTurn: number | undefined;

  for (const entry of history) {
    if (entry.turn !== undefined && entry.turn !== headedTurn) {
      headedTurn = entry.turn;
      lines.push(labels.turnHead(entry.turn));
    }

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

  if (input.goalDiff) {
    const diffLines = input.goalDiff.map((line) =>
      renderGoalDiffLine(line, input.menu),
    );

    lines.push(
      '',
      labels.goalDiff,
      ...(diffLines.length ? diffLines : [labels.noGoalDiff]),
    );
  }

  if (input.oneOffTask) {
    const { notes } = input.oneOffTask;

    lines.push(
      '',
      labels.notes,
      ...(notes.length
        ? notes.map(({ turn, text }) => `- ${labels.turnHead(turn)}${text}`)
        : [labels.noNotes]),
    );
  }

  if (latestReply) {
    const waiting = renderPending(input.pending, input.menu);

    lines.push(
      '',
      ...(input.turnNumber === undefined
        ? []
        : [labels.currentTurn(input.turnNumber)]),
      labels.latestReply,
      latestReply.text,
    );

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

/** How a blocked accept starts, ahead of the choices still open. */
const BLOCKED_HEAD = {
  'zh-TW': (others: string[]) =>
    others.length
      ? `你剛才按接受沒有成功：${others.join('；')}。\n還缺：`
      : '你剛才按接受沒有成功，還缺：',
  en: (others: string[]) =>
    others.length
      ? `Your accept did not go through: ${others.join('; ')}.\nStill missing:`
      : 'Your accept did not go through. Still missing:',
};

/** Code's messages to the guest, in the goal's language. */
export const SIMULATOR_NOTES = {
  'zh-TW': {
    cardInvalid: (problems: string[]) =>
      `你剛才對提案卡的操作沒有送出：${problems.join('；')}。請重新回覆。`,
    cardOpen: (others: string[], open: string[], picks: string[]) =>
      [
        BLOCKED_HEAD['zh-TW'](others),
        ...open,
        '照這個格式重回，把「你要的」換成上面的選項：',
        '[ACCEPT]',
        ...picks,
      ].join('\n'),
    cardOpenTalk: (others: string[], open: string[]) =>
      [
        BLOCKED_HEAD['zh-TW'](others),
        ...open,
        '打字告訴助理你要哪個，這次不要寫 [ACCEPT]。等助理給你填好選項的新提案卡，再寫 [ACCEPT]。',
      ].join('\n'),
    openLine: (item: string, choice: string, options: string) =>
      `- ${item}的${choice}（可選：${options}）`,
    pickLine: (item: string, choice: string) =>
      `[PICK ${item} > ${choice} > 你要的]`,
    retry: '你上一次沒有回任何內容。請打你要傳給助理的話。',
    retryWithCard: '你上一次沒有回任何內容。請照上面的提案卡回覆。',
  },
  en: {
    cardInvalid: (problems: string[]) =>
      `Your action on the proposal card was not sent: ${problems.join('; ')}. Reply again.`,
    cardOpen: (others: string[], open: string[], picks: string[]) =>
      [
        BLOCKED_HEAD.en(others),
        ...open,
        'Reply again in this format, replacing "what you want" with one of the options above:',
        '[ACCEPT]',
        ...picks,
      ].join('\n'),
    cardOpenTalk: (others: string[], open: string[]) =>
      [
        BLOCKED_HEAD.en(others),
        ...open,
        'Type to the assistant which one you want, without [ACCEPT]. Write [ACCEPT] once the assistant gives you a new card with the options filled in.',
      ].join('\n'),
    openLine: (item: string, choice: string, options: string) =>
      `- ${choice} of ${item} (options: ${options})`,
    pickLine: (item: string, choice: string) =>
      `[PICK ${item} > ${choice} > what you want]`,
    retry: 'Your last reply was empty. Type what you send to the assistant.',
    retryWithCard:
      'Your last reply was empty. Reply to the proposal card above.',
  },
} as const;
