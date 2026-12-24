import { readFileSync, writeFileSync } from 'node:fs';

import { AI_ORDERING_MENU_FIXTURE } from '@src/modules/aiOrdering/evaluation/fixture';
import {
  formatBatch,
  generateGoals,
  generatorConfigSchema,
} from '@src/modules/aiOrdering/evaluation/generator';

import type { PublicMenuDto } from '@repo/shared';
import type { GeneratorConfig } from '@src/modules/aiOrdering/evaluation/generator';

/**
 * Dry run of the goal generator: prints the goals a config draws and what they
 * cover. No model is called.
 *
 *   pnpm --filter api goals -- --config src/modules/aiOrdering/evaluation/generator/examples/smallOrders.json
 *   pnpm --filter api goals -- --config my-suite.json --store <storeId> --out goals.json
 *
 * The menu is the frozen fixture unless `--store` names a real store, which is
 * read once and not written to. `--out` writes the goals as the JSON
 * `simulate --goals` accepts. `--chance <group>=<0..1>` overrides a group's
 * chance for a focused batch, and `--seed` the config's seed.
 */

type Args = {
  config?: string;
  storeId?: string;
  out?: string;
  seed?: number;
  chances: [string, number][];
};

function parseArgs(argv: string[]): Args {
  const args: Args = { chances: [] };

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];

    if (value === undefined) {
      continue;
    }

    if (flag === '--config') {
      args.config = value;
    } else if (flag === '--store') {
      args.storeId = value;
    } else if (flag === '--out') {
      args.out = value;
    } else if (flag === '--seed') {
      args.seed = Number.parseInt(value, 10);
    } else if (flag === '--chance') {
      const [group = '', chance = ''] = value.split('=');
      args.chances.push([group, Number(chance)]);
    } else {
      continue;
    }

    index += 1;
  }

  return args;
}

/** The config file with the command line's overrides, so the hash covers them. */
function readConfig(file: string, args: Args): GeneratorConfig {
  const config = generatorConfigSchema.parse(
    JSON.parse(readFileSync(file, 'utf8')),
  );

  for (const [groupId] of args.chances) {
    if (!config.groups.some((group) => group.id === groupId)) {
      throw new Error(`--chance names no group of the config: ${groupId}`);
    }
  }

  return {
    ...config,
    ...(args.seed !== undefined ? { seed: args.seed } : {}),
    groups: config.groups.map((group) => ({
      ...group,
      chance:
        args.chances.find(([groupId]) => groupId === group.id)?.[1] ??
        group.chance,
    })),
  };
}

/** Loaded on demand: only a real store needs the environment and a database. */
async function loadStoreMenu(storeId: string): Promise<PublicMenuDto> {
  await import('dotenv/config');
  // Relative with an extension: NodeNext resolves a dynamic import as ESM.
  const { connectMongo } = await import('../config/db.js');
  const { aiOrderingEvalService } =
    await import('../services/aiOrderingEval.service.js');
  const { default: mongoose } = await import('mongoose');

  await connectMongo();

  try {
    return (await aiOrderingEvalService.loadStoreSnapshot(storeId)).menu;
  } finally {
    await mongoose.connection.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (!args.config) {
    console.error('--config <file.json> is required.');
    process.exitCode = 1;
    return;
  }

  const config = readConfig(args.config, args);
  const menu = args.storeId
    ? await loadStoreMenu(args.storeId)
    : AI_ORDERING_MENU_FIXTURE;
  const batch = generateGoals(config, menu);

  console.log(formatBatch(batch));

  if (args.out) {
    writeFileSync(args.out, `${JSON.stringify(batch.goals, null, 2)}\n`);
    console.log(`\nGoals written to ${args.out}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
