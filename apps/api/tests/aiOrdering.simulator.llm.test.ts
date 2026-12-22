/**
 * The one simulator test that calls a real model: a happy case, opt-in.
 *
 * Runs only when `AI_ORDERING_LLM_TESTS=true` is in `apps/api/.env`. The guest
 * model is the real one (the `AI_ORDERING_SIM_*` route when set, else the
 * assistant's own); the assistant stays scripted, so what this checks is that a
 * real model plays a guest in plain text and carries a plain order to the end.
 *
 * The file is read directly because the suite's setup blanks the provider
 * variables so no other test can reach a provider by accident.
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { parse } from 'dotenv';
import { describe, expect, it } from 'vitest';

import {
  addOp,
  fakeAssistant,
  goal,
  message,
  proposal,
} from './fixtures/aiOrderingSimulator.js';
import { AI_ORDERING_MENU_FIXTURE } from '../src/modules/aiOrdering/evaluation/fixture.js';
import { runSimulatedConversation } from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import { resolveAiOrderingProvider } from '../src/modules/aiOrdering/runtime/providers.js';

// The same file `config/env.ts` loads: dotenv reads `.env` from the working
// directory, which is `apps/api` under `pnpm --filter api`.
const envPath = resolve(process.cwd(), '.env');
const fileEnv = existsSync(envPath) ? parse(readFileSync(envPath)) : {};
const enabled = fileEnv.AI_ORDERING_LLM_TESTS === 'true';
const providerId =
  fileEnv.AI_ORDERING_SIM_PROVIDER || fileEnv.AI_ORDERING_PROVIDER;
const modelName = fileEnv.AI_ORDERING_SIM_MODEL || fileEnv.AI_ORDERING_MODEL;

describe.skipIf(!enabled)(
  'AI ordering user simulator against a real guest model',
  () => {
    it('orders a bowl of rice and ends', async () => {
      const provider = resolveAiOrderingProvider(providerId);
      const connection = provider?.adapter.readConnection(fileEnv);

      if (!provider || !connection || !modelName) {
        throw new Error(
          'AI_ORDERING_LLM_TESTS is on but the simulator route is not configured: set AI_ORDERING_SIM_PROVIDER/MODEL or AI_ORDERING_PROVIDER/MODEL with its credentials.',
        );
      }

      const simulatorModel = provider.adapter.createTextModel({
        ...connection,
        model: modelName,
        temperature: 0,
      });
      const assistant = fakeAssistant([
        proposal('p1', [addOp('op1', 'prod-rice')]),
        message('不客氣，還需要什麼嗎？'),
      ]);

      const record = await runSimulatedConversation({
        goal: goal({
          steps: [
            {
              text: '點一碗白飯',
              kind: 'order',
              expectedCart: [{ productId: 'prod-rice', quantity: 1 }],
            },
          ],
        }),
        simulatorModel,
        assistant,
        options: {
          menu: AI_ORDERING_MENU_FIXTURE,
          turnBudget: 6,
          models: { simulator: `${provider.id}/${modelName}` },
        },
      });

      expect(
        record.stopReason,
        `${record.stopDetail ?? ''}\n${JSON.stringify(record.turns, null, 2)}`,
      ).toBe('done');
      expect(record.finalOwnCart).toEqual([
        expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
      ]);
      expect(assistant.decisions).toEqual([
        { proposalId: 'p1', decision: 'accept' },
      ]);
    }, 180_000);
  },
);
