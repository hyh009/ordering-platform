import 'dotenv/config';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { connectMongo } from '@src/config/db';
import { env } from '@src/config/env';
import { resolveAiOrderingRuntime } from '@src/modules/aiOrdering';
import {
  AI_ORDERING_MENU_FIXTURE,
  AI_ORDERING_MODIFIER_FIXTURE,
  AI_ORDERING_PRODUCT_FIXTURE,
  AI_ORDERING_STORE_FIXTURE,
} from '@src/modules/aiOrdering/evaluation/fixture';
import { runSimulatedConversation } from '@src/modules/aiOrdering/evaluation/simulator';
import { resolveAiOrderingProvider } from '@src/modules/aiOrdering/runtime/providers';
import { aiOrderingEvalService } from '@src/services/aiOrderingEval.service';
import mongoose from 'mongoose';

import type { SimulatorGoal } from '@src/modules/aiOrdering/evaluation/simulator';
import type { AiOrderingEvalStoreSnapshot } from '@src/services/aiOrderingEval.service';

/**
 * Runs simulated guests against the real ordering assistant and writes one
 * JSON record per conversation.
 *
 *   pnpm --filter api simulate -- --goals src/modules/aiOrdering/evaluation/simulator/goals/fixtureMenu.json
 *   pnpm --filter api simulate -- --goals my-goals.json --store <storeId> --out ./sim-out
 *
 * The menu is the frozen fixture unless `--store` names a real store, which is
 * read once for the whole batch. Nothing is written to the database or to a
 * real cart: the conversation, the cart and the paused runs live in memory.
 *
 * The assistant uses the configured `AI_ORDERING_*` route. The guest uses
 * `AI_ORDERING_SIM_PROVIDER` / `AI_ORDERING_SIM_MODEL` when set, else the same
 * route, always at temperature 0.
 *
 * Each record carries a `trace` with every prompt and tool call: debugging
 * material, not for merchants.
 */

type Args = {
  goals?: string;
  storeId?: string;
  out?: string;
  turns?: number;
  /** Only the goals whose id contains this. */
  match?: string;
};

function parseArgs(argv: string[]): Args {
  const args: Args = {};

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];

    if (value === undefined) {
      continue;
    }

    if (flag === '--goals') {
      args.goals = value;
    } else if (flag === '--store') {
      args.storeId = value;
    } else if (flag === '--out') {
      args.out = value;
    } else if (flag === '--turns') {
      args.turns = Number.parseInt(value, 10);
    } else if (flag === '--match') {
      args.match = value;
    } else {
      continue;
    }

    index += 1;
  }

  return args;
}

function readGoals(file: string): SimulatorGoal[] {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const goals = Array.isArray(parsed) ? parsed : [parsed];

  for (const goal of goals) {
    const candidate = goal as Partial<SimulatorGoal> | null;

    if (
      typeof candidate?.id !== 'string' ||
      !Array.isArray(candidate.steps) ||
      typeof candidate.locale !== 'string'
    ) {
      throw new Error(
        `${file}: every goal needs an id, a locale and its steps.`,
      );
    }
  }

  return goals as SimulatorGoal[];
}

function createSimulatorModel() {
  // The guest's own route is optional and read here only, so it is not part
  // of the validated server env; the assistant's route is.
  const providerId =
    process.env.AI_ORDERING_SIM_PROVIDER || env.AI_ORDERING_PROVIDER;
  const modelName = process.env.AI_ORDERING_SIM_MODEL || env.AI_ORDERING_MODEL;
  const provider = resolveAiOrderingProvider(providerId);
  const connection = provider?.adapter.readConnection(env);

  if (!provider || !connection || !modelName) {
    return null;
  }

  return {
    name: `${provider.id}/${modelName}`,
    model: provider.adapter.createTextModel({
      ...connection,
      model: modelName,
      temperature: 0,
    }),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (!args.goals) {
    console.error('--goals <file.json> is required.');
    process.exitCode = 1;
    return;
  }

  const goals = readGoals(args.goals).filter(
    (goal) => args.match === undefined || goal.id.includes(args.match),
  );
  const runtime = resolveAiOrderingRuntime();
  const simulator = createSimulatorModel();

  if (!runtime || !simulator) {
    console.error(
      'The assistant or the simulated guest has no model: set AI_ORDERING_PROVIDER / AI_ORDERING_MODEL with its credentials (and optionally AI_ORDERING_SIM_PROVIDER / AI_ORDERING_SIM_MODEL).',
    );
    process.exitCode = 1;
    return;
  }

  let snapshot: AiOrderingEvalStoreSnapshot = {
    store: AI_ORDERING_STORE_FIXTURE,
    menu: AI_ORDERING_MENU_FIXTURE,
    products: AI_ORDERING_PRODUCT_FIXTURE,
    modifiers: AI_ORDERING_MODIFIER_FIXTURE,
  };

  if (args.storeId) {
    await connectMongo();
    snapshot = await aiOrderingEvalService.loadStoreSnapshot(args.storeId);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = path.resolve(
    args.out ?? path.join(tmpdir(), 'ai-ordering-sim', stamp),
  );
  mkdirSync(out, { recursive: true });

  const assistantName = `${runtime.provider}/${runtime.modelName}`;
  console.log(
    `Simulating ${String(goals.length)} goal(s) on ${snapshot.store.id}: assistant ${assistantName}, guest ${simulator.name}`,
  );

  for (const goal of goals) {
    const record = await runSimulatedConversation({
      goal,
      simulatorModel: simulator.model,
      assistant: aiOrderingEvalService.createSimulatorAssistant({
        snapshot,
        runtime,
        locale: goal.locale,
      }),
      options: {
        menu: snapshot.menu,
        ...(args.turns !== undefined ? { turnBudget: args.turns } : {}),
        models: { simulator: simulator.name, assistant: assistantName },
      },
    });
    const file = path.join(out, `${goal.id.replace(/[^\w-]/g, '_')}.json`);

    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
    console.log(
      `${goal.id}: ${record.stopReason}${record.stopDetail ? ` (${record.stopDetail})` : ''}, ${String(record.assistantRuns)} assistant run(s)`,
    );
  }

  console.log(`Records written to ${out}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  });
