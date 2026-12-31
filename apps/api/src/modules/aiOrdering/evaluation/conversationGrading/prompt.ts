/**
 * What the two graders are sent: one asks what the guest did badly, the other
 * lists the assistant's problems. A grader's first message is the
 * same for a whole run, so a provider can cache it; the second holds one
 * conversation. Points are in neither.
 */

import {
  expectedFinalCart,
  type ResolvedCartLine,
} from '@src/modules/aiOrdering/evaluation/simulator/expectedCart';
import { localizedName } from '@src/modules/aiOrdering/evaluation/simulator/menu';

import type {
  AiOrderingOperation,
  AiOrderingResponse,
  LocalizedStringDto,
  PublicMenuDto,
} from '@repo/shared';
import type { AiOrderingEvalConversationEntity } from '@src/models/aiOrderingEval/model';
import type { AiOrderingEvalProblemType } from '@src/modules/aiOrdering/evaluation/conversationGrading/problemTypes';
import type {
  SimulatorStopReason,
  SimulatorTurnRecord,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

const GUEST_ROLE = `你要檢查一段點餐對話。「顧客」是一個 AI 依照指定的目標扮演的，用來測試 AI 點餐助理（「助理」）。
你要列出顧客做得不好的地方，並判斷最後的購物車跟目標不一樣是不是顧客造成的，不評斷助理。

如果是顧客漏點、點錯或多點，讓最後的購物車跟「目標完成時的購物車」不一樣，就是顧客造成的。
如果購物車不一樣是因為助理出錯，就不是顧客造成的。`;

const GUEST_ANSWER_FORMAT = `回覆一個 JSON 物件：
- guestCausedMismatch：購物車不一樣而且是顧客造成的填 true，其他情況填 false。
- guestIssues：不管購物車對不對，都列出顧客每一個問題，沒有就填空陣列。每一項：
  - type：
    - "missed"：沒照目標。目標裡的步驟沒做、做法不同，或做了目標以外的事。
    - "poor"：處理不好。例如說的話前後矛盾、重複要求已經完成的事、
      誤以為某件事做完了、答非所問。
  - step：這個問題屬於「顧客的目標」清單的第幾項（填編號，不是回合數）；不屬於任何一項就填 null。
  - reason：用繁體中文一句話，寫明相關的回合，以及顧客實際做了什麼。`;

const ASSISTANT_ROLE = `你要檢查一段點餐對話。「助理」是餐廳的 AI 點餐助理，「顧客」是來點餐的人。
請依照評分標準，列出助理在對話中出現的問題。
顧客有沒有照指定的目標扮演，由另一個評分員判斷，你只看助理的表現。`;

/** How the card works: the agreed wording, the same for every run. */
const cardExplanation = (
  afterFirstBullet: string[] = [],
) => `這個助理原本搭配網頁使用，它的回覆會和畫面上的卡片一起出現：
${['- 助理不能直接改購物車，只能給提案卡。顧客按接受後，購物車才會變。', ...afterFirstBullet].join('\n')}
- 卡片上有還沒選的選項是正常設計。網頁會直接列出選項讓顧客點，所以助理不用再打字問一次。
- 必選選項還沒選完時，卡片不能接受。
- 顧客可以在接受時一起點選項，也可以打字回答、由助理再給一張填好的新卡。打字回答多出來的一輪是正常的，不算鬼打牆。
- 選項題和商品清單在網頁上也是可以點的。

正常點一樣東西的過程：顧客點餐 → 助理給卡片 → 顧客點選項並接受；或打字選選項 → 助理給填好的卡片 → 顧客接受。

以上只說明畫面怎麼運作。助理有沒有理解顧客的話，仍照標準判斷。`;

/** Said to the assistant's grader only. */
const PENDING_CARD_LINE =
  '- 顧客接受之前，助理的話如果讓顧客以為已經完成，算誤導性言論。';

const LEVEL_NAMES = { small: '小', medium: '中', large: '大' } as const;

/** The standard's text, without points. Two equal texts grade alike. */
export function renderStandard(types: AiOrderingEvalProblemType[]): string {
  return types
    .map((type) => {
      const head = `**${type.name}**：${type.text}`;

      if (!('levels' in type.deduction)) return head;

      const { levels } = type.deduction;

      return [
        head,
        ...(['small', 'medium', 'large'] as const).map(
          (level) => `- ${LEVEL_NAMES[level]}：${levels[level].text}`,
        ),
      ].join('\n');
    })
    .join('\n\n');
}

function renderAnswerFormat(types: AiOrderingEvalProblemType[]): string {
  const names = (matching: AiOrderingEvalProblemType[]) =>
    matching.map((type) => type.name).join('、');
  const withLevels = types.filter((type) => 'levels' in type.deduction);
  const perProduct = types.filter((type) => type.countedPer === 'product');
  const perKind = types.filter((type) => type.countedPer === 'kind');

  return [
    '回覆一個 JSON 物件：',
    '- problems：問題清單，沒有問題時是空陣列。每個問題包含：',
    `  - type：問題種類代號。${types.map((type) => `${type.id}＝${type.name}`).join('、')}。`,
    `  - level：small（小）、medium（中）或 large（大）。${names(withLevels)}要填。其他問題填 null。`,
    '  - firstTurn、lastTurn：問題開始和結束的回合編號。',
    `  - product：${names(perProduct)}填相關商品在菜單上的代號，跟單一商品無關時填 null。其他問題填 null。`,
    `  - kind：${names(perKind)}填這種問題的簡短名稱，同一種用同一個名稱。其他問題填 null。`,
    '  - reason：用繁體中文一句話說明原因。',
  ].join('\n');
}

/** A name in Chinese, with the English one a conversation may use. */
function bothNames(name: LocalizedStringDto): string {
  const main = localizedName(name, 'zh-TW');

  return name.en && name.en !== main ? `${main}（${name.en}）` : main;
}

type Names = {
  /** `P1 名稱`, or the id of a product the menu lacks. */
  product(productId: string): string;
  option(optionId: string): string;
  line(line: {
    productId: string;
    quantity: number;
    optionIds: string[];
  }): string;
};

/** Each product's code, in menu order. */
function productCodes(menu: PublicMenuDto): Map<string, string> {
  const codes = new Map<string, string>();

  for (const group of menu.groups) {
    for (const product of group.products) {
      if (!codes.has(product.id)) {
        codes.set(product.id, `P${codes.size + 1}`);
      }
    }
  }

  return codes;
}

function menuNames(menu: PublicMenuDto): Names {
  const codes = productCodes(menu);
  const products = new Map(
    menu.groups.flatMap((group) =>
      group.products.map((product) => [product.id, product.name] as const),
    ),
  );
  const options = new Map(
    menu.modifiers.flatMap((modifier) =>
      modifier.options.map((option) => [option.id, option.name] as const),
    ),
  );
  const product = (productId: string) => {
    const name = products.get(productId);

    return name
      ? `${codes.get(productId)} ${localizedName(name, 'zh-TW')}`
      : productId;
  };
  const option = (optionId: string) => {
    const name = options.get(optionId);

    return name ? localizedName(name, 'zh-TW') : optionId;
  };

  return {
    product,
    option,
    line: ({ productId, quantity, optionIds }) =>
      `- ${product(productId)} ×${quantity}${
        optionIds.length > 0 ? `（${optionIds.map(option).join('、')}）` : ''
      }`,
  };
}

function renderMenu(menu: PublicMenuDto): string {
  const codes = productCodes(menu);
  const listed = new Set<string>();
  const modifiers = new Map(menu.modifiers.map((m) => [m.id, m]));
  const metadata = new Map(
    [...menu.tags, ...menu.allergens, ...menu.dietaryMarkers].map((item) => [
      item.id,
      localizedName(item.name, 'zh-TW'),
    ]),
  );
  const labels = (ids: string[]) =>
    ids.map((id) => metadata.get(id) ?? id).join('、');

  return menu.groups
    .map((group) => {
      const products = group.products.flatMap((product) => {
        if (listed.has(product.id)) return [];
        listed.add(product.id);

        const description = localizedName(product.description, 'zh-TW');
        const tags = [...product.tagIds, ...product.dietaryMarkerIds];

        return [
          `${codes.get(product.id)} ${bothNames(product.name)} $${product.price}${product.isSoldOut ? '（售完）' : ''}`,
          ...(description ? [`  說明：${description}`] : []),
          ...(tags.length > 0 ? [`  標籤：${labels(tags)}`] : []),
          ...(product.allergenIds.length > 0
            ? [`  過敏原：${labels(product.allergenIds)}`]
            : []),
          ...product.modifierIds.flatMap((id) => {
            const modifier = modifiers.get(id);

            if (!modifier) return [];

            const options = modifier.options
              .map(
                (option) =>
                  `${bothNames(option.name)}${option.priceAdjustment ? ` ${option.priceAdjustment > 0 ? '+' : ''}${option.priceAdjustment}` : ''}${option.isDefault ? '（預設）' : ''}${option.isSoldOut ? '（售完）' : ''}`,
              )
              .join('、');

            return [
              `  ${bothNames(modifier.name)}（最少選 ${modifier.minSelect}，最多選 ${modifier.maxSelect}）：${options}`,
            ];
          }),
        ];
      });
      const title = group.category ? bothNames(group.category.name) : '其他';

      return [`### ${title}`, ...products].join('\n');
    })
    .join('\n\n');
}

export function buildGuestGradingInstructions(): string {
  return [
    GUEST_ROLE,
    `## 卡片怎麼運作\n\n${cardExplanation()}`,
    `## 回覆格式\n\n${GUEST_ANSWER_FORMAT}`,
  ].join('\n\n');
}

export function buildAssistantGradingInstructions(
  menu: PublicMenuDto,
  types: AiOrderingEvalProblemType[],
): { text: string; productIds: Map<string, string> } {
  const text = [
    ASSISTANT_ROLE,
    `## 評分標準\n\n${renderStandard(types)}`,
    `## 卡片怎麼運作\n\n${cardExplanation([PENDING_CARD_LINE])}`,
    `## 回覆格式\n\n${renderAnswerFormat(types)}`,
    `## 菜單\n\n${renderMenu(menu)}`,
  ].join('\n\n');

  return {
    text,
    productIds: new Map(
      [...productCodes(menu)].map(([id, code]) => [code, id]),
    ),
  };
}

const OPERATION_NAMES: Record<AiOrderingOperation['type'], string> = {
  add_item: '新增',
  update_own_item: '修改',
  remove_own_item: '移除',
};

function renderOperation(
  operation: AiOrderingOperation,
  names: Names,
): string[] {
  const choices =
    operation.type === 'remove_own_item' ? undefined : operation.choices;
  const summary =
    operation.type !== 'remove_own_item' && choices
      ? (operation.summaryWithoutChoices ?? operation.summary)
      : operation.summary;
  const product =
    operation.type === 'add_item'
      ? `［${names.product(operation.item.productId)}］`
      : '';

  return [
    `- ${OPERATION_NAMES[operation.type]}${product}：${summary}`,
    ...(choices ?? []).map((choice) => {
      const selected = choice.options
        .filter(({ optionId }) => choice.selectedOptionIds.includes(optionId))
        .map(({ label }) => label);

      return `  ${choice.label}（${choice.isRequired ? '必選' : '可選'}）：${
        selected.length > 0 ? `已選 ${selected.join('、')}` : '未選'
      }。選項：${choice.options.map(({ label }) => label).join('、')}`;
    }),
  ];
}

function renderResponse(response: AiOrderingResponse, names: Names): string[] {
  const reply = `助理：${response.reply}`;

  switch (response.type) {
    case 'choices':
      return [
        reply,
        `選項題：${response.question}（${response.options.map(({ label }) => label).join('、')}）`,
      ];
    case 'products':
      return [
        reply,
        `商品清單：${response.productIds.map(names.product).join('、')}`,
      ];
    case 'proposal':
      return [
        reply,
        response.confirmationRequired
          ? '提案卡（等顧客接受，尚未生效）：'
          : '提案卡（直接套用到購物車）：',
        ...response.operations.flatMap((operation) =>
          renderOperation(operation, names),
        ),
      ];
    default:
      return [reply];
  }
}

function renderCart(
  lines: (ResolvedCartLine | SimulatorTurnRecord['cartAfter'][number])[],
  names: Names,
): string[] {
  return lines.length > 0 ? lines.map(names.line) : ['（空的）'];
}

function renderTurn(
  turn: SimulatorTurnRecord,
  names: Names,
  outOfTurns: boolean,
): string {
  const lines: string[] = [];
  let reply:
    | Extract<
        SimulatorTurnRecord['events'][number],
        { type: 'simulator' }
      >['reply']
    | undefined;
  let sent = false;

  for (const event of turn.events) {
    switch (event.type) {
      case 'simulator':
        reply = event.reply;
        break;
      case 'assistant':
        sent = true;
        lines.push(
          event.answer
            ? `顧客按了選項：${event.message}`
            : `顧客：${event.message}`,
          ...renderResponse(event.response, names),
        );
        break;
      case 'decision': {
        const picked = (event.resolvedChoices ?? [])
          .flatMap((choice) => choice.optionIds)
          .map(names.option);

        lines.push(
          `顧客${event.decision === 'accept' ? '接受' : '拒絕'}提案卡${picked.length > 0 ? `（選了 ${picked.join('、')}）` : ''}`,
          ...(event.reply ? [`助理：${event.reply}`] : []),
        );
        break;
      }
    }
  }

  const accepted = reply?.card?.decisions.includes('accept');

  if (accepted && !turn.events.some((event) => event.type === 'decision')) {
    lines.push('顧客要接受提案卡，但沒有完成');
  }

  // Text written beside an ending was never sent. Beside an accept it was to be
  // sent only where the decision says so.
  const messageFollows = turn.events.some(
    (event) => event.type === 'decision' && event.messageFollows,
  );

  // A message the turn limit kept from being sent is left out: shown with no
  // answer, it reads as the assistant ignoring the guest.
  if (!outOfTurns && !sent && (!accepted || messageFollows) && reply?.message) {
    if (!(reply.leaves && reply.submits !== undefined)) {
      lines.push(`顧客：${reply.message}`, '（助理沒有回覆）');
    }
  }

  // Older runs made an ending wait for the guest to read the answer: the
  // conversation went on, and the record says so.
  const wentOn = turn.events.some(
    (event) => event.type === 'guard' && event.kind === 'end_after_answer',
  );

  if (reply?.leaves && !wentOn) {
    lines.push(reply.submits ? '顧客送出訂單' : '顧客結束對話');
  }

  return [
    `### 第 ${turn.turnNumber} 回合`,
    ...lines,
    '這回合後的購物車（不含尚未接受的提案）：',
    ...renderCart(turn.cartAfter, names),
  ].join('\n');
}

type StopLines = Partial<Record<SimulatorStopReason, string>>;

const STALLED_LINE = '對話因購物車多回合沒有變化而停止。';

/** Why code, not the guest, ended a conversation; none for one that was `done`. */
const GUEST_STOP_LINES: StopLines = {
  gave_up:
    '顧客放棄點餐，對話在這裡結束。如果是因為同一件事要求了至少 3 次、助理給的卡片內容還是不對，或一直沒有照顧客說的處理，沒做完的事不算顧客的問題，也不算顧客造成的。如果助理其實做到了、只是在走提案卡的選選項和接受步驟，或顧客還沒要求到 3 次就放棄，算顧客的問題。',
  budget_exceeded:
    '對話超過回合上限，在這裡被停止。請只依上面已經發生的內容評分；因為被停止而還沒做的事，不算任何一方的問題，也不算顧客造成的。',
  stalled: STALLED_LINE,
};

const ASSISTANT_STOP_LINES: StopLines = {
  gave_up: '顧客放棄點餐，對話在這裡結束。',
  budget_exceeded:
    '對話超過回合上限，在這裡被停止。請只依上面已經發生的內容評分；因為被停止而還沒做的事，不算任何一方的問題。',
  stalled: STALLED_LINE,
};

type GradedTurns = Pick<
  AiOrderingEvalConversationEntity,
  'turns' | 'finalOwnCart' | 'stopReason'
>;

/** What happened: the turns, why they stopped, and the cart they left. */
function renderConversation(
  conversation: GradedTurns,
  names: Names,
  stopLines: StopLines,
): string[] {
  const stopLine =
    conversation.stopReason && stopLines[conversation.stopReason];

  return [
    `## 對話\n\n${conversation.turns
      .map((turn) =>
        renderTurn(turn, names, conversation.stopReason === 'budget_exceeded'),
      )
      .join('\n\n')}`,
    ...(stopLine ? [stopLine] : []),
    `## 最後的購物車\n\n${renderCart(conversation.finalOwnCart, names).join('\n')}`,
  ];
}

/** One conversation for the guest's grader: the goal, and what happened. */
export function buildGuestGradingInput(
  conversation: GradedTurns & Pick<AiOrderingEvalConversationEntity, 'goal'>,
  menu: PublicMenuDto,
): string {
  const names = menuNames(menu);
  const expected = expectedFinalCart(conversation.goal, menu);
  const goal = [
    ...conversation.goal.steps.map(
      (step, index) => `${index + 1}. ${step.text}`,
    ),
    ...(expected
      ? ['目標完成時的購物車：', ...renderCart(expected, names)]
      : []),
  ];

  return [
    `## 顧客的目標\n\n${goal.join('\n')}`,
    ...renderConversation(conversation, names, GUEST_STOP_LINES),
  ].join('\n\n');
}

/** One conversation for the assistant's grader, which is not told the goal. */
export function buildAssistantGradingInput(
  conversation: GradedTurns,
  menu: PublicMenuDto,
): string {
  return renderConversation(
    conversation,
    menuNames(menu),
    ASSISTANT_STOP_LINES,
  ).join('\n\n');
}
