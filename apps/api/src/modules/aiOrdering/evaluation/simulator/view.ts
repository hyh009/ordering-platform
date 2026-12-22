/**
 * What the simulated guest sees on each call: the conversation, its own cart,
 * and what is on screen, all as text and by name.
 *
 * Buttons are rendered as text because the guest model cannot press anything;
 * it says which button it presses and code presses it.
 */

import type { AiOrderingResponse, SupportedLocale } from '@repo/shared';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type { SimulatorCartLine } from '@src/modules/aiOrdering/evaluation/simulator/types';

export type SimulatorTranscriptEntry =
  | { who: 'guest'; text: string }
  | { who: 'assistant'; text: string };

/** What is waiting on the guest's screen right now. */
export type SimulatorScreen = {
  proposal?: { summaries: string[] };
  choices?: { question: string; labels: string[] };
};

const LABELS = {
  'zh-TW': {
    guest: '你',
    assistant: '助理',
    question: '問題',
    buttons: '選項按鈕',
    products: '商品卡片',
    proposal: '提案',
    proposalButtons: '畫面上有「接受」「拒絕」按鈕',
    applied: '已直接套用到購物車',
    conversation: '目前的對話：',
    noConversation: '（還沒開始，請說第一句話）',
    cart: '你的購物車：',
    emptyCart: '（空的）',
    screen: '畫面上現在有：',
    nothingOnScreen: '（沒有待處理的按鈕）',
    notes: '注意：',
    instruction: '請照說明回一個 JSON 物件。',
  },
  en: {
    guest: 'You',
    assistant: 'Assistant',
    question: 'Question',
    buttons: 'Option buttons',
    products: 'Product cards',
    proposal: 'Proposal',
    proposalButtons: 'Accept and Reject buttons are on screen',
    applied: 'applied to the cart directly',
    conversation: 'Conversation so far:',
    noConversation: '(not started yet: say your first message)',
    cart: 'Your cart:',
    emptyCart: '(empty)',
    screen: 'On screen now:',
    nothingOnScreen: '(no buttons waiting)',
    notes: 'Note:',
    instruction: 'Reply with one JSON object as instructed.',
  },
} as const satisfies Record<SupportedLocale, Record<string, string>>;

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
  } else if (response.type === 'proposal') {
    lines.push(
      `[${labels.proposal}]`,
      ...response.operations.map((operation) => `- ${operation.summary}`),
      response.confirmationRequired
        ? `(${labels.proposalButtons})`
        : `(${labels.applied})`,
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

  if (input.screen.proposal) {
    lines.push(
      `[${labels.proposal}]`,
      ...input.screen.proposal.summaries.map((summary) => `- ${summary}`),
      `(${labels.proposalButtons})`,
    );
  }

  if (input.screen.choices) {
    lines.push(
      `[${labels.question}] ${input.screen.choices.question}`,
      `[${labels.buttons}] ${input.screen.choices.labels.join(' | ')}`,
    );
  }

  if (!input.screen.proposal && !input.screen.choices) {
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
    codeAccepted: '你按了「接受」。',
    codeRejected: (reason: string) =>
      `你按了「拒絕」，因為提案跟你要的不一樣（${reason}）。請跟助理說要怎麼改。`,
    rejected: '你拒絕了提案。請跟助理說要怎麼改。',
    pendingBlocksEnd: '畫面上的提案還沒決定，不能結束。請先接受或拒絕。',
    endAfterAnswer:
      '你剛才說要結束。看完助理的回覆後，如果還是要結束，message 留空、status 照樣設定；如果還有事要處理，就繼續。',
    decisionRequired:
      '畫面上有提案：請設定 proposalDecision，或打字（設成 ignore）。',
    retry: (error: string) =>
      `你上一次的回覆格式不對（${error}）。請只回一個符合格式的 JSON 物件。`,
  },
  en: {
    codeAccepted: 'You pressed Accept.',
    codeRejected: (reason: string) =>
      `You pressed Reject because the proposal is not what you want (${reason}). Tell the assistant what to change.`,
    rejected: 'You rejected the proposal. Tell the assistant what to change.',
    pendingBlocksEnd:
      'A proposal on screen is still undecided, so you cannot end. Accept or reject it first.',
    endAfterAnswer:
      'You said you were finishing. Having read the reply, if you still want to end, leave message empty and keep the status; if something is left to do, carry on.',
    decisionRequired:
      'A proposal is on screen: set proposalDecision, or type instead (ignore).',
    retry: (error: string) =>
      `Your last reply was malformed (${error}). Reply with one JSON object in the required format.`,
  },
} as const;
