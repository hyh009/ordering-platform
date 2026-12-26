/**
 * Draws a batch of goals from a suite config and a menu. Pure: the same config,
 * seed and menu give the same batch, and no model is called.
 */

import {
  availableOptions,
  createCatalog,
  isChangeable,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import {
  generatorConfigSchema,
  hashGeneratorConfig,
} from '@src/modules/aiOrdering/evaluation/generator/config';
import {
  drawTowardMiddle,
  leastUsed,
  randomInt,
  shuffle,
} from '@src/modules/aiOrdering/evaluation/generator/draw';
import {
  OPTION_CHOICES,
  QUANTITIES,
  drawChoices,
  drawQuantity,
  pairKey,
  reachableChoices,
} from '@src/modules/aiOrdering/evaluation/generator/options';
import { checkPinned } from '@src/modules/aiOrdering/evaluation/generator/pinned';
import {
  createRuleDealer,
  createSizeDrawer,
  createStyleDrawer,
  DEFAULT_KNOBS,
  STYLES,
} from '@src/modules/aiOrdering/evaluation/generator/rules';
import { STEP_TEMPLATES } from '@src/modules/aiOrdering/evaluation/generator/text';
import { createSeededRandom } from '@src/modules/aiOrdering/evaluation/simulator/brief';

import type {
  AiOrderingEvalGoalCoverageDto,
  AiOrderingEvalStyle,
  AiOrderingEvalUncoveredReason,
  PublicMenuDto,
} from '@repo/shared';
import type {
  Catalog,
  CatalogProduct,
  SoldOutTarget,
} from '@src/modules/aiOrdering/evaluation/generator/catalog';
import type {
  GeneratorConfig,
  GeneratorConfigInput,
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
  SizeRule,
  TestedRule,
} from '@src/modules/aiOrdering/evaluation/generator/rules';
import type { ItemText } from '@src/modules/aiOrdering/evaluation/generator/text';
import type {
  SimulatorExpectedLine,
  SimulatorGoal,
  SimulatorGoalAnswer,
  SimulatorGoalStep,
} from '@src/modules/aiOrdering/evaluation/simulator/types';

/** Products per order when no size rule is selected. */
const DEFAULT_ORDER_SIZE = { min: 1, max: 2 };
const MIN_TURNS = 30;
const MAX_TURNS = 100;
/** The contract's caps on a goal's answers and a step's text. */
const MAX_ANSWERS = 50;
const MAX_STEP_TEXT = 2000;
/** The menu names an instruction comes with: other products, listed options. */
const MAX_OTHER_NAMES = 5;
const MAX_OPTION_PRODUCTS = 3;

export type GeneratorCoverage = AiOrderingEvalGoalCoverageDto;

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

/** Grows with the order and its instruction, within 30 and the contract's 100. */
function turnLimit(
  config: GeneratorConfig,
  lines: number,
  oneByOne: boolean,
  instructed: boolean,
): number {
  return (
    config.maxTurns ??
    Math.min(
      MAX_TURNS,
      Math.max(
        MIN_TURNS,
        10 + lines * (oneByOne ? 5 : 3) + (instructed ? 5 : 0),
      ),
    )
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

/**
 * The list the guest ends up with, as one step, split only if it is too long.
 * Every step expects the whole list, and what is held back becomes answers.
 */
function renderList(
  config: GeneratorConfig,
  catalog: Catalog,
  lines: GeneratorLine[],
  knobs: SimulatorGoal['knobs'],
): {
  steps: SimulatorGoalStep[];
  answers: SimulatorGoalAnswer[];
  cart: SimulatorExpectedLine[];
} {
  const templates = STEP_TEMPLATES[config.locale];
  const answers: SimulatorGoalAnswer[] = [];
  const cart = lines.map((line) => {
    const optionIds = line.choices.flatMap((choice) => choice.optionIds);

    return {
      productId: line.product.id,
      quantity: line.quantity,
      ...(optionIds.length ? { optionIds } : {}),
    };
  });

  const item = (line: GeneratorLine): ItemText => {
    const options: string[] = [];

    for (const { modifier, optionIds } of line.choices) {
      if (optionIds.length === 0) {
        continue;
      }

      if (
        knobs.options === 'wait_to_be_asked' &&
        answers.length < MAX_ANSWERS
      ) {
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

    return { name: line.product.name, quantity: line.quantity, options };
  };

  const steps: SimulatorGoalStep[] = [];
  let batch: ItemText[] = [];
  const flush = () => {
    if (batch.length) {
      steps.push({
        text: templates.list(batch, steps.length > 0),
        kind: 'order',
        expectedCart: cart,
      });
      batch = [];
    }
  };

  for (const line of lines) {
    const next = item(line);

    if (
      templates.list([...batch, next], steps.length > 0).length > MAX_STEP_TEXT
    ) {
      flush();
    }

    batch.push(next);
  }

  flush();

  return { steps, answers, cart };
}

/**
 * The instruction with a few menu names to act on it with, so that the guest
 * does not invent items. Only what can be ordered today is named.
 */
function instructionText(
  random: Random,
  config: GeneratorConfig,
  catalog: Catalog,
  instruction: string,
  listed: CatalogProduct[],
): string {
  const templates = STEP_TEMPLATES[config.locale];
  const others = shuffle(
    random,
    catalog.orderable.filter((product) => !listed.includes(product)),
  )
    .slice(0, MAX_OTHER_NAMES)
    .map((product) => product.name);
  // Those with an option to change first: a rule may need one.
  const choices = [...listed]
    .sort(
      (a, b) =>
        Number(b.modifiers.some(isChangeable)) -
        Number(a.modifiers.some(isChangeable)),
    )
    .map((product) => ({
      name: product.name,
      modifiers: product.modifiers.flatMap((modifier) => {
        const options = availableOptions(modifier).map((option) =>
          catalog.optionName(modifier, option.id),
        );

        return options.length
          ? [{ name: catalog.modifierName(modifier), options }]
          : [];
      }),
    }))
    .filter((product) => product.modifiers.length)
    .slice(0, MAX_OPTION_PRODUCTS);
  const render = () => templates.instruction(instruction, others, choices);

  while (
    render().length > MAX_STEP_TEXT &&
    (choices.length > 1 || others.length)
  ) {
    (choices.length > 1 ? choices : others).pop();
  }

  return render().slice(0, MAX_STEP_TEXT);
}

/** The item a sold-out goal wants on top of its list, and cannot have. */
function soldOutStep(
  config: GeneratorConfig,
  catalog: Catalog,
  target: SoldOutTarget,
  cart: SimulatorExpectedLine[],
): SimulatorGoalStep {
  // With a sold-out option the product can be ordered, so the assistant may ask
  // for its other required choices: they are said too, defaults first.
  const options =
    target.kind === 'option'
      ? target.product.modifiers.flatMap((modifier) =>
          (modifier === target.modifier
            ? [target.option]
            : availableOptions(modifier)
                .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
                .slice(0, modifier.minSelect)
          ).map((option) => catalog.optionName(modifier, option.id)),
        )
      : [];

  return {
    text: STEP_TEMPLATES[config.locale].soldOut({
      name: target.product.name,
      quantity: 1,
      options,
    }),
    kind: 'order',
    expectedCart: cart,
  };
}

/**
 * A goal and what it really carries: the tested rule, the size rule and the
 * styles it uses.
 */
type SampledGoal = {
  goal: Omit<SimulatorGoal, 'rules'>;
  tested: TestedRule | undefined;
  size: SizeRule | undefined;
  styles: AiOrderingEvalStyle[];
};

function createSampler(
  random: Random,
  config: GeneratorConfig,
  catalog: Catalog,
  usage: Usage,
  coverage: GeneratorCoverage,
  dealer: ReturnType<typeof createRuleDealer>,
  styleDrawer: ReturnType<typeof createStyleDrawer>,
  sizeDrawer: ReturnType<typeof createSizeDrawer>,
) {
  return (id: string): SampledGoal | undefined => {
    const goalSeed = randomInt(random, 0, 2 ** 31 - 1);
    // Without a rule to test, the goal is a plain order.
    const tested = dealer.deal(random);
    const action = tested?.action;
    const instruction = action?.kind === 'instruction' ? action : undefined;
    const soldOut =
      action?.kind === 'sold_out'
        ? leastUsed(
            random,
            catalog.soldOutTargets,
            (t) => usage.soldOut.get(t.key) ?? 0,
          )[0]!
        : undefined;

    if (!soldOut && catalog.orderable.length === 0) {
      return undefined;
    }

    const knobs = styleDrawer.draw(random, tested);
    const size = sizeDrawer.draw(random, tested);
    const { min, max } = size?.action ?? DEFAULT_ORDER_SIZE;
    const wanted = drawTowardMiddle(random, min, max);
    const available = catalog.orderable.filter(
      (p) => p.id !== soldOut?.product.id,
    );
    // An instruction may need a product the list does not hold.
    const room = instruction
      ? Math.max(1, available.length - 1)
      : available.length;
    const count = Math.min(wanted, room);

    if (count < wanted) {
      coverage.cappedByMenu += 1;
    }

    const forced = instruction?.needsOptions
      ? takeProducts(
          random,
          available.filter((p) => p.modifiers.some(isChangeable)),
          1,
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
    const lines: GeneratorLine[] = products.map((product) => ({
      product,
      quantity: drawQuantity(random),
      choices: drawChoices(random, product, knobs.options, usage),
    }));
    const { steps, answers, cart } = renderList(config, catalog, lines, knobs);

    if (instruction) {
      steps.push({
        text: instructionText(
          random,
          config,
          catalog,
          instruction.text,
          products,
        ),
        kind: 'landmine',
        expectedCart: cart,
      });
    }

    if (soldOut) {
      usage.soldOut.set(soldOut.key, (usage.soldOut.get(soldOut.key) ?? 0) + 1);
      steps.push(soldOutStep(config, catalog, soldOut, cart));
    }

    let saysOptions = false;

    // Count the quantities and ways of choosing that the goal really carries.
    for (const { quantity, choices } of lines) {
      coverage.quantities[quantity] = (coverage.quantities[quantity] ?? 0) + 1;

      saysOptions ||= choices.some((choice) => choice.optionIds.length > 0);
    }

    coverage.sizes[lines.length] = (coverage.sizes[lines.length] ?? 0) + 1;

    // The options style shows only where there is an option to say or hold back.
    const usesOptions =
      knobs.options === 'say_all' ? saysOptions : answers.length > 0;

    return {
      tested,
      size,
      styles: [
        'delivery',
        'naming',
        'tone',
        ...(usesOptions ? (['options'] as const) : []),
      ],
      goal: {
        id,
        source: 'sampled',
        seed: goalSeed,
        locale: config.locale,
        knobs,
        endType: soldOut ? 'sold_out' : 'complete',
        steps,
        ...(answers.length ? { answers } : {}),
        maxTurns: turnLimit(
          config,
          lines.length + (soldOut ? 1 : 0),
          knobs.delivery === 'one_by_one',
          instruction !== undefined,
        ),
      },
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
      ...DEFAULT_KNOBS,
      ...(pinned.answers?.length ? { options: 'wait_to_be_asked' } : {}),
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
    maxTurns: turnLimit(config, expectedCart?.length ?? 0, false, false),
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
  { includeSoldOut = true }: { includeSoldOut?: boolean } = {},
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
    rules: [],
    stylePairs: [],
    defaultStyles: [],
    sizes: {},
    cappedByMenu: 0,
    quantities: Object.fromEntries(QUANTITIES.map((q) => [q.value, 0])),
    optionPairs: [],
    neverPicked: [],
    unorderable: [],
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

  const dealer = createRuleDealer(config.rules, catalog, includeSoldOut);
  const styleDrawer = createStyleDrawer(config.rules);
  const sample = createSampler(
    random,
    config,
    catalog,
    usage,
    coverage,
    dealer,
    styleDrawer,
    createSizeDrawer(config.rules),
  );
  const counts = new Map<string, number>();
  const stylePairs = new Map<string, GeneratorCoverage['stylePairs'][number]>();
  const defaulted = new Set<AiOrderingEvalStyle>();

  for (let index = 0; index < config.cases.sampled; index += 1) {
    const sampled = sample(
      `${config.id}-${String(index + 1).padStart(3, '0')}`,
    );

    if (!sampled) {
      coverage.skipped += 1;
      continue;
    }

    coverage.sampled += 1;

    const { goal, tested, size, styles } = sampled;
    const used = styleDrawer.selected.filter((style) => styles.includes(style));
    const carried = config.rules.filter(
      ({ id, action }) =>
        id === tested?.id ||
        id === size?.id ||
        (action.kind === 'style' &&
          used.includes(action.style) &&
          goal.knobs[action.style] === action.value),
    );
    // The tested rule first.
    carried.sort(
      (a, b) => Number(b.id === tested?.id) - Number(a.id === tested?.id),
    );

    for (const { id } of carried) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }

    for (const style of styles) {
      if (styleDrawer.unselected.includes(style)) {
        defaulted.add(style);
      }
    }

    for (const style of used) {
      const value = goal.knobs[style];
      styleDrawer.commit(tested, style, value);

      if (tested) {
        const key = `${tested.id}|${style}|${value}`;
        const pair = stylePairs.get(key) ?? {
          ruleId: tested.id,
          style,
          value,
          count: 0,
        };
        stylePairs.set(key, { ...pair, count: pair.count + 1 });
      }
    }

    goals.push(
      ...repeated(
        { ...goal, rules: carried.map((rule) => rule.name) },
        config.cases.repeats,
      ),
    );
  }

  coverage.rules = config.rules.map(({ id, name, action }) => {
    const count = counts.get(id) ?? 0;

    if (count) {
      return { id, name, count };
    }

    let reason: AiOrderingEvalUncoveredReason;

    if (action.kind !== 'style' && action.kind !== 'order_size') {
      reason = dealer.uncovered(id);
    } else if (coverage.skipped && !coverage.sampled) {
      // The menu can make no goal for any style or size to show in.
      reason = 'menu_too_small';
    } else if (action.kind === 'style') {
      reason = styleDrawer.uncovered(action.style, action.value);
    } else {
      reason = 'not_enough_goals';
    }

    return { id, name, count, reason };
  });
  coverage.stylePairs = [...stylePairs.values()];
  coverage.defaultStyles = STYLES.filter((style) => defaulted.has(style));

  const onMenu = new Set(
    catalog.orderable.flatMap((product) =>
      product.modifiers.flatMap(reachableChoices),
    ),
  );
  coverage.optionPairs = OPTION_CHOICES.flatMap((choice) =>
    (['say_all', 'wait_to_be_asked'] as const).map((said: SaidMode) => ({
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
