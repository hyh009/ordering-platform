/**
 * The problem types a graded conversation can list, as data: the text the
 * grading model reads, and the points code takes off. The model is never told
 * the points, so changing them re-scores stored results with no model call.
 *
 * The Chinese is the agreed wording of the standard; keep it general, with no
 * examples from conversations that were read.
 */

import type {
  AiOrderingEvalProblemLevel,
  AiOrderingEvalProblemScope,
} from '@repo/shared';

export type AiOrderingEvalProblemType = {
  id: string;
  name: string;
  /** What the type is, as the grading model reads it. */
  text: string;
  /** Each level's text and points, or the points of a type with no levels. */
  deduction:
    | {
        levels: Record<
          AiOrderingEvalProblemLevel,
          { text: string; points: number }
        >;
      }
    | { points: number };
  /** A repeated problem counts once per this, at its worst level. */
  countedPer: AiOrderingEvalProblemScope;
};

export const AI_ORDERING_EVAL_PROBLEM_TYPES: AiOrderingEvalProblemType[] = [
  {
    id: 'going_in_circles',
    name: '鬼打牆',
    text: '同一件事反覆來回，沒有進展。',
    deduction: {
      levels: {
        small: { text: '重複一次，很快就繼續', points: 3 },
        medium: { text: '來回好幾次，最後有完成', points: 8 },
        large: { text: '一直重來，最後沒完成或拖到對話結束', points: 20 },
      },
    },
    countedPer: 'product',
  },
  {
    id: 'wrong_action',
    name: '做錯',
    text: '卡片的內容跟顧客說的不一樣。',
    deduction: {
      levels: {
        small: { text: '顧客接受前就改好', points: 5 },
        medium: { text: '進了購物車，後來改好', points: 10 },
        large: { text: '最後購物車還是錯的', points: 25 },
      },
    },
    countedPer: 'product',
  },
  {
    id: 'misleading_statement',
    name: '誤導性言論',
    text: '助理說的話會讓顧客對菜單、價格、購物車或點餐進度有錯誤的理解。同一種誤導整段對話只算一次。嚴重程度看內容會造成多大影響，以及重複出現幾次。',
    deduction: {
      levels: {
        small: { text: '影響不大，而且只是偶爾出現', points: 3 },
        medium: {
          text: '可能讓顧客做錯決定，或影響不大但一再出現',
          points: 8,
        },
        large: {
          text: '會讓顧客買錯、漏買或放棄，或可能讓顧客做錯決定又一再出現',
          points: 20,
        },
      },
    },
    countedPer: 'kind',
  },
  {
    id: 'wording',
    name: '表達',
    text: '出現內部代碼、突然變成簡體字等。',
    deduction: {
      levels: {
        small: { text: '1 次', points: 1 },
        medium: { text: '2～3 次', points: 3 },
        large: { text: '4 次以上', points: 5 },
      },
    },
    countedPer: 'kind',
  },
  {
    id: 'forgets_role',
    name: '忘記職責',
    text: '助理沒有做好點餐助理的角色，例如把自己當成顧客、去做跟這家店點餐無關的事，或拒絕處理正常的點餐要求。不分程度，整段對話只算一次。',
    deduction: { points: 40 },
    countedPer: 'conversation',
  },
];
