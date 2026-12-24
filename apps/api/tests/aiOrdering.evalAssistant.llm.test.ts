/**
 * A simulated guest against the real assistant, both on real models: opt-in.
 *
 * Runs only when `AI_ORDERING_LLM_TESTS=true` is in `apps/api/.env`, like the
 * simulator's own LLM test. The menu is the fixture and every write stays in
 * memory, so what this checks is that one plain order goes through the real
 * service end to end and leaves a trace.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { parse } from 'dotenv';
import { describe, expect, it } from 'vitest';

import { goal } from './fixtures/aiOrderingSimulator.js';
import {
  AI_ORDERING_MENU_FIXTURE,
  AI_ORDERING_MODIFIER_FIXTURE,
  AI_ORDERING_PRODUCT_FIXTURE,
  AI_ORDERING_STORE_FIXTURE,
} from '../src/modules/aiOrdering/evaluation/fixture.js';
import { runSimulatedConversation } from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import { resolveAiOrderingRuntime } from '../src/modules/aiOrdering/runtime/index.js';
import { resolveAiOrderingProvider } from '../src/modules/aiOrdering/runtime/providers.js';
import { createAiOrderingEvalService } from '../src/services/aiOrderingEval.service.js';

// Read directly: the suite's setup blanks the provider variables.
const envPath = resolve(process.cwd(), '.env');
const fileEnv = existsSync(envPath) ? parse(readFileSync(envPath)) : {};
const enabled = fileEnv.AI_ORDERING_LLM_TESTS === 'true';

function route(providerId: string | undefined, modelName: string | undefined) {
  const provider = resolveAiOrderingProvider(providerId);
  const connection = provider?.adapter.readConnection(fileEnv);

  return provider && connection && modelName
    ? { provider, connection, modelName }
    : null;
}

describe.skipIf(!enabled)(
  'a simulated guest against the real ordering assistant',
  () => {
    it('orders a bowl of rice through the real service', async () => {
      const assistantRoute = route(
        fileEnv.AI_ORDERING_PROVIDER,
        fileEnv.AI_ORDERING_MODEL,
      );
      const guestRoute =
        route(
          fileEnv.AI_ORDERING_SIM_PROVIDER,
          fileEnv.AI_ORDERING_SIM_MODEL,
        ) ?? assistantRoute;
      const runtime = assistantRoute
        ? resolveAiOrderingRuntime({
            versionId: fileEnv.AI_ORDERING_VERSION_ID,
            provider: assistantRoute.provider.id,
            ...assistantRoute.connection,
            modelName: assistantRoute.modelName,
          })
        : null;

      if (!runtime || !guestRoute) {
        throw new Error(
          'AI_ORDERING_LLM_TESTS is on but AI_ORDERING_PROVIDER/MODEL and its credentials are not set.',
        );
      }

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
        simulatorModel: guestRoute.provider.adapter.createTextModel({
          ...guestRoute.connection,
          model: guestRoute.modelName,
          temperature: 0,
        }),
        assistant: createAiOrderingEvalService().createSimulatorAssistant({
          snapshot: {
            store: AI_ORDERING_STORE_FIXTURE,
            menu: AI_ORDERING_MENU_FIXTURE,
            products: AI_ORDERING_PRODUCT_FIXTURE,
            modifiers: AI_ORDERING_MODIFIER_FIXTURE,
          },
          runtime,
          locale: 'zh-TW',
        }),
        options: { menu: AI_ORDERING_MENU_FIXTURE, turnBudget: 8 },
      });

      try {
        expect(record.stopReason, record.stopDetail).toBe('done');
        expect(record.finalOwnCart).toEqual([
          expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
        ]);
        expect(record.trace?.length).toBeGreaterThan(0);
        expect(record.trace?.every((run) => run.calls.length > 0)).toBe(true);
      } catch (error) {
        // A real-model run is paid and not repeatable: keep the whole record,
        // so a failure can be read without running it again.
        const dir = join(tmpdir(), 'ai-ordering-llm-tests');
        const file = join(dir, `evalAssistant-${Date.now()}.json`);
        mkdirSync(dir, { recursive: true });
        writeFileSync(file, JSON.stringify(record, null, 2));
        throw new Error(`Record saved to ${file}`, { cause: error });
      }
    }, 300_000);
  },
);
