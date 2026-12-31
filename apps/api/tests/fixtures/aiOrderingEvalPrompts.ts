/**
 * Every text the simulated guest and the two graders can be sent, rendered for
 * fixed samples. `aiOrderingEval.versions.test.ts` hashes the two lists.
 *
 * The samples are kept here, apart from other tests' fixtures, so that only a
 * change to a prompt changes a hash. A new text, or a new branch that renders
 * one, needs a sample here.
 */

import { AI_ORDERING_EVAL_PROBLEM_TYPES } from '../../src/modules/aiOrdering/evaluation/conversationGrading/problemTypes.js';
import {
  buildAssistantGradingInput,
  buildAssistantGradingInstructions,
  buildGuestGradingInput,
  buildGuestGradingInstructions,
} from '../../src/modules/aiOrdering/evaluation/conversationGrading/prompt.js';
import {
  assistantResponseSchema,
  guestResponseSchema,
} from '../../src/modules/aiOrdering/evaluation/conversationGrading/response.js';
import { BUILT_IN_RULES } from '../../src/modules/aiOrdering/evaluation/generator/builtIns.js';
import { STEP_TEMPLATES } from '../../src/modules/aiOrdering/evaluation/generator/text.js';
import { renderSimulatorBrief } from '../../src/modules/aiOrdering/evaluation/simulator/brief.js';
import { createSimulatorMenu } from '../../src/modules/aiOrdering/evaluation/simulator/menu.js';
import {
  SIMULATOR_NOTES,
  renderAssistantEntry,
  renderCardPress,
  renderCardProblem,
  renderCardRetry,
  renderSimulatorPrompt,
} from '../../src/modules/aiOrdering/evaluation/simulator/view.js';

import type {
  CardProblem,
  ProposalCard,
  ProposalCardChoice,
} from '../../src/modules/aiOrdering/evaluation/simulator/card.js';
import type { GoalDiffLine } from '../../src/modules/aiOrdering/evaluation/simulator/goalDiff.js';
import type {
  SimulatorGoal,
  SimulatorStopReason,
  SimulatorTurnRecord,
} from '../../src/modules/aiOrdering/evaluation/simulator/types.js';
import type { AiOrderingResponse, PublicMenuDto } from '@repo/shared';

const LOCALES = ['zh-TW', 'en'] as const;

const name = (zh: string, en: string) => ({ 'zh-TW': zh, en });

const option = (
  id: string,
  zh: string,
  en: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name: name(zh, en),
  priceAdjustment: 0,
  isDefault: false,
  isSoldOut: false,
  ...extra,
});

const product = (
  id: string,
  zh: string,
  en: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  name: name(zh, en),
  price: 100,
  isSoldOut: false,
  modifierIds: [],
  tagIds: [],
  allergenIds: [],
  dietaryMarkerIds: [],
  ...extra,
});

const MENU = {
  groups: [
    {
      category: { id: 'cat-main', name: name('主食', 'Mains') },
      products: [
        product('rice', '飯', 'Rice', {
          description: name('白飯', 'White rice'),
          modifierIds: ['size'],
          tagIds: ['tag'],
          allergenIds: ['allergen'],
          dietaryMarkerIds: ['marker'],
        }),
        product('soup', '湯', 'Soup', { isSoldOut: true }),
      ],
    },
    { products: [product('tea', '茶', '茶')] },
  ],
  modifiers: [
    {
      id: 'size',
      name: name('份量', 'Size'),
      minSelect: 1,
      maxSelect: 1,
      options: [
        option('small', '小', 'Small', { isDefault: true }),
        option('large', '大', 'Large', { priceAdjustment: 20 }),
        option('half', '半', 'Half', {
          priceAdjustment: -10,
          isSoldOut: true,
        }),
      ],
    },
  ],
  tags: [{ id: 'tag', name: name('招牌', 'Signature') }],
  allergens: [{ id: 'allergen', name: name('麩質', 'Gluten') }],
  dietaryMarkers: [{ id: 'marker', name: name('素食', 'Vegetarian') }],
} as unknown as PublicMenuDto;

const goal = (changes: Partial<SimulatorGoal> = {}): SimulatorGoal => ({
  id: 'sample',
  source: 'sampled',
  seed: 1,
  locale: 'zh-TW',
  rules: [],
  knobs: {
    delivery: 'all_at_once',
    naming: 'exact',
    tone: 'polite',
    options: 'say_all',
  },
  endType: 'complete',
  steps: [
    {
      text: '點一碗飯',
      kind: 'order',
      expectedCart: [{ productId: 'rice', quantity: 1, optionIds: ['large'] }],
    },
  ],
  ...changes,
});

/** Every knob value, tone wording, end type, and the one-off task's lines. */
function briefs(): string[] {
  const goals: SimulatorGoal[] = [];

  for (const locale of LOCALES) {
    for (const tone of ['polite', 'brief', 'chatty'] as const) {
      // The seed picks the wording; this many reach all three of a tone's.
      for (let seed = 1; seed <= 12; seed += 1) {
        goals.push(
          goal({ locale, seed, knobs: { ...goal().knobs, tone: tone } }),
        );
      }
    }

    goals.push(
      goal({
        locale,
        knobs: {
          delivery: 'one_by_one',
          naming: 'casual',
          tone: 'polite',
          options: 'wait_to_be_asked',
        },
        answers: [
          {
            productId: 'rice',
            modifierId: 'size',
            optionIds: ['small', 'large'],
          },
        ],
        steps: [
          { text: '點一碗飯', kind: 'order' },
          { text: '多加一份再拿掉', kind: 'landmine' },
        ],
      }),
      ...(['abandon', 'question', 'sold_out'] as const).map((endType) =>
        goal({ locale, endType }),
      ),
    );
  }

  return goals.map((sample) =>
    renderSimulatorBrief(sample, createSimulatorMenu(MENU, sample.locale)),
  );
}

const choice = (
  changes: Partial<ProposalCardChoice> = {},
): ProposalCardChoice => ({
  modifierId: 'size',
  label: '份量',
  minSelect: 1,
  maxSelect: 1,
  options: [
    { optionId: 'small', label: '小' },
    { optionId: 'large', label: '大' },
  ],
  selectedOptionIds: ['small'],
  ...changes,
});

const item = (
  changes: Partial<ProposalCard['items'][number]> = {},
): ProposalCard['items'][number] => ({
  operationId: 'op-1',
  type: 'add_item',
  name: '飯',
  headline: '+ 飯 ×2',
  choices: [],
  ...changes,
});

const FILLED_CARD: ProposalCard = {
  items: [
    item({
      choices: [
        choice(),
        choice({ minSelect: 0, maxSelect: 2, selectedOptionIds: [] }),
        choice({
          minSelect: 2,
          maxSelect: 2,
          selectedOptionIds: ['small', 'large'],
        }),
        choice({
          minSelect: 2,
          maxSelect: 3,
          selectedOptionIds: ['small', 'large'],
        }),
      ],
    }),
    item({ type: 'update_own_item', headline: '改成大份' }),
    item({ type: 'remove_own_item', headline: '− 飯' }),
  ],
};

const OPEN_CARD: ProposalCard = {
  items: [item({ choices: [choice({ selectedOptionIds: [] })] })],
};

const PLAIN_CARD: ProposalCard = { items: [item()] };

const CARD_PROBLEMS: CardProblem[] = [
  { kind: 'no_card' },
  { kind: 'pick_without_accept' },
  { kind: 'malformed_pick', text: '大' },
  { kind: 'unknown_item', item: '麵' },
  { kind: 'unknown_choice', item: '飯', choice: '甜度' },
  { kind: 'unknown_option', item: '飯', choice: '份量', option: '特大' },
  { kind: 'choice_open', item: '飯', choice: '份量' },
  { kind: 'too_few', item: '飯', choice: '份量', min: 2 },
  { kind: 'too_many', item: '飯', choice: '份量', max: 1 },
];

const addOperation = {
  operationId: 'op-1',
  type: 'add_item' as const,
  item: { productId: 'rice', quantity: 1, optionIds: [] },
  summary: '飯 ×1（小）',
  summaryWithoutChoices: '飯 ×1',
  choices: [
    {
      modifierId: 'size',
      label: '份量',
      minSelect: 1,
      maxSelect: 1,
      isRequired: true,
      options: [{ optionId: 'small', label: '小' }],
      selectedOptionIds: ['small'],
    },
    {
      modifierId: 'extra',
      label: '加料',
      minSelect: 0,
      maxSelect: 1,
      isRequired: false,
      options: [{ optionId: 'egg', label: '蛋' }],
      selectedOptionIds: [],
    },
  ],
};

const OPERATIONS = [
  addOperation,
  {
    operationId: 'op-2',
    type: 'update_own_item',
    itemId: 'item-1',
    summary: '飯改成大份',
  },
  {
    operationId: 'op-3',
    type: 'remove_own_item',
    itemId: 'item-2',
    summary: '移除湯',
  },
];

const response = (value: Record<string, unknown>) =>
  ({ reply: '好的', ...value }) as unknown as AiOrderingResponse;

const RESPONSES = [
  response({ type: 'message' }),
  response({
    type: 'choices',
    question: '哪一種？',
    options: [
      { id: 'a', label: '飯' },
      { id: 'b', label: '茶' },
    ],
  }),
  response({ type: 'products', productIds: ['rice', 'tea', 'gone'] }),
  response({
    type: 'proposal',
    confirmationRequired: true,
    operations: OPERATIONS,
  }),
  response({
    type: 'proposal',
    confirmationRequired: false,
    operations: OPERATIONS,
  }),
];

const GOAL_DIFF: GoalDiffLine[] = [
  {
    kind: 'missing',
    productId: 'rice',
    optionIds: ['large'],
    sharedProduct: true,
    quantity: 1,
  },
  {
    kind: 'extra',
    productId: 'tea',
    optionIds: [],
    sharedProduct: false,
    quantity: 2,
  },
  {
    kind: 'quantity',
    productId: 'rice',
    optionIds: ['small'],
    sharedProduct: false,
    wanted: 2,
    have: 1,
  },
  {
    kind: 'option',
    productId: 'rice',
    optionIds: [],
    sharedProduct: false,
    modifierId: 'size',
    wantedOptionIds: ['small', 'large'],
    haveOptionIds: [],
  },
];

const CART = [
  { itemId: 'item-1', productId: 'rice', quantity: 1, optionIds: ['small'] },
  { itemId: 'item-2', productId: 'tea', quantity: 2, optionIds: [] },
];

/** The turn prompts, card presses, and the messages after a refused reply. */
function guestMessages(): string[] {
  return LOCALES.flatMap((locale) => {
    const menu = createSimulatorMenu(MENU, locale);
    const entries = RESPONSES.map((value) => renderAssistantEntry(value, menu));
    const transcript = [
      { who: 'guest' as const, text: '我要飯', turn: 1 },
      ...entries.map((entry) => ({ ...entry, turn: 2 })),
    ];
    const waiting = (
      pending: Parameters<typeof renderSimulatorPrompt>[0]['pending'],
    ) =>
      renderSimulatorPrompt({
        menu,
        transcript,
        cart: CART,
        pending,
        turnNumber: 3,
      });

    return [
      renderSimulatorPrompt({
        menu,
        transcript: [],
        cart: [],
        pending: {},
        goalDiff: [],
        oneOffTask: { notes: [] },
        turnNumber: 1,
      }),
      renderSimulatorPrompt({
        menu,
        transcript,
        cart: CART,
        pending: {},
        goalDiff: GOAL_DIFF,
        oneOffTask: { notes: [{ turn: 1, text: '還沒做完' }] },
      }),
      // The latest reply's record, with nothing waiting any more.
      ...entries.map((entry) =>
        renderSimulatorPrompt({
          menu,
          transcript: [entry],
          cart: CART,
          pending: {},
        }),
      ),
      ...[FILLED_CARD, OPEN_CARD, PLAIN_CARD].flatMap((card) =>
        (['either', 'click', 'talk'] as const).map((cardStyle) =>
          waiting({ card, cardStyle }),
        ),
      ),
      waiting({ question: { question: '哪一種？', labels: ['飯', '茶'] } }),
      waiting({ products: ['飯', '茶'] }),
      renderCardPress(
        FILLED_CARD,
        [{ operationId: 'op-1', modifierId: 'size', optionIds: ['large'] }],
        menu,
      ),
      ...CARD_PROBLEMS.map((problem) => renderCardProblem(problem, locale)),
      ...(['click', 'talk'] as const).flatMap((style) =>
        [CARD_PROBLEMS, [CARD_PROBLEMS[6]!], [CARD_PROBLEMS[0]!]].map(
          (problems) => renderCardRetry(OPEN_CARD, problems, locale, style),
        ),
      ),
      SIMULATOR_NOTES[locale].retry,
      SIMULATOR_NOTES[locale].retryWithCard,
    ];
  });
}

const simulatorEvent = (reply: Record<string, unknown>) => ({
  type: 'simulator',
  raw: '',
  reply: { message: '', leaves: false, ...reply },
  attempts: 1,
  durationMs: 1,
});

const accept = { decisions: ['accept'], picks: [], malformedPicks: [] };

const decision = (changes: Record<string, unknown>) => ({
  type: 'decision',
  proposalId: 'proposal',
  durationMs: 1,
  ...changes,
});

/** One turn of each shape a grader is shown. */
const TURNS = [
  [
    simulatorEvent({ message: '我要飯' }),
    ...RESPONSES.map((value, index) => ({
      type: 'assistant',
      message: '我要飯',
      ...(index === 1 ? { answer: { promptId: 'p', optionId: 'a' } } : {}),
      response: value,
      durationMs: 1,
    })),
  ],
  [
    simulatorEvent({ card: accept }),
    decision({
      decision: 'accept',
      resolvedChoices: [
        { operationId: 'op-1', modifierId: 'size', optionIds: ['large'] },
      ],
      reply: '加好了',
    }),
  ],
  [decision({ decision: 'reject' })],
  [simulatorEvent({ card: accept })],
  [simulatorEvent({ message: '還有嗎' })],
  [simulatorEvent({ leaves: true, submits: true })],
  [simulatorEvent({ leaves: true, submits: false })],
].map((events, index) => ({
  turnNumber: index + 1,
  events,
  cartAfter: index === 0 ? [] : CART,
})) as unknown as SimulatorTurnRecord[];

const STOP_REASONS: SimulatorStopReason[] = [
  'done',
  'gave_up',
  'budget_exceeded',
  'stalled',
];

/** Instructions, conversations, and the answer shapes asked for. */
function graderMessages(): string[] {
  const conversations = STOP_REASONS.map((stopReason) => ({
    goal: goal(),
    turns: TURNS,
    finalOwnCart: CART,
    stopReason,
  }));
  const assistant = buildAssistantGradingInstructions(
    MENU,
    AI_ORDERING_EVAL_PROBLEM_TYPES,
  );

  return [
    buildGuestGradingInstructions(),
    assistant.text,
    ...conversations.flatMap((conversation) => [
      buildGuestGradingInput(conversation, MENU),
      buildAssistantGradingInput(conversation, MENU),
    ]),
    // A goal with no expected cart, and a conversation that left none.
    buildGuestGradingInput(
      {
        goal: goal({ steps: [{ text: '問問題', kind: 'question' }] }),
        turns: [],
        finalOwnCart: [],
      },
      MENU,
    ),
    JSON.stringify(guestResponseSchema()),
    JSON.stringify(
      assistantResponseSchema(AI_ORDERING_EVAL_PROBLEM_TYPES, [
        ...assistant.productIds.keys(),
      ]),
    ),
  ];
}

/**
 * The fixed words of sampled goals, which the brief carries into the guest's
 * prompt. A store's own rules are data, stored with the run.
 */
const goalTexts = (): string[] => {
  const item = { name: '紅茶', quantity: 2, options: ['少冰', '半糖'] };
  const bare = { name: '白飯', quantity: 1, options: [] };
  return [
    ...Object.values(STEP_TEMPLATES).flatMap((templates) => [
      templates.list([item, bare], false),
      templates.list([item, bare], true),
      templates.instruction('…'),
      templates.soldOut(item),
      templates.soldOut(bare),
    ]),
    ...BUILT_IN_RULES.flatMap(({ action }) =>
      action.kind === 'instruction' ? [action.text] : [],
    ),
  ];
};

export const guestPromptSamples = (): string[] => [
  ...goalTexts(),
  ...briefs(),
  ...guestMessages(),
];

export const graderPromptSamples = (): string[] => graderMessages();
