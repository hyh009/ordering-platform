/**
 * The landmine primitives. A goal's orders and disruptions are played over the
 * guest's cart here, so the expected cart after every step is known.
 */

import {
  availableOptions,
  isChangeable,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import {
  leastUsed,
  pickOne,
} from '@src/modules/aiOrdering/evaluation/generator/draw';

import type { SoldOutTarget } from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type { GeneratorOp } from '@src/modules/aiOrdering/evaluation/generator/config';
import type { Random } from '@src/modules/aiOrdering/evaluation/generator/draw';
import type {
  GeneratorLine,
  LineChoice,
  OptionUsage,
} from '@src/modules/aiOrdering/evaluation/generator/options';
import type { SimulatorExpectedLine } from '@src/modules/aiOrdering/evaluation/simulator/types';

/** One thing the guest orders: a real line, or a sold-out one that never lands. */
export type QueueItem =
  | { type: 'line'; line: GeneratorLine }
  | { type: 'soldOut'; target: SoldOutTarget; line: GeneratorLine };

export type PlannedOp = {
  ruleId: string;
  op: GeneratorOp;
  /** The line `replaceItem` puts in. */
  replacement?: GeneratorLine;
  /** The only line the op may act on: the one ordered at `setQuantity.from`. */
  line?: GeneratorLine;
};

type EventBody =
  | { type: 'order'; line: GeneratorLine; quantity: number; soldOut: boolean }
  | { type: 'clear' }
  | { type: 'replace'; from: GeneratorLine; line: GeneratorLine }
  | { type: 'remove'; line: GeneratorLine }
  | { type: 'changeQuantity'; line: GeneratorLine; delta: number }
  | { type: 'setQuantity'; line: GeneratorLine; quantity: number }
  | {
      type: 'changeOption';
      line: GeneratorLine;
      choice: LineChoice;
      optionId: string;
    }
  | { type: 'question'; line: GeneratorLine };

export type PlanEvent = EventBody & { cart: SimulatorExpectedLine[] };

export type Plan = {
  events: PlanEvent[];
  cart: SimulatorExpectedLine[];
  /** Lines whose option was changed later, so it has to be said first. */
  saidUpFront: Map<GeneratorLine, Set<string>>;
  /** Ops that found no point in the order where they make sense. */
  skippedRuleIds: string[];
};

type CartLine = {
  line: GeneratorLine;
  quantity: number;
  options: Map<string, string[]>;
};

function cartLine(line: GeneratorLine): CartLine {
  return {
    line,
    quantity: line.quantity,
    options: new Map(
      line.choices.map((choice) => [choice.modifier.id, choice.optionIds]),
    ),
  };
}

function snapshot(cart: CartLine[]): SimulatorExpectedLine[] {
  return cart.map((entry) => {
    const optionIds = [...entry.options.values()].flat();

    return {
      productId: entry.line.product.id,
      quantity: entry.quantity,
      ...(optionIds.length ? { optionIds } : {}),
    };
  });
}

/** The cart lines an op could act on, honouring its target. */
function targets(
  { op, line }: PlannedOp,
  cart: CartLine[],
  remainingLines: number,
): CartLine[] {
  if (cart.length === 0) {
    return [];
  }

  if (op.op === 'clearAndRestart') {
    return remainingLines > 0 ? cart : [];
  }

  if (op.op === 'insertQuestion') {
    return cart;
  }

  const candidates = op.target === 'last' ? cart.slice(-1) : cart;

  return candidates.filter((entry) => {
    if (line && entry.line !== line) {
      return false;
    }

    if (op.op === 'removeItem') {
      return cart.length > 1 || remainingLines > 0;
    }

    if (op.op === 'changeQuantity') {
      const next = entry.quantity + op.value;

      return next >= 1 && next <= 99;
    }

    if (op.op === 'changeOption') {
      return entry.line.choices.some((c) => isChangeable(c.modifier));
    }

    return true;
  });
}

function attempt(
  random: Random,
  queue: QueueItem[],
  ops: PlannedOp[],
  usage: OptionUsage,
): Plan {
  const events: PlanEvent[] = [];
  const saidUpFront = new Map<GeneratorLine, Set<string>>();
  const skippedRuleIds: string[] = [];
  const optionUses: string[] = [];
  let cart: CartLine[] = [];
  let cursor = 0;

  const emit = (body: EventBody) =>
    events.push({ ...body, cart: snapshot(cart) });
  const consumeTo = (position: number) => {
    for (; cursor < position; cursor += 1) {
      const item = queue[cursor]!;

      if (item.type === 'line') {
        cart = [...cart, cartLine(item.line)];
      }

      emit({
        type: 'order',
        line: item.line,
        quantity: item.line.quantity,
        soldOut: item.type === 'soldOut',
      });
    }
  };

  for (const planned of ops) {
    const { op } = planned;
    const positions: number[] = [];

    for (let position = cursor; position <= queue.length; position += 1) {
      const ahead = queue
        .slice(cursor, position)
        .flatMap((item) => (item.type === 'line' ? [cartLine(item.line)] : []));
      const remaining = queue
        .slice(position)
        .filter((item) => item.type === 'line').length;

      if (targets(planned, [...cart, ...ahead], remaining).length) {
        positions.push(position);
      }
    }

    if (positions.length === 0) {
      skippedRuleIds.push(planned.ruleId);
      continue;
    }

    consumeTo(pickOne(random, positions));
    const remaining = queue
      .slice(cursor)
      .filter((item) => item.type === 'line').length;
    const candidates = targets(planned, cart, remaining);
    const entry = pickOne(random, candidates);

    switch (op.op) {
      case 'clearAndRestart':
        cart = [];
        emit({ type: 'clear' });
        break;
      case 'replaceItem': {
        const line = planned.replacement!;
        cart = cart.map((c) => (c === entry ? cartLine(line) : c));
        emit({ type: 'replace', from: entry.line, line });
        break;
      }
      case 'removeItem':
        cart = cart.filter((c) => c !== entry);
        emit({ type: 'remove', line: entry.line });
        break;
      case 'changeQuantity':
        entry.quantity += op.value;
        emit({ type: 'changeQuantity', line: entry.line, delta: op.value });
        break;
      case 'setQuantity': {
        // Setting the quantity a line already has would change nothing.
        const quantity =
          op.value === entry.quantity ? (op.value % 99) + 1 : op.value;
        entry.quantity = quantity;
        emit({ type: 'setQuantity', line: entry.line, quantity });
        break;
      }
      case 'changeOption': {
        const choice = pickOne(
          random,
          entry.line.choices.filter((c) => isChangeable(c.modifier)),
        );
        const current = entry.options.get(choice.modifier.id) ?? [];
        const option = leastUsed(
          random,
          availableOptions(choice.modifier).filter(
            (o) => !current.includes(o.id),
          ),
          (o) => usage.options.get(o.id) ?? 0,
        )[0]!;
        entry.options.set(choice.modifier.id, [option.id]);
        optionUses.push(option.id);
        saidUpFront.set(
          entry.line,
          new Set([...(saidUpFront.get(entry.line) ?? []), choice.modifier.id]),
        );
        emit({
          type: 'changeOption',
          line: entry.line,
          choice,
          optionId: option.id,
        });
        break;
      }
      case 'insertQuestion':
        emit({ type: 'question', line: entry.line });
        break;
    }
  }

  consumeTo(queue.length);

  for (const optionId of optionUses) {
    usage.options.set(optionId, (usage.options.get(optionId) ?? 0) + 1);
  }

  return { events, cart: snapshot(cart), saidUpFront, skippedRuleIds };
}

/**
 * Plays the queue with the ops placed at seeded points. An earlier op can leave
 * no room for a later one, so a few placements are tried.
 */
export function planGoal(
  random: Random,
  queue: QueueItem[],
  ops: PlannedOp[],
  usage: OptionUsage,
): Plan {
  let plan = attempt(random, queue, ops, usage);

  for (let retry = 0; retry < 20 && plan.skippedRuleIds.length; retry += 1) {
    plan = attempt(random, queue, ops, usage);
  }

  return plan;
}
