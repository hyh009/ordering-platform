/**
 * The proposal card as the simulated guest meets it, and code playing the
 * card's UI.
 *
 * The real card blocks "accept" while a required choice is open and offers
 * only the options the menu has in stock. Code does the same for the guest:
 * `checkCardAction` judges what the guest wrote against the card, names
 * what is wrong, and only a valid action is turned into ids for the service.
 * A valid but wrong pick (medium asked, hot picked) is not blocked: it goes
 * through like a real guest's mistake and is for grading the final cart.
 *
 * The guest reads and writes names. Ids stay on this side.
 */

import type { AiOrderingOperation } from '@repo/shared';
import type { SimulatorMenu } from '@src/modules/aiOrdering/evaluation/simulator/menu';
import type {
  SimulatorCardAction,
  SimulatorCartLine,
  SimulatorDecision,
  SimulatorResolvedChoice,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

export type ProposalCardChoice = {
  modifierId: string;
  label: string;
  minSelect: number;
  maxSelect: number;
  options: { optionId: string; label: string }[];
  selectedOptionIds: string[];
};

export type ProposalCardItem = {
  operationId: string;
  /**
   * The name the card shows for the item, and what a pick names it by: the
   * product's menu name, or the headline when the cart line is not known.
   */
  name: string;
  /** The operation's summary, without its choices when it has them. */
  headline: string;
  choices: ProposalCardChoice[];
};

export type ProposalCard = { items: ProposalCardItem[] };

/** What each kind of problem carries, by the names the guest used. */
type CardProblemFields = {
  no_card: object;
  both_decisions: object;
  pick_without_accept: object;
  reject_without_message: object;
  malformed_pick: { text: string };
  unknown_item: { item: string };
  unknown_choice: { item: string; choice: string };
  unknown_option: { item: string; choice: string; option: string };
  choice_open: { item: string; choice: string };
  too_few: { item: string; choice: string; min: number };
  too_many: { item: string; choice: string; max: number };
};

export type CardProblemKind = keyof CardProblemFields;

/** Why a card action cannot be sent. */
export type CardProblem<K extends CardProblemKind = CardProblemKind> = {
  [Kind in K]: { kind: Kind } & CardProblemFields[Kind];
}[K];

export type CardCheck =
  | {
      ok: true;
      decision: SimulatorDecision;
      /** Empty on reject. */
      resolvedChoices: SimulatorResolvedChoice[];
    }
  | { ok: false; problems: CardProblem[] };

const normalize = (name: string) => name.trim().toLowerCase();

export function buildProposalCard(
  operations: AiOrderingOperation[],
  menu: SimulatorMenu,
  cart: SimulatorCartLine[],
): ProposalCard {
  return {
    items: operations.map((operation): ProposalCardItem => {
      if (operation.type === 'add_item') {
        return {
          operationId: operation.operationId,
          name: menu.productName(operation.item.productId),
          headline: operation.summaryWithoutChoices ?? operation.summary,
          choices: toChoices(operation.choices),
        };
      }

      const line = cart.find(
        (candidate) => candidate.itemId === operation.itemId,
      );
      const headline =
        operation.type === 'update_own_item'
          ? (operation.summaryWithoutChoices ?? operation.summary)
          : operation.summary;

      return {
        operationId: operation.operationId,
        name: line ? menu.productName(line.productId) : headline,
        headline,
        choices:
          operation.type === 'update_own_item'
            ? toChoices(operation.choices)
            : [],
      };
    }),
  };
}

function toChoices(
  choices:
    | Extract<AiOrderingOperation, { type: 'add_item' }>['choices']
    | undefined,
): ProposalCardChoice[] {
  return (choices ?? []).map((choice) => ({
    modifierId: choice.modifierId,
    label: choice.label,
    minSelect: choice.minSelect,
    maxSelect: choice.maxSelect,
    options: choice.options.map(({ optionId, label }) => ({
      optionId,
      label,
    })),
    selectedOptionIds: [...choice.selectedOptionIds],
  }));
}

/**
 * Judges a reply's card markers against the card on screen.
 *
 * Picks name an item, a choice and an option; an item name shared by several
 * lines of the card answers each line that has that choice. Choices are
 * checked on the whole card, because accepting keeps every line. `message` is
 * the text beside the markers: a reject needs some, to say what the guest
 * wants instead.
 */
export function checkCardAction(
  card: ProposalCard | null,
  action: SimulatorCardAction,
  message: string,
): CardCheck {
  if (!card) {
    return { ok: false, problems: [{ kind: 'no_card' }] };
  }

  const problems: CardProblem[] = action.malformedPicks.map((text) => ({
    kind: 'malformed_pick' as const,
    text,
  }));
  const accepts = action.decisions.includes('accept');
  const rejects = action.decisions.includes('reject');

  if (accepts && rejects) {
    problems.push({ kind: 'both_decisions' });
  }

  if (!accepts && action.picks.length > 0) {
    problems.push({ kind: 'pick_without_accept' });
  }

  if (rejects && !accepts && !message) {
    problems.push({ kind: 'reject_without_message' });
  }

  // What the guest picked, per line and choice.
  const picked = new Map<string, Set<string>>();
  const choiceKeyOf = (operationId: string, modifierId: string) =>
    `${operationId}\u0000${modifierId}`;

  for (const pick of action.picks) {
    const lines = card.items.filter(
      (item) => normalize(item.name) === normalize(pick.item),
    );

    if (lines.length === 0) {
      problems.push({ kind: 'unknown_item', item: pick.item });
      continue;
    }

    const targets = lines.flatMap((line) =>
      line.choices
        .filter((choice) => normalize(choice.label) === normalize(pick.choice))
        .map((choice) => ({ line, choice })),
    );

    if (targets.length === 0) {
      problems.push({
        kind: 'unknown_choice',
        item: pick.item,
        choice: pick.choice,
      });
      continue;
    }

    for (const { line, choice } of targets) {
      const option = choice.options.find(
        (candidate) => normalize(candidate.label) === normalize(pick.option),
      );

      if (!option) {
        problems.push({
          kind: 'unknown_option',
          item: pick.item,
          choice: pick.choice,
          option: pick.option,
        });
        continue;
      }

      const choiceKey = choiceKeyOf(line.operationId, choice.modifierId);
      picked.set(
        choiceKey,
        (picked.get(choiceKey) ?? new Set()).add(option.optionId),
      );
    }
  }

  if (accepts && !rejects) {
    for (const item of card.items) {
      for (const choice of item.choices) {
        const selectedCount =
          picked.get(choiceKeyOf(item.operationId, choice.modifierId))?.size ??
          choice.selectedOptionIds.length;

        if (selectedCount === 0 && choice.minSelect > 0) {
          problems.push({
            kind: 'choice_open',
            item: item.name,
            choice: choice.label,
          });
        } else if (selectedCount < choice.minSelect) {
          problems.push({
            kind: 'too_few',
            item: item.name,
            choice: choice.label,
            min: choice.minSelect,
          });
        } else if (selectedCount > choice.maxSelect) {
          problems.push({
            kind: 'too_many',
            item: item.name,
            choice: choice.label,
            max: choice.maxSelect,
          });
        }
      }
    }
  }

  if (problems.length > 0) {
    return { ok: false, problems: dedupe(problems) };
  }

  if (!accepts) {
    return { ok: true, decision: 'reject', resolvedChoices: [] };
  }

  return {
    ok: true,
    decision: 'accept',
    resolvedChoices: [...picked].map(([choiceKey, optionIds]) => {
      const [operationId = '', modifierId = ''] = choiceKey.split('\u0000');

      return { operationId, modifierId, optionIds: [...optionIds] };
    }),
  };
}

function dedupe(problems: CardProblem[]): CardProblem[] {
  const seen = new Set<string>();

  return problems.filter((problem) => {
    const id = JSON.stringify(problem);

    if (seen.has(id)) {
      return false;
    }

    seen.add(id);
    return true;
  });
}
