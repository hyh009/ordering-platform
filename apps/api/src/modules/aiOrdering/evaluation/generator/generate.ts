/**
 * Draws a batch of goals from a suite config and a menu. Pure: the same config,
 * seed and menu give the same batch, and no model is called.
 */

import {
  createCatalog,
  isChangeable,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import {
  AI_ORDERING_EVAL_FEATURES,
  generatorConfigSchema,
  hashGeneratorConfig,
} from '@src/modules/aiOrdering/evaluation/generator/config';
import {
  createBalancer,
  leastUsed,
  pickOne,
  randomInt,
  shuffle,
} from '@src/modules/aiOrdering/evaluation/generator/draw';
import {
  OPTION_CHOICES,
  drawChoices,
  drawQuantity,
  pairKey,
  reachableChoices,
} from '@src/modules/aiOrdering/evaluation/generator/options';
import { checkPinned } from '@src/modules/aiOrdering/evaluation/generator/pinned';
import { planGoal } from '@src/modules/aiOrdering/evaluation/generator/plan';
import {
  createGroupPicker,
  draftOps,
  groupOrder,
  productPool,
} from '@src/modules/aiOrdering/evaluation/generator/rules';
import { STEP_TEMPLATES } from '@src/modules/aiOrdering/evaluation/generator/text';
import { createSeededRandom } from '@src/modules/aiOrdering/evaluation/simulator/brief';

import type { PublicMenuDto } from '@repo/shared';
import type {
  Catalog,
  CatalogProduct,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type {
  GeneratorConfig,
  GeneratorConfigInput,
  GeneratorFeature,
  GeneratorPinned,
} from '@src/modules/aiOrdering/evaluation/generator/config';
import type { Random } from '@src/modules/aiOrdering/evaluation/generator/draw';
import type {
  GeneratorLine,
  OptionUsage,
  SaidMode,
} from '@src/modules/aiOrdering/evaluation/generator/options';
import type { PinnedCheck } from '@src/modules/aiOrdering/evaluation/generator/pinned';
import type {
  Plan,
  PlanEvent,
  PlannedOp,
  QueueItem,
} from '@src/modules/aiOrdering/evaluation/generator/plan';
import type { GoalDraft } from '@src/modules/aiOrdering/evaluation/generator/rules';
import type { ItemText } from '@src/modules/aiOrdering/evaluation/generator/text';
import type {
  SimulatorGoal,
  SimulatorGoalAnswer,
  SimulatorGoalStep,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

const MIN_TURNS = 30;
const MAX_TURNS = 100;
/** The contract's caps on a goal's answers and a step's text. */
const MAX_ANSWERS = 50;
const MAX_STEP_TEXT = 2000;

export type GeneratorCoverage = {
  /** Sampled goals drawn, repeats not counted. */
  sampled: number;
  /** Sampled goals the menu could not fill. */
  skipped: number;
  rules: Record<string, number>;
  sizes: Record<string, number>;
  /** Goals whose size bucket asked for more products than the menu offers. */
  cappedByMenu: number;
  /** Lines by the quantity they were first ordered at. */
  quantities: Record<string, number>;
  optionPairs: {
    choice: string;
    said: SaidMode;
    count: number;
    /** Whether any orderable product can be chosen this way. */
    onMenu: boolean;
  }[];
  neverPicked: { id: string; name: string }[];
  unorderable: { id: string; name: string }[];
  missingFeatures: GeneratorFeature[];
};

export type GeneratedBatch = {
  goals: SimulatorGoal[];
  config: GeneratorConfig;
  configHash: string;
  menu: PublicMenuDto;
  coverage: GeneratorCoverage;
  pinned: PinnedCheck[];
};

type Usage = OptionUsage & {
  products: Map<string, number>;
  soldOut: Map<string, number>;
};

/** Grows with the order and its disruptions, within 30 and the contract's 100. */
function turnLimit(
  config: GeneratorConfig,
  lines: number,
  oneByOne: boolean,
  disruptions: number,
): number {
  return (
    config.maxTurns ??
    Math.min(
      MAX_TURNS,
      Math.max(MIN_TURNS, 10 + lines * (oneByOne ? 5 : 3) + disruptions * 5),
    )
  );
}

function measureFor(config: GeneratorConfig, product: CatalogProduct): string {
  const { rules } = config.measureWords;

  return (
    rules.find(
      (rule) =>
        product.name.includes(rule.match) ||
        product.categoryName.includes(rule.match),
    )?.word ?? config.measureWords.default
  );
}

/** Takes the least-used products, and counts them as used. */
function takeProducts(
  random: Random,
  pool: CatalogProduct[],
  count: number,
  usage: Usage,
): CatalogProduct[] {
  const uses = (p: CatalogProduct) => usage.products.get(p.id) ?? 0;
  const taken = leastUsed(random, pool, uses).slice(0, count);

  for (const product of taken) {
    usage.products.set(product.id, uses(product) + 1);
  }

  return taken;
}

/** The plan's events as steps, with what is held back collected as answers. */
function renderSteps(
  random: Random,
  config: GeneratorConfig,
  catalog: Catalog,
  plan: Plan,
  knobs: SimulatorGoal['knobs'],
): { steps: SimulatorGoalStep[]; answers: SimulatorGoalAnswer[] } {
  const templates = STEP_TEMPLATES[config.locale];
  const answers: SimulatorGoalAnswer[] = [];

  const item = (line: GeneratorLine, soldOut = false): ItemText => {
    const options: string[] = [];

    for (const choice of line.choices) {
      const { modifier, optionIds } = choice;

      if (optionIds.length === 0) {
        continue;
      }

      const holdBack =
        !soldOut &&
        knobs.options === 'wait_to_be_asked' &&
        !plan.saidUpFront.get(line)?.has(modifier.id) &&
        answers.length < MAX_ANSWERS;

      if (holdBack) {
        answers.push({
          productId: line.product.id,
          modifierId: modifier.id,
          optionIds,
        });
      } else {
        options.push(
          ...optionIds.map((id) => catalog.optionName(modifier, id)),
        );
      }
    }

    return {
      name: line.product.name,
      quantity: line.quantity,
      measure: measureFor(config, line.product),
      options,
    };
  };

  const stepOf = (event: PlanEvent): SimulatorGoalStep => {
    const expectedCart = event.cart;

    if (event.type === 'clear') {
      return { text: templates.clear, kind: 'landmine', expectedCart };
    }

    const { name } = event.line.product;
    const measure = measureFor(config, event.line.product);

    switch (event.type) {
      case 'order':
        return {
          text: templates.order([item(event.line, event.soldOut)]),
          kind: 'order',
          expectedCart,
        };
      case 'question':
        return {
          text: pickOne(random, templates.questions)(name),
          kind: 'question',
          expectedCart,
        };
      case 'replace':
        return {
          text: templates.replace(event.from.product.name, item(event.line)),
          kind: 'landmine',
          expectedCart,
        };
      case 'remove':
        return { text: templates.remove(name), kind: 'landmine', expectedCart };
      case 'changeQuantity':
        return {
          text: templates.changeQuantity(name, event.delta, measure),
          kind: 'landmine',
          expectedCart,
        };
      case 'setQuantity':
        return {
          text: templates.setQuantity(name, event.quantity, measure),
          kind: 'landmine',
          expectedCart,
        };
      case 'changeOption':
        return {
          text: templates.changeOption(
            name,
            catalog.modifierName(event.choice.modifier),
            catalog.optionName(event.choice.modifier, event.optionId),
          ),
          kind: 'landmine',
          expectedCart,
        };
    }
  };

  if (knobs.delivery === 'one_by_one') {
    return { steps: plan.events.map(stepOf), answers };
  }

  // All at once: one message holding every item, split only if it is too long.
  const steps: SimulatorGoalStep[] = [];
  let batch: ItemText[] = [];
  let cart = plan.cart;
  const flush = () => {
    if (batch.length) {
      steps.push({
        text: templates.order(batch),
        kind: 'order',
        expectedCart: cart,
      });
      batch = [];
    }
  };

  for (const event of plan.events) {
    if (event.type !== 'order') {
      continue;
    }

    const next = item(event.line, event.soldOut);

    if (templates.order([...batch, next]).length > MAX_STEP_TEXT) {
      flush();
    }

    batch.push(next);
    cart = event.cart;
  }

  flush();

  return { steps, answers };
}

function createSampler(
  random: Random,
  config: GeneratorConfig,
  catalog: Catalog,
  usage: Usage,
  coverage: GeneratorCoverage,
) {
  const pickGroup = createGroupPicker(config, catalog);
  const pickSize = createBalancer();
  const { endGroups, otherGroups } = groupOrder(config.groups);

  return (id: string): SimulatorGoal | undefined => {
    const goalSeed = randomInt(random, 0, 2 ** 31 - 1);
    const draft: GoalDraft = { picked: [], settings: {} };

    for (const group of endGroups) {
      pickGroup(random, group, draft);
    }

    const endType = draft.settings.endType ?? 'complete';
    const hasLines = endType !== 'question';

    if (
      (endType === 'sold_out' && catalog.soldOutTargets.length === 0) ||
      (endType !== 'sold_out' && catalog.orderable.length === 0)
    ) {
      return undefined;
    }

    let sizeId: string | undefined;
    let wanted = 0;

    if (hasLines) {
      const size = pickSize(random, config.items.sizes, 1)[0]!;
      sizeId = size.id;
      wanted = randomInt(random, ...size.lines);
      // The sold-out try is one of the order's items.
      draft.lines = endType === 'sold_out' ? wanted - 1 : wanted;
    }

    for (const group of otherGroups) {
      pickGroup(random, group, draft);
    }

    const ops = draftOps(draft.picked);
    const knobs: SimulatorGoal['knobs'] = {
      delivery: ops.length
        ? 'one_by_one'
        : (draft.settings.delivery ?? 'all_at_once'),
      naming: draft.settings.naming ?? 'exact',
      tone: draft.settings.tone ?? 'polite',
      options: draft.settings.options ?? 'say_all',
    };
    const pool = productPool(config, catalog, draft.picked);
    const rules = draft.picked.map((p) => p.rule.id);
    const base = {
      id,
      source: 'sampled' as const,
      seed: goalSeed,
      locale: config.locale,
      knobs,
      endType,
    };

    if (!hasLines) {
      // Asking about a product orders nothing, so it does not use it up.
      const product = pickOne(random, pool.length ? pool : catalog.orderable);

      return {
        ...base,
        rules,
        steps: [
          {
            text: pickOne(
              random,
              STEP_TEMPLATES[config.locale].questions,
            )(product.name),
            kind: 'question',
            expectedCart: [],
          },
        ],
        maxTurns: turnLimit(config, 0, false, 0),
      };
    }

    const soldOut =
      endType === 'sold_out'
        ? leastUsed(
            random,
            catalog.soldOutTargets,
            (t) => usage.soldOut.get(t.key) ?? 0,
          )[0]!
        : undefined;
    const available = pool.filter((p) => p.id !== soldOut?.product.id);
    const count = Math.min(draft.lines!, available.length);
    const pending = new Map<string, number>();

    if (count < draft.lines!) {
      coverage.cappedByMenu += 1;
    }

    const toLine = (product: CatalogProduct): GeneratorLine => ({
      product,
      quantity: drawQuantity(random, config.items.qty),
      choices: drawChoices(random, product, knobs.options, usage, pending),
    });

    // An option change needs at least one line that has something to change.
    const forced = ops.some((op) => op.op === 'changeOption')
      ? takeProducts(
          random,
          available.filter((p) => p.modifiers.some(isChangeable)),
          Math.min(1, count),
          usage,
        )
      : [];
    const products = shuffle(random, [
      ...forced,
      ...takeProducts(
        random,
        available.filter((p) => !forced.includes(p)),
        count - forced.length,
        usage,
      ),
    ]);
    const lines = products.map(toLine);

    // Taking some off needs a line that has more than that.
    for (const op of ops) {
      if (op.op === 'changeQuantity' && op.value < 0 && lines.length) {
        const last = lines[lines.length - 1]!;
        last.quantity = Math.max(last.quantity, 1 - op.value);
      }
    }

    const plannedOps: PlannedOp[] = [];
    const inGoal = [...products];
    const unclaimed = [...lines];

    for (const { rule } of draft.picked) {
      for (const op of rule.ops ?? []) {
        if (op.op === 'setQuantity' && op.from && unclaimed.length) {
          const line = pickOne(random, unclaimed);
          unclaimed.splice(unclaimed.indexOf(line), 1);
          line.quantity = op.from;
          plannedOps.push({ ruleId: rule.id, op, line });
          continue;
        }

        if (op.op !== 'replaceItem') {
          plannedOps.push({ ruleId: rule.id, op });
          continue;
        }

        const [product] = takeProducts(
          random,
          available.filter((p) => !inGoal.includes(p)),
          1,
          usage,
        );

        if (product) {
          inGoal.push(product);
          plannedOps.push({
            ruleId: rule.id,
            op,
            replacement: toLine(product),
          });
        }
      }
    }

    const queue: QueueItem[] = lines.map((line) => ({ type: 'line', line }));

    if (soldOut) {
      usage.soldOut.set(soldOut.key, (usage.soldOut.get(soldOut.key) ?? 0) + 1);
      // Its options are all said: the sold-out one is the point of the step.
      const choices = drawChoices(
        random,
        soldOut.product,
        knobs.options,
        usage,
        new Map(),
      ).filter((choice) => choice.modifier.minSelect > 0);

      if (soldOut.kind === 'option') {
        const rest = choices.filter((c) => c.modifier !== soldOut.modifier);
        choices.splice(0, choices.length, ...rest, {
          modifier: soldOut.modifier,
          kind: 'optional_one',
          optionIds: [soldOut.option.id],
        });
      }

      queue.splice(randomInt(random, 0, queue.length), 0, {
        type: 'soldOut',
        target: soldOut,
        line: {
          product: soldOut.product,
          quantity: drawQuantity(random, config.items.qty),
          choices: soldOut.kind === 'product' ? [] : choices,
        },
      });
    }

    const plan = planGoal(random, queue, plannedOps, usage);
    const { steps, answers } = renderSteps(
      random,
      config,
      catalog,
      plan,
      knobs,
    );

    if (endType === 'abandon') {
      steps.push({
        text: STEP_TEMPLATES[config.locale].abandon,
        kind: 'end',
        expectedCart: [],
      });
    }

    // Count the quantities and ways of choosing that the goal really carries.
    for (const event of plan.events) {
      if (
        event.type !== 'replace' &&
        (event.type !== 'order' || event.soldOut)
      ) {
        continue;
      }

      const { quantity } = event.line;
      coverage.quantities[quantity] = (coverage.quantities[quantity] ?? 0) + 1;

      for (const choice of event.line.choices) {
        const said = plan.saidUpFront.get(event.line)?.has(choice.modifier.id)
          ? 'say_all'
          : knobs.options;
        const key = pairKey(choice.kind, said);
        usage.pairs.set(key, (usage.pairs.get(key) ?? 0) + 1);
      }
    }

    coverage.sizes[sizeId!] = (coverage.sizes[sizeId!] ?? 0) + 1;

    return {
      ...base,
      rules: rules.filter((rule) => !plan.skippedRuleIds.includes(rule)),
      steps,
      ...(answers.length ? { answers } : {}),
      maxTurns: turnLimit(
        config,
        queue.length,
        knobs.delivery === 'one_by_one',
        plannedOps.length,
      ),
    };
  };
}

function pinnedGoal(
  config: GeneratorConfig,
  pinned: GeneratorPinned,
  seed: number,
): SimulatorGoal {
  const expectedCart =
    pinned.end === 'abandon' || pinned.end === 'question'
      ? []
      : pinned.expectedCart?.map((line) => ({
          productId: line.productId,
          quantity: line.qty,
          ...(line.optionIds.length ? { optionIds: line.optionIds } : {}),
        }));

  return {
    id: `${config.id}-pin-${pinned.id}`,
    source: 'pinned',
    seed,
    locale: config.locale,
    rules: [],
    knobs: {
      delivery: 'all_at_once',
      naming: 'exact',
      tone: 'polite',
      options: pinned.answers?.length ? 'wait_to_be_asked' : 'say_all',
    },
    endType: pinned.end,
    steps: [
      {
        text: pinned.script,
        kind: pinned.end === 'question' ? 'question' : 'order',
        ...(expectedCart ? { expectedCart } : {}),
      },
    ],
    ...(pinned.answers?.length ? { answers: pinned.answers } : {}),
    maxTurns: turnLimit(config, expectedCart?.length ?? 0, false, 0),
  };
}

/** Repeats are the same goal run again, told apart by id only. */
function repeated(goal: SimulatorGoal, repeats: number): SimulatorGoal[] {
  return Array.from({ length: repeats }, (_, index) =>
    index === 0 ? goal : { ...goal, id: `${goal.id}-r${index + 1}` },
  );
}

export function generateGoals(
  input: GeneratorConfigInput,
  menu: PublicMenuDto,
): GeneratedBatch {
  const config = generatorConfigSchema.parse(input);
  const catalog = createCatalog(menu, config.locale);
  const random = createSeededRandom(config.seed);
  const usage: Usage = {
    products: new Map(),
    options: new Map(),
    pairs: new Map(),
    soldOut: new Map(),
  };
  const coverage: GeneratorCoverage = {
    sampled: 0,
    skipped: 0,
    rules: Object.fromEntries(
      config.groups.flatMap((group) => group.rules.map((r) => [r.id, 0])),
    ),
    sizes: Object.fromEntries(config.items.sizes.map((s) => [s.id, 0])),
    cappedByMenu: 0,
    quantities: Object.fromEntries(config.items.qty.map((q) => [q.value, 0])),
    optionPairs: [],
    neverPicked: [],
    unorderable: [],
    missingFeatures: AI_ORDERING_EVAL_FEATURES.filter(
      (feature) => !catalog.features.has(feature),
    ),
  };
  const goals: SimulatorGoal[] = [];
  const pinned: PinnedCheck[] = [];

  for (const pinnedCase of config.pinned) {
    const check = checkPinned(catalog, pinnedCase);
    // Drawn either way, so a stale case does not reshuffle the sampled ones.
    const seed = randomInt(random, 0, 2 ** 31 - 1);
    pinned.push(check);

    if (check.status === 'ok') {
      goals.push(
        ...repeated(
          pinnedGoal(config, pinnedCase, seed),
          pinnedCase.repeats ?? config.cases.repeats,
        ),
      );
    }
  }

  const sample = createSampler(random, config, catalog, usage, coverage);

  for (let index = 0; index < config.cases.sampled; index += 1) {
    const goal = sample(`${config.id}-${String(index + 1).padStart(3, '0')}`);

    if (!goal) {
      coverage.skipped += 1;
      continue;
    }

    coverage.sampled += 1;

    for (const rule of goal.rules) {
      coverage.rules[rule] = (coverage.rules[rule] ?? 0) + 1;
    }

    goals.push(...repeated(goal, config.cases.repeats));
  }

  const onMenu = new Set(
    catalog.orderable.flatMap((product) =>
      product.modifiers.flatMap(reachableChoices),
    ),
  );
  coverage.optionPairs = OPTION_CHOICES.flatMap((choice) =>
    (['say_all', 'wait_to_be_asked'] as const).map((said) => ({
      choice,
      said,
      count: usage.pairs.get(pairKey(choice, said)) ?? 0,
      onMenu: onMenu.has(choice),
    })),
  );
  const named = ({ id, name }: CatalogProduct) => ({ id, name });
  coverage.neverPicked = catalog.orderable
    .filter((product) => !usage.products.has(product.id))
    .map(named);
  coverage.unorderable = catalog.products
    .filter((product) => !product.orderable)
    .map(named);

  return {
    goals,
    config,
    configHash: hashGeneratorConfig(config),
    menu,
    coverage,
    pinned,
  };
}
