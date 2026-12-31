/**
 * The super admin eval-run API, end to end through the routes.
 *
 * The runs and conversations live in in-memory fakes of the eval repository.
 * The assistant is the real AI ordering service on LangChain's fake chat
 * model, through the real eval adapter; the simulated guest is a scripted text
 * model. Nothing reaches a provider or Mongo.
 */

import { AIMessage } from '@langchain/core/messages';
import { sign } from 'jsonwebtoken';
import { fakeModel } from 'langchain';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { aiOrderingModelMessageFor } from './fixtures/aiOrdering.js';
import { goal, leave, scriptedGuest } from './fixtures/aiOrderingSimulator.js';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { AI_ORDERING_EVAL_GRADING_MODEL } from '../src/modules/aiOrdering/evaluation/conversationGrading/model.js';
import { AI_ORDERING_EVAL_PROBLEM_TYPES } from '../src/modules/aiOrdering/evaluation/conversationGrading/problemTypes.js';
import {
  AI_ORDERING_MENU_FIXTURE,
  AI_ORDERING_MODIFIER_FIXTURE,
  AI_ORDERING_PRODUCT_FIXTURE,
  AI_ORDERING_STORE_FIXTURE,
} from '../src/modules/aiOrdering/evaluation/fixture.js';
import { toGeminiToolSchema } from '../src/modules/aiOrdering/runtime/geminiSchema.js';
import { AI_ORDERING_V1_2026_09_30 } from '../src/modules/aiOrdering/versions/index.js';
import { storeRepository } from '../src/repositories/store/repository.js';
import {
  aiOrderingEvalService,
  createAiOrderingEvalService,
} from '../src/services/aiOrderingEval.service.js';
import { aiOrderingEvalGradingService } from '../src/services/aiOrderingEvalGrading.service.js';
import { aiOrderingEvalRunService } from '../src/services/aiOrderingEvalRun.service.js';

import type {
  AiOrderingEvalConversationEntity,
  AiOrderingEvalRunEntity,
} from '../src/models/aiOrderingEval/model.js';
import type { SimulatorGoal } from '../src/modules/aiOrdering/evaluation/simulator/index.js';
import type { AiOrderingRuntime } from '../src/modules/aiOrdering/index.js';
import type { AiOrderingTextModel } from '../src/modules/aiOrdering/runtime/model.js';
import type {
  AiOrderingEvalConversationRepository,
  AiOrderingEvalRunRepository,
} from '../src/repositories/aiOrderingEval/repository.js';
import type { AiOrderingEvalGoal, PublicMenuDto } from '@repo/shared';

type TestUser = {
  id: string;
  isSuperAdmin: boolean;
  status: 'active' | 'disabled';
  tokenVersion: number;
};

const mocks = vi.hoisted(() => {
  let users: TestUser[] = [];
  let runs: AiOrderingEvalRunEntity[] = [];
  let conversations: AiOrderingEvalConversationEntity[] = [];
  const copy = <T>(value: T): T => structuredClone(value);
  const at = () => new Date('2026-12-23T00:00:00.000Z');

  const runRepository: AiOrderingEvalRunRepository = {
    async create(input) {
      const run = {
        ...copy(input),
        promptPreludes: [],
        createdAt: at(),
        updatedAt: at(),
      };
      runs.push(run);
      return copy(run);
    },
    async findById(runId) {
      const run = runs.find((candidate) => candidate.id === runId);
      return run ? copy(run) : null;
    },
    async list({ skip, limit }) {
      return copy([...runs].reverse().slice(skip, skip + limit));
    },
    async count() {
      return runs.length;
    },
    async update(runId, update, whenStatus) {
      const run = runs.find((candidate) => candidate.id === runId);

      if (!run || !whenStatus.includes(run.status)) {
        return null;
      }

      Object.assign(run, update);
      return copy(run);
    },
    async addPromptPreludes(runId, preludes) {
      const run = runs.find((candidate) => candidate.id === runId);

      for (const prelude of preludes) {
        if (run && !run.promptPreludes.some((p) => p.hash === prelude.hash)) {
          run.promptPreludes.push(copy(prelude));
        }
      }
    },
    async interruptActive(now) {
      const active = runs.filter(
        (run) => run.status === 'pending' || run.status === 'running',
      );

      for (const run of active) {
        run.status = 'interrupted';
        run.finishedAt = now;
      }

      return active.map((run) => run.id);
    },
    async startGrading(runId, grading) {
      const run = runs.find((candidate) => candidate.id === runId);

      if (!run || run.grading?.status === 'running') {
        return false;
      }

      run.grading = copy(grading);
      return true;
    },
    async updateGrading(runId, grading) {
      const run = runs.find((candidate) => candidate.id === runId);

      if (
        run?.grading?.status !== 'running' ||
        run.grading.startedAt.getTime() !== grading.startedAt.getTime()
      ) {
        return false;
      }

      run.grading = copy(grading);
      return true;
    },
    async interruptGrading(now) {
      const active = runs.filter((run) => run.grading?.status === 'running');

      for (const run of active) {
        run.grading = {
          ...run.grading!,
          status: 'interrupted',
          finishedAt: now,
        };
      }

      return active.length;
    },
  };

  const conversationRepository: AiOrderingEvalConversationRepository = {
    async createMany(input) {
      conversations.push(
        ...input.map((conversation) => ({
          ...copy(conversation),
          status: 'pending' as const,
          turns: [],
          invalidOutputs: [],
          assistantRuns: 0,
          finalOwnCart: [],
          createdAt: at(),
          updatedAt: at(),
        })),
      );
    },
    async listByRun(runId) {
      return conversations
        .filter((conversation) => conversation.runId === runId)
        .sort((a, b) => a.index - b.index)
        .map(
          ({
            turns,
            trace: _trace,
            simulatorTrace: _simulatorTrace,
            gradingKeptGuest: _gradingKeptGuest,
            gradingKeptAssistant: _gradingKeptAssistant,
            invalidOutputs: _invalid,
            brief: _brief,
            models: _models,
            ...rest
          }) => ({ ...copy(rest), turnCount: turns.length }),
        );
    },
    async findById({ runId, conversationId }) {
      const found = conversations.find(
        (conversation) =>
          conversation.id === conversationId && conversation.runId === runId,
      );
      return found ? copy(found) : null;
    },
    async countByRun(runIds) {
      const counts = new Map<
        string,
        {
          status: Record<string, number>;
          stopReason: Record<string, number>;
        }
      >();

      for (const { runId, status, stopReason } of conversations) {
        if (runIds.includes(runId)) {
          const forRun = counts.get(runId) ?? { status: {}, stopReason: {} };
          forRun.status[status] = (forRun.status[status] ?? 0) + 1;

          if (stopReason) {
            forRun.stopReason[stopReason] =
              (forRun.stopReason[stopReason] ?? 0) + 1;
          }

          counts.set(runId, forRun);
        }
      }

      return counts;
    },
    async markRunning(conversationId, startedAt) {
      const found = conversations.find((c) => c.id === conversationId);

      if (found?.status !== 'pending') {
        return false;
      }

      found.status = 'running';
      found.startedAt = startedAt;
      return true;
    },
    appendTurn: vi.fn(async (conversationId, turn) => {
      conversations
        .find((c) => c.id === conversationId)
        ?.turns.push(structuredClone(turn));
    }),
    async finish(conversationId, input) {
      Object.assign(
        conversations.find((c) => c.id === conversationId) ?? {},
        copy(input),
      );
    },
    async fail(conversationId, error, finishedAt, partial = {}) {
      const found = conversations.find((c) => c.id === conversationId);

      if (found?.status !== 'running') {
        return;
      }

      Object.assign(found, copy(partial), {
        status: 'failed',
        error,
        finishedAt,
      });
    },
    async setStatusByRun({ runIds, from, to, at: when }) {
      for (const conversation of conversations) {
        if (
          runIds.includes(conversation.runId) &&
          conversation.status === from
        ) {
          conversation.status = to;
          conversation.finishedAt = when;
        }
      }
    },
    async saveModelGrade(conversationId, latest, previous) {
      const found = conversations.find((c) => c.id === conversationId)!;
      const { failure: _failure, ...grading } = found.grading ?? {};
      delete found.gradingKeptGuest;
      delete found.gradingKeptAssistant;

      found.grading = {
        ...grading,
        latest: copy(latest),
        ...(previous ? { previous: copy(previous) } : {}),
      };
    },
    async saveKeptGuest(conversationId, keptGuest) {
      const found = conversations.find((c) => c.id === conversationId)!;
      found.gradingKeptGuest = copy(keptGuest);
    },
    async saveKeptAssistant(conversationId, keptAssistant) {
      const found = conversations.find((c) => c.id === conversationId)!;
      found.gradingKeptAssistant = copy(keptAssistant);
    },
    async saveGradeFailure(conversationId, failure) {
      const found = conversations.find((c) => c.id === conversationId)!;
      found.grading = { ...found.grading, failure: copy(failure) };
    },
    async saveGradingTranscript(conversationId, transcript) {
      const found = conversations.find((c) => c.id === conversationId)!;
      found.gradingTranscript = copy(transcript);
    },
    async saveAdminGrade(conversationId, admin) {
      const found = conversations.find((c) => c.id === conversationId)!;
      const { admin: _admin, ...grading } = found.grading ?? {};

      found.grading = { ...grading, ...(admin ? { admin: copy(admin) } : {}) };
    },
  };

  return {
    createGradingModel: vi.fn(),
    findStores: vi.fn(),
    reset() {
      users = [];
      runs = [];
      conversations = [];
    },
    addUser(user: TestUser) {
      users = [...users, user];
    },
    runs: () => runs,
    conversations: () => conversations,
    userRepository: {
      async findById(userId: string) {
        return users.find((user) => user.id === userId) ?? null;
      },
    },
    runRepository,
    conversationRepository,
  };
});

vi.mock('@src/repositories/user/repository', () => ({
  userRepository: mocks.userRepository,
}));

vi.mock('@src/repositories/store/repository', () => ({
  storeRepository: { findById: vi.fn(), findByIds: mocks.findStores },
}));

// The grading model is the test's own: nothing is sent to a provider.
vi.mock(
  '@src/modules/aiOrdering/evaluation/conversationGrading/model',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    createGradingModel: mocks.createGradingModel,
  }),
);

vi.mock('@src/repositories/aiOrderingEval/repository', () => ({
  aiOrderingEvalRunRepository: mocks.runRepository,
  aiOrderingEvalConversationRepository: mocks.conversationRepository,
}));

const app = createApp();
const BASE = '/api/v1/admin/ai-ordering/eval-runs';
const GOALS = '/api/v1/admin/ai-ordering/eval-goals';

function token(userId: string, isSuperAdmin: boolean) {
  return `Bearer ${sign(
    { sub: userId, isSuperAdmin, tokenVersion: 1, type: 'access' },
    process.env.AUTH_ACCESS_TOKEN_SECRET ?? '',
    { expiresIn: '15m' },
  )}`;
}

const admin = () => token('user-super-admin', true);

/** The assistant on a scripted fake chat model; one per test. */
function fakeRuntime(results: AIMessage[]): AiOrderingRuntime {
  const chatModel = fakeModel();

  for (const result of results) {
    chatModel.respond(result);
  }

  return {
    config: AI_ORDERING_V1_2026_09_30,
    provider: 'gemini',
    modelName: 'test-model',
    createChatModel: () => chatModel,
    toToolSchema: (schema: unknown) =>
      toGeminiToolSchema(schema as never) as Record<string, unknown>,
  };
}

function useModels(runtime: AiOrderingRuntime, guest: AiOrderingTextModel) {
  vi.spyOn(aiOrderingEvalService, 'resolveModels').mockReturnValue({
    runtime,
    simulatorModel: guest,
    choices: {
      assistant: { provider: 'gemini', model: 'test-model' },
      simulator: { provider: 'gemini', model: 'guest-model' },
    },
  });
}

const riceGoal = (overrides: Partial<SimulatorGoal> = {}) =>
  goal({
    steps: [
      {
        text: '點一碗白飯',
        kind: 'order',
        expectedCart: [{ productId: 'prod-rice', quantity: 1 }],
      },
    ],
    ...overrides,
  });

const riceProposal = () =>
  aiOrderingModelMessageFor({
    type: 'proposal',
    reply: '幫你加白飯。',
    operations: [
      {
        type: 'add_item',
        summary: '白飯 x1',
        item: { productId: 'prod-rice', quantity: 1 },
      },
    ],
  });

/**
 * Makes the runner throw after its first assistant run: the real adapter's
 * trace read fails the second time, which is outside any assistant call.
 */
function breakSecondTraceRead() {
  const real = aiOrderingEvalService.createSimulatorAssistant.bind(
    aiOrderingEvalService,
  );

  vi.spyOn(
    aiOrderingEvalService,
    'createSimulatorAssistant',
  ).mockImplementation((input) => {
    const assistant = real(input);
    const takeTrace = assistant.takeTrace?.bind(assistant);
    let reads = 0;

    return {
      ...assistant,
      takeTrace: () => {
        reads += 1;

        if (reads === 2) {
          throw new Error('trace read exploded');
        }

        return takeTrace?.() ?? [];
      },
    };
  });
}

type StoredMessage = { content?: string };
type StoredTrace = { calls: { messages: StoredMessage[] }[] }[];

function allStoredMessages(trace: StoredTrace | undefined): StoredMessage[] {
  return (trace ?? []).flatMap((run) =>
    run.calls.flatMap((call) => call.messages),
  );
}

function expectNoPreludeText(
  trace: StoredTrace | undefined,
  preludes: { coreInstructions: string; storeData: string }[],
) {
  for (const message of allStoredMessages(trace)) {
    for (const prelude of preludes) {
      expect(message.content ?? '').not.toContain(prelude.coreInstructions);
      expect(message.content ?? '').not.toContain(prelude.storeData);
    }
  }
}

async function waitForRun(runId: string, status: string) {
  await vi.waitFor(
    () => {
      expect(mocks.runs().find((run) => run.id === runId)?.status).toBe(status);
    },
    { timeout: 5_000, interval: 10 },
  );
}

describe('admin AI ordering eval API', () => {
  beforeEach(() => {
    mocks.reset();
    mocks.addUser({
      id: 'user-super-admin',
      isSuperAdmin: true,
      status: 'active',
      tokenVersion: 1,
    });
    mocks.addUser({
      id: 'user-merchant',
      isSuperAdmin: false,
      status: 'active',
      tokenVersion: 1,
    });
    vi.spyOn(aiOrderingEvalService, 'loadStoreSnapshot').mockResolvedValue({
      store: AI_ORDERING_STORE_FIXTURE,
      menu: AI_ORDERING_MENU_FIXTURE,
      products: AI_ORDERING_PRODUCT_FIXTURE,
      modifiers: AI_ORDERING_MODIFIER_FIXTURE,
    });
    mocks.findStores.mockResolvedValue([AI_ORDERING_STORE_FIXTURE]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses anyone who is not a platform super admin', async () => {
    const merchant = token('user-merchant', false);

    const start = await request(app)
      .post(BASE)
      .set('Authorization', merchant)
      .send({ storeId: AI_ORDERING_STORE_FIXTURE.id, goals: [riceGoal()] });
    const list = await request(app).get(BASE).set('Authorization', merchant);

    expect(start.status).toBe(403);
    expect(list.status).toBe(403);
    expect(mocks.runs()).toEqual([]);
  });

  it('keeps the rule a goal’s step comes from', async () => {
    useModels(fakeRuntime([]), scriptedGuest([leave()]).model);
    const goals = [
      riceGoal({
        steps: [{ text: '先問再點', kind: 'landmine', ruleName: '先問價格' }],
      }),
    ];

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({ storeId: AI_ORDERING_STORE_FIXTURE.id, goals });

    expect(start.status, JSON.stringify(start.body)).toBe(202);
    expect(mocks.runs()[0]?.goals).toEqual(goals);
    await waitForRun(start.body.data.run.id, 'finished');
    mocks.conversationRepository.appendTurn.mockClear();
  });

  it('runs every goal in the background and stores turns, result and trace', async () => {
    useModels(
      fakeRuntime([riceProposal(), new AIMessage('白飯加好了。')]),
      scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]).model,
    );

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({
        storeId: AI_ORDERING_STORE_FIXTURE.id,
        goals: [riceGoal()],
        turnBudget: 6,
      });

    expect(start.status, JSON.stringify(start.body)).toBe(202);
    const run = start.body.data.run;
    expect(run).toMatchObject({
      storeId: AI_ORDERING_STORE_FIXTURE.id,
      organizationId: AI_ORDERING_STORE_FIXTURE.organizationId,
      status: 'pending',
      versionId: AI_ORDERING_V1_2026_09_30.versionId,
      goalCount: 1,
      turnBudget: 6,
      pickMode: 'alternate',
      guestVersion: 'guest-v1',
      createdByUserId: 'user-super-admin',
      counts: { pending: 1, finished: 0 },
    });
    expect(mocks.runs()[0]?.guestVersion).toBe('guest-v1');

    await waitForRun(run.id, 'finished');

    const detail = await request(app)
      .get(`${BASE}/${run.id}`)
      .set('Authorization', admin());

    expect(detail.status).toBe(200);
    expect(detail.body.data.run.menu).toEqual(AI_ORDERING_MENU_FIXTURE);
    expect(detail.body.data.run.counts).toMatchObject({ finished: 1 });
    expect(detail.body.data.run.promptPreludes).toHaveLength(1);
    const [summary] = detail.body.data.run.conversations;
    expect(summary).toMatchObject({
      index: 0,
      goalId: 'goal-test',
      status: 'finished',
      stopReason: 'done',
      assistantRuns: 2,
      cartGrade: 'pass',
    });
    expect(detail.body.data.run.stopReasonCounts).toEqual({ done: 1 });
    expect(detail.body.data.run.storeName).toEqual(
      AI_ORDERING_STORE_FIXTURE.profile.displayName,
    );

    const listed = await request(app).get(BASE).set('Authorization', admin());

    expect(listed.body.data.runs[0]).toMatchObject({
      stopReasonCounts: { done: 1 },
      storeName: AI_ORDERING_STORE_FIXTURE.profile.displayName,
    });

    // A deleted store has no name; the run still reads.
    mocks.findStores.mockResolvedValue([]);
    const orphaned = await request(app).get(BASE).set('Authorization', admin());

    expect(orphaned.status).toBe(200);
    expect(orphaned.body.data.runs[0]).not.toHaveProperty('storeName');

    // Each finished turn was written as it happened, not only at the end.
    expect(mocks.conversationRepository.appendTurn).toHaveBeenCalledTimes(
      summary.turnCount,
    );

    const conversation = await request(app)
      .get(`${BASE}/${run.id}/conversations/${summary.id}`)
      .set('Authorization', admin());

    expect(conversation.status).toBe(200);
    const record = conversation.body.data.conversation;
    expect(record.finalOwnCart).toEqual([
      expect.objectContaining({ productId: 'prod-rice', quantity: 1 }),
    ]);
    expect(record.cartGrade).toBe('pass');
    expect(record.expectedFinalCart).toEqual([
      { productId: 'prod-rice', quantity: 1, optionIds: [] },
    ]);
    expect(record.brief).toEqual(expect.any(String));
    expect(record.models).toEqual({
      simulator: 'gemini/guest-model',
      assistant: 'gemini/test-model',
    });

    // The prelude is stored once on the run; each call points at it instead
    // of repeating the core instructions and the menu.
    const [prelude] = detail.body.data.run.promptPreludes;
    const firstCall = record.trace[0].calls[0];
    expect(firstCall.messages.slice(0, 2)).toEqual([
      {
        role: 'human',
        prelude: { hash: prelude.hash, part: 'core_instructions' },
      },
      { role: 'human', prelude: { hash: prelude.hash, part: 'store_data' } },
    ]);
    expect(JSON.stringify(record.trace)).not.toContain(
      prelude.coreInstructions.slice(0, 200),
    );

    // Through the real prompt assembly, everything that should be compacted
    // was: no stored message carries a prelude's text, whole or inside a
    // longer message. A prompt format that stops matching fails here.
    expect(allStoredMessages(record.trace).length).toBeGreaterThan(0);
    expectNoPreludeText(record.trace, detail.body.data.run.promptPreludes);

    // The guest's own model calls: each turn's prompt and output, with the
    // brief stored once on the conversation and pointed at from every call.
    expect(
      record.simulatorTrace.map(
        (turn: { turnNumber: number }) => turn.turnNumber,
      ),
    ).toEqual([1, 2, 3]);
    const guestCall = record.simulatorTrace[0].calls[0];
    expect(guestCall.messages[0]).toEqual({ role: 'system', ref: 'brief' });
    expect(guestCall.messages[1].content).toContain('目前的購物車');
    expect(guestCall.output).toEqual({ role: 'ai', content: '一碗白飯' });
    expect(record.simulatorTrace[1].calls[0].output.content).toBe('[ACCEPT]');
    expect(JSON.stringify(record.simulatorTrace)).not.toContain(
      record.brief.slice(0, 40),
    );
    // The menu is the run's, stored once there; the guest was never sent it.
    expect(JSON.stringify(record.simulatorTrace)).not.toContain('prod-rice');

    // The fake models report no usage: every call is counted as such, and the
    // cost is unknown rather than zero.
    expect(record.usage).toEqual(summary.usage);
    expect(record.usage.simulator).toEqual({
      calls: 3,
      callsWithoutUsage: 3,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: null,
    });
    expect(record.usage.assistant.calls).toBeGreaterThan(0);
    expect(detail.body.data.run.usage).toMatchObject({
      simulator: { calls: 3, costUsd: null },
      conversationsWithoutUsage: 0,
    });
    expect(listed.body.data.runs[0]).not.toHaveProperty('usage');
  });

  it('keeps what a failed conversation collected, and still stores the preludes', async () => {
    useModels(
      fakeRuntime([riceProposal(), new AIMessage('白飯加好了。')]),
      scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]).model,
    );
    breakSecondTraceRead();

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({ storeId: AI_ORDERING_STORE_FIXTURE.id, goals: [riceGoal()] });

    await waitForRun(start.body.data.run.id, 'finished');

    const run = mocks.runs()[0]!;
    const [conversation] = mocks.conversations();
    expect(conversation).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('trace read exploded'),
      stopReason: 'error',
      stopDetail: 'trace read exploded',
      assistantRuns: 2,
    });
    expect(conversation?.turns.length).toBeGreaterThan(0);
    // The proposal was not yet accepted when the runner threw: the cart as it
    // stood is stored, not dropped.
    expect(conversation?.finalOwnCart).toEqual([]);
    expect(conversation?.models).toEqual({
      simulator: 'gemini/guest-model',
      assistant: 'gemini/test-model',
    });
    expect(conversation?.brief).toEqual(expect.any(String));

    // The trace so far points at a prelude the run holds.
    expect(run.promptPreludes).toHaveLength(1);
    const [prelude] = run.promptPreludes;
    expect(conversation?.trace?.[0]?.calls[0]?.messages[0]).toEqual({
      role: 'human',
      prelude: { hash: prelude?.hash, part: 'core_instructions' },
    });
    expectNoPreludeText(conversation?.trace, run.promptPreludes);
  });

  it('does not let a failed prelude write hide the conversation error', async () => {
    useModels(
      fakeRuntime([riceProposal(), new AIMessage('白飯加好了。')]),
      scriptedGuest(['一碗白飯', '[ACCEPT]', leave()]).model,
    );
    breakSecondTraceRead();
    vi.spyOn(mocks.runRepository, 'addPromptPreludes').mockRejectedValue(
      new Error('prelude write exploded'),
    );

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({ storeId: AI_ORDERING_STORE_FIXTURE.id, goals: [riceGoal()] });

    await waitForRun(start.body.data.run.id, 'finished');

    expect(mocks.conversations()[0]).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('trace read exploded'),
      stopReason: 'error',
    });
  });

  it('cancels a run: the running conversation stops, the rest never start', async () => {
    useModels(fakeRuntime([]), scriptedGuest([{ hang: true }]).model);

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({
        storeId: AI_ORDERING_STORE_FIXTURE.id,
        goals: [riceGoal({ id: 'goal-1' }), riceGoal({ id: 'goal-2' })],
      });
    const runId = start.body.data.run.id;

    await vi.waitFor(() => {
      expect(mocks.conversations()[0]?.status).toBe('running');
    });

    const cancel = await request(app)
      .post(`${BASE}/${runId}/cancel`)
      .set('Authorization', admin());

    expect(cancel.status, JSON.stringify(cancel.body)).toBe(200);
    expect(cancel.body.data.run.status).toBe('cancelled');

    await vi.waitFor(() => {
      expect(mocks.conversations()[0]).toMatchObject({
        status: 'cancelled',
        stopReason: 'cancelled',
      });
    });
    expect(mocks.conversations()[1]?.status).toBe('cancelled');
    expect(mocks.runs()[0]?.status).toBe('cancelled');

    const detail = await request(app)
      .get(`${BASE}/${runId}`)
      .set('Authorization', admin());

    expect(detail.body.data.run.stopReasonCounts).toEqual({ cancelled: 1 });
    expect(
      detail.body.data.run.conversations.map(
        (conversation: { cartGrade: string }) => conversation.cartGrade,
      ),
    ).toEqual(['ungraded', 'ungraded']);

    const again = await request(app)
      .post(`${BASE}/${runId}/cancel`)
      .set('Authorization', admin());

    expect(again.status).toBe(409);
    expect(again.body.code).toBe('AI_ORDERING_EVAL_RUN_NOT_ACTIVE');
  });

  it('reruns a run with the same goals and model choices', async () => {
    useModels(fakeRuntime([]), scriptedGuest([leave()]).model);

    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({
        storeId: AI_ORDERING_STORE_FIXTURE.id,
        goals: [riceGoal()],
        pickMode: 'talk',
      });
    const runId = start.body.data.run.id;
    await waitForRun(runId, 'finished');

    const rerun = await request(app)
      .post(`${BASE}/${runId}/rerun`)
      .set('Authorization', admin());

    expect(rerun.status, JSON.stringify(rerun.body)).toBe(202);
    expect(rerun.body.data.run).toMatchObject({
      rerunOfRunId: runId,
      pickMode: 'talk',
      goalCount: 1,
      models: start.body.data.run.models,
    });
    expect(aiOrderingEvalService.resolveModels).toHaveBeenLastCalledWith(
      start.body.data.run.models,
    );
    await waitForRun(rerun.body.data.run.id, 'finished');

    const list = await request(app).get(BASE).set('Authorization', admin());

    expect(list.body.data.runs.map((run: { id: string }) => run.id)).toEqual([
      rerun.body.data.run.id,
      runId,
    ]);
    expect(list.body.data.total).toBe(2);
  });

  it('refuses a model with no configured route before storing anything', async () => {
    const start = await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({
        storeId: AI_ORDERING_STORE_FIXTURE.id,
        goals: [riceGoal()],
        models: { assistant: { provider: 'no-such-route', model: 'x' } },
      });

    expect(start.status).toBe(400);
    expect(start.body.code).toBe('AI_ORDERING_EVAL_MODEL_UNAVAILABLE');
    expect(mocks.runs()).toEqual([]);
  });

  it('marks runs cut off by a restart as interrupted, keeping unstarted goals pending', async () => {
    useModels(fakeRuntime([]), scriptedGuest([{ hang: true }]).model);

    await request(app)
      .post(BASE)
      .set('Authorization', admin())
      .send({
        storeId: AI_ORDERING_STORE_FIXTURE.id,
        goals: [riceGoal({ id: 'goal-1' }), riceGoal({ id: 'goal-2' })],
      });
    await vi.waitFor(() => {
      expect(mocks.conversations()[0]?.status).toBe('running');
    });

    await expect(aiOrderingEvalRunService.interruptActive()).resolves.toBe(1);

    expect(mocks.runs()[0]?.status).toBe('interrupted');
    expect(mocks.conversations().map((c) => c.status)).toEqual([
      'interrupted',
      'pending',
    ]);
  });

  it('answers 404 for a conversation outside the run', async () => {
    const response = await request(app)
      .get(`${BASE}/eval-run-x/conversations/eval-conversation-x`)
      .set('Authorization', admin());

    expect(response.status).toBe(404);
    expect(response.body.code).toBe('AI_ORDERING_EVAL_CONVERSATION_NOT_FOUND');
  });

  describe('listing models', () => {
    const MODELS = '/api/v1/admin/ai-ordering/eval-models';
    const gemini = { provider: 'gemini', model: 'gemini-3.5-flash-lite' };
    const gptOss = { provider: 'bedrock-mantle', model: 'openai.gpt-oss-20b' };
    const gptOssLarge = {
      provider: 'bedrock-mantle',
      model: 'openai.gpt-oss-120b',
    };
    const serverEnv = { ...env };

    // Every value set here: a developer's `.env` must not decide the outcome.
    beforeEach(() => {
      Object.assign(env, {
        GEMINI_API_KEY: 'test-gemini-key',
        BEDROCK_MANTLE_API_KEY: undefined,
        BEDROCK_REGION: undefined,
        AI_ORDERING_PROVIDER: gemini.provider,
        AI_ORDERING_MODEL: gemini.model,
        AI_ORDERING_VERSION_ID: AI_ORDERING_V1_2026_09_30.versionId,
      });
      vi.stubEnv('AI_ORDERING_SIM_PROVIDER', '');
      vi.stubEnv('AI_ORDERING_SIM_MODEL', '');
    });

    afterEach(() => {
      Object.assign(env, serverEnv);
      vi.unstubAllEnvs();
    });

    const configureBedrock = () =>
      Object.assign(env, {
        BEDROCK_MANTLE_API_KEY: 'test-bedrock-key',
        BEDROCK_REGION: 'test-region',
      });

    async function listModels() {
      const response = await request(app)
        .get(MODELS)
        .set('Authorization', admin());

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body;
    }

    it('refuses anyone who is not a platform super admin', async () => {
      const anonymous = await request(app).get(MODELS);
      const merchant = await request(app)
        .get(MODELS)
        .set('Authorization', token('user-merchant', false));

      expect(anonymous.status).toBe(401);
      expect(merchant.status).toBe(403);
    });

    it('leaves out models whose route is not configured', async () => {
      await expect(listModels()).resolves.toEqual({
        status: 'success',
        data: {
          models: [gemini],
          defaults: { assistant: gemini, simulator: gemini },
        },
      });
    });

    it('lists every model whose route is configured', async () => {
      configureBedrock();

      const { data } = await listModels();

      expect(data.models).toEqual([gemini, gptOss, gptOssLarge]);
    });

    it("adds the server's own default models once each", async () => {
      configureBedrock();
      env.AI_ORDERING_MODEL = 'server-assistant-model';
      vi.stubEnv('AI_ORDERING_SIM_PROVIDER', gptOss.provider);
      vi.stubEnv('AI_ORDERING_SIM_MODEL', gptOss.model);

      const { data } = await listModels();
      const assistant = {
        provider: 'gemini',
        model: 'server-assistant-model',
      };

      expect(data.models).toEqual([gemini, gptOss, gptOssLarge, assistant]);
      expect(data.defaults).toEqual({ assistant, simulator: gptOss });
    });

    it("has the simulator follow the assistant's default", async () => {
      configureBedrock();
      Object.assign(env, {
        AI_ORDERING_PROVIDER: gptOss.provider,
        AI_ORDERING_MODEL: gptOss.model,
      });

      const { data } = await listModels();

      expect(data.defaults).toEqual({ assistant: gptOss, simulator: gptOss });
    });

    it('has no default assistant without a released version', async () => {
      env.AI_ORDERING_VERSION_ID = undefined;

      const { data } = await listModels();

      expect(data.models).toEqual([gemini]);
      expect(data.defaults).toEqual({ assistant: null, simulator: gemini });
    });

    it('has no defaults when their route is not configured', async () => {
      env.GEMINI_API_KEY = undefined;

      const { data } = await listModels();

      expect(data).toEqual({
        models: [],
        defaults: { assistant: null, simulator: null },
      });
    });
  });

  describe('generating goals', () => {
    const storeId = AI_ORDERING_STORE_FIXTURE.id;

    /** The fixture menu with everything back in stock. */
    const inStockMenu = {
      ...AI_ORDERING_MENU_FIXTURE,
      groups: AI_ORDERING_MENU_FIXTURE.groups.map((group) => ({
        ...group,
        products: group.products.map((product) => ({
          ...product,
          isSoldOut: false,
        })),
      })),
      modifiers: AI_ORDERING_MENU_FIXTURE.modifiers.map((modifier) => ({
        ...modifier,
        options: modifier.options.map((option) => ({
          ...option,
          isSoldOut: false,
        })),
      })),
    };

    function useMenu(menu: PublicMenuDto) {
      vi.spyOn(aiOrderingEvalService, 'loadStoreSnapshot').mockResolvedValue({
        store: AI_ORDERING_STORE_FIXTURE,
        menu,
        products: AI_ORDERING_PRODUCT_FIXTURE,
        modifiers: AI_ORDERING_MODIFIER_FIXTURE,
      });
    }

    const generate = (body: Record<string, unknown> = {}) =>
      request(app)
        .post(GOALS)
        .set('Authorization', admin())
        .send({ storeId, ...body });

    async function generatedGoals(
      body: Record<string, unknown> = {},
    ): Promise<AiOrderingEvalGoal[]> {
      const response = await generate(body);

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body.data.goals;
    }

    const soldOutGoals = (goals: AiOrderingEvalGoal[]) =>
      goals.filter((candidate) => candidate.endType === 'sold_out');

    const lineCount = (goals: AiOrderingEvalGoal[]) =>
      goals.reduce(
        (sum, candidate) =>
          sum +
          Math.max(
            0,
            ...candidate.steps.map((step) => step.expectedCart?.length ?? 0),
          ),
        0,
      );

    it('returns goals the start endpoint accepts as they are', async () => {
      // The guest hangs, so the started run is there to cancel.
      useModels(fakeRuntime([]), scriptedGuest([{ hang: true }]).model);
      const goals = await generatedGoals({ count: 100 });

      expect(goals).toHaveLength(100);
      expect(new Set(goals.map((candidate) => candidate.id)).size).toBe(100);

      const start = await request(app)
        .post(BASE)
        .set('Authorization', admin())
        .send({ storeId, goals });

      expect(start.status, JSON.stringify(start.body)).toBe(202);
      expect(mocks.runs()[0]?.goals).toEqual(goals);

      await vi.waitFor(() => {
        expect(mocks.conversations()[0]?.status).toBe('running');
      });
      await request(app)
        .post(`${BASE}/${start.body.data.run.id}/cancel`)
        .set('Authorization', admin());
      await vi.waitFor(() => {
        expect(mocks.conversations()[0]?.status).toBe('cancelled');
      });
    });

    it('returns the coverage and the menu with the goals', async () => {
      const response = await generate({ count: 10 });

      expect(response.body.data.coverage).toMatchObject({
        sampled: 10,
        skipped: 0,
      });
      expect(response.body.data.menu).toEqual(AI_ORDERING_MENU_FIXTURE);
    });

    it('draws 20 goals unless a count is given', async () => {
      await expect(generatedGoals()).resolves.toHaveLength(20);
      await expect(generatedGoals({ count: 7 })).resolves.toHaveLength(7);
    });

    it.each([
      { count: 0 },
      { count: 101 },
      { count: 1.5 },
      { includeSoldOut: 'no' },
      { storeId: '' },
    ])('refuses %o', async (body) => {
      const response = await generate(body);

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
    });

    it('draws sold-out goals by default, as evenly as any other rule', async () => {
      // Nine rules are tested: two orders and seven instructions.
      const goals = await generatedGoals({ count: 99 });

      expect(soldOutGoals(goals)).toHaveLength(11);
    });

    it('never draws a sold-out goal when they are left out', async () => {
      const goals = await generatedGoals({
        includeSoldOut: false,
        count: 100,
      });

      expect(goals).toHaveLength(100);
      expect(soldOutGoals(goals)).toEqual([]);
    });

    it('returns the full count when nothing is sold out', async () => {
      useMenu(inStockMenu);

      const goals = await generatedGoals({ includeSoldOut: true, count: 100 });

      expect(goals).toHaveLength(100);
      expect(soldOutGoals(goals)).toEqual([]);
    });

    it('draws bigger orders from the order size rules', async () => {
      const small = await generatedGoals({ count: 100, groupIds: [] });
      const large = await generatedGoals({
        count: 100,
        groupIds: ['order_size'],
      });

      expect(lineCount(large)).toBeGreaterThan(lineCount(small));
    });

    it('draws another batch on every call', async () => {
      const first = await generatedGoals();
      const second = await generatedGoals();

      expect(second.map((candidate) => candidate.seed)).not.toEqual(
        first.map((candidate) => candidate.seed),
      );
    });

    it('draws the same batch again from the same seed', async () => {
      const service = createAiOrderingEvalService({
        findStore: async () => AI_ORDERING_STORE_FIXTURE,
        getPublicMenu: async () => AI_ORDERING_MENU_FIXTURE,
        listProducts: async () => AI_ORDERING_PRODUCT_FIXTURE,
        listModifiers: async () => AI_ORDERING_MODIFIER_FIXTURE,
        newSeed: () => 7,
      });
      const request = {
        storeId,
        includeSoldOut: true,
        count: 5,
      } as const;

      await expect(service.generateStoreGoals(request)).resolves.toEqual(
        await service.generateStoreGoals(request),
      );
    });

    it('returns no goals for a menu that yields none', async () => {
      useMenu({ ...AI_ORDERING_MENU_FIXTURE, groups: [], modifiers: [] });

      const response = await generate({ count: 5 });

      expect(response.status).toBe(200);
      expect(response.body.data.goals).toEqual([]);
      expect(response.body.data.coverage).toMatchObject({
        sampled: 0,
        skipped: 5,
      });
    });

    it('stores no run and calls no model', async () => {
      const resolveModels = vi.spyOn(aiOrderingEvalService, 'resolveModels');

      await generatedGoals();

      expect(mocks.runs()).toEqual([]);
      expect(mocks.conversations()).toEqual([]);
      expect(resolveModels).not.toHaveBeenCalled();
    });

    it('answers 404 for a store that does not exist', async () => {
      vi.restoreAllMocks();
      vi.spyOn(storeRepository, 'findById').mockResolvedValue(null);

      const response = await generate();

      expect(response.status).toBe(404);
      expect(response.body.code).toBe('STORE_NOT_FOUND');
    });

    it('refuses anyone who is not a platform super admin', async () => {
      const response = await request(app)
        .post(GOALS)
        .set('Authorization', token('user-merchant', false))
        .send({ storeId });

      expect(response.status).toBe(403);
    });
  });
});

describe('admin AI ordering eval grading API', () => {
  const RUN = 'eval-run-graded';
  const RUN_URL = `${BASE}/${RUN}`;
  const conversationUrl = (id: string) => `${RUN_URL}/conversations/${id}`;
  const at = new Date('2026-12-29T00:00:00.000Z');

  type Answer = string | 'hang' | Error;

  /** A grading model answering from `answers`, recording what it was sent. */
  function scriptedGrader(answers: Answer[]) {
    const prompts: string[][] = [];
    const model: AiOrderingTextModel = {
      async invoke(messages) {
        const answer = answers[prompts.length]!;
        prompts.push(messages.map((message) => String(message.content)));

        if (answer === 'hang') return new Promise(() => undefined);
        if (answer instanceof Error) throw answer;

        return {
          content: answer,
          usage: { inputTokens: 1000, outputTokens: 100 },
        };
      },
    };

    mocks.createGradingModel.mockReturnValue(model);
    return prompts;
  }

  const misleading = (
    level: 'small' | 'medium' | 'large',
    who: 'assistant' | 'guest' = 'assistant',
    subject = '價格',
  ) => ({
    type: 'misleading_statement',
    level,
    who,
    firstTurn: 1,
    lastTurn: 1,
    subject,
    reason: '說錯價格',
  });

  /** The guest grader's answer. */
  const guest = (guestValid = true, ...reasons: string[]) =>
    JSON.stringify({
      guestCausedMismatch: !guestValid,
      guestIssues: reasons.map((reason) => ({
        type: 'missed',
        step: 1,
        reason,
      })),
    });

  /** One of those issues as it is kept and read. */
  const guestIssue = (reason: string) => ({
    type: 'missed',
    step: 1,
    stepKind: 'order',
    reason,
  });

  /**
   * The assistant grader's answer: it names a kind in `kind`, not in
   * `subject`, and no side.
   */
  const graded = (problems: ReturnType<typeof misleading>[] = []) =>
    JSON.stringify({
      problems: problems.map(({ subject, who: _who, ...problem }) => ({
        ...problem,
        product: null,
        kind: subject,
      })),
    });

  function seed(
    conversations: Partial<AiOrderingEvalConversationEntity>[] = [{}, {}],
    status: AiOrderingEvalRunEntity['status'] = 'finished',
  ) {
    mocks.runs().push({
      id: RUN,
      organizationId: AI_ORDERING_STORE_FIXTURE.organizationId,
      storeId: AI_ORDERING_STORE_FIXTURE.id,
      status,
      versionId: AI_ORDERING_V1_2026_09_30.versionId,
      models: {
        assistant: { provider: 'gemini', model: 'test-model' },
        simulator: { provider: 'gemini', model: 'guest-model' },
      },
      goals: conversations.map(() => riceGoal()),
      menu: AI_ORDERING_MENU_FIXTURE,
      promptPreludes: [],
      createdByUserId: 'user-super-admin',
      createdAt: at,
      updatedAt: at,
    });
    conversations.forEach((overrides, index) => {
      mocks.conversations().push({
        id: `c${index + 1}`,
        runId: RUN,
        index,
        goal: riceGoal(),
        status: 'finished',
        stopReason: 'done',
        turns: [
          {
            turnNumber: 1,
            events: [
              {
                type: 'assistant',
                message: '一碗白飯',
                response: { type: 'message', reply: '好的' },
                durationMs: 1,
              },
            ],
            cartAfter: [],
          },
        ],
        invalidOutputs: [],
        assistantRuns: 1,
        finalOwnCart: [],
        createdAt: at,
        updatedAt: at,
        ...overrides,
      });
    });
  }

  const post = () =>
    request(app).post(`${RUN_URL}/grading`).set('Authorization', admin());
  const readRun = async () =>
    (await request(app).get(RUN_URL).set('Authorization', admin())).body.data
      .run;
  const readConversation = async (id: string) =>
    (await request(app).get(conversationUrl(id)).set('Authorization', admin()))
      .body.data.conversation;
  const save = (id: string, body: object) =>
    request(app)
      .put(`${conversationUrl(id)}/grading`)
      .set('Authorization', admin())
      .send(body);

  async function grade() {
    const response = await post();

    expect(response.status, JSON.stringify(response.body)).toBe(202);
    await vi.waitFor(() => {
      expect(mocks.runs()[0]?.grading?.status).toBe('finished');
    });
    return readRun();
  }

  beforeEach(() => {
    mocks.reset();
    mocks.createGradingModel.mockReset();
    mocks.addUser({
      id: 'user-super-admin',
      isSuperAdmin: true,
      status: 'active',
      tokenVersion: 1,
    });
    mocks.addUser({
      id: 'user-merchant',
      isSuperAdmin: false,
      status: 'active',
      tokenVersion: 1,
    });
    mocks.findStores.mockResolvedValue([AI_ORDERING_STORE_FIXTURE]);
  });

  it('grades each finished conversation and works out the scores', async () => {
    seed([
      {},
      {},
      { status: 'cancelled', stopReason: 'cancelled' },
      { stopReason: 'assistant_error' },
      {},
    ]);
    const prompts = scriptedGrader([
      guest(),
      // A repeat of one kind counts once, at its worst.
      graded([misleading('small'), misleading('large')]),
      // An invalid guest: the assistant is graded all the same.
      guest(false, '第 1 步沒有做。'),
      graded([misleading('medium')]),
      // Each grader unreadable twice: asked once more, then recorded as failed.
      'not json',
      'not json',
      'not json',
      'not json',
    ]);

    const run = await grade();

    expect(prompts).toHaveLength(8);
    expect(prompts[5]).toEqual(prompts[4]);
    expect(prompts[7]).toEqual(prompts[6]);
    // Each grader's first message is the same for the whole run.
    expect(prompts[2]![0]).toBe(prompts[0]![0]);
    expect(prompts[1]![0]).not.toBe(prompts[0]![0]);
    expect(prompts[0]![0]).not.toContain('## 菜單');
    expect(prompts[1]![0]).toContain('## 菜單');
    expect(prompts[0]![1]).toContain('## 顧客的目標');
    expect(prompts[1]![1]).not.toContain('## 顧客的目標');
    expect(run.grading).toMatchObject({
      status: 'finished',
      total: 3,
      done: 3,
      failed: 1,
      averageScore: 86,
      changedCount: 0,
      notComparable: false,
      graderVersions: ['grader-v1'],
      model: { provider: 'bedrock-mantle', model: 'openai.gpt-oss-120b' },
      usage: { calls: 8, inputTokens: 8000, outputTokens: 800 },
    });
    expect(run.grading.usage.costUsd).toBeCloseTo(0.00168, 6);
    expect(run.usage).toBeUndefined();
    expect(
      run.conversations.map((c: { grading: object }) => c.grading),
    ).toMatchObject([
      { status: 'graded', score: 80, guestValid: true },
      { status: 'graded', score: 92, guestValid: false },
      { status: 'skipped' },
      { status: 'skipped' },
      { status: 'failed', error: expect.stringContaining('SyntaxError') },
    ]);

    const first = await readConversation('c1');

    expect(
      first.grading.problems.map((p: { points: number }) => p.points),
    ).toEqual([0, 20]);
    expect(first.grading.modelResult).toMatchObject({
      score: 80,
      comparable: true,
      graderVersion: 'grader-v1',
      usage: { calls: 2, inputTokens: 2000, outputTokens: 200 },
    });
    expect(first.grading.problems.map((p: { who: string }) => p.who)).toEqual([
      'assistant',
      'assistant',
    ]);
    expect((await readConversation('c2')).grading).toMatchObject({
      guestIssues: [guestIssue('第 1 步沒有做。')],
      score: 92,
      problems: [{ who: 'assistant', points: 8 }],
    });
    expect((await readConversation('c1')).gradingTranscript).toMatchObject({
      guest: { answers: [guest()] },
      assistant: { answers: [expect.stringContaining('misleading')] },
    });
    expect((await readConversation('c5')).gradingTranscript).toMatchObject({
      guest: { answers: ['not json', 'not json'] },
      assistant: { answers: ['not json', 'not json'] },
    });
    expect(mocks.conversations()[0]?.grading?.latest?.standard).toEqual(
      AI_ORDERING_EVAL_PROBLEM_TYPES,
    );
  });

  it('keeps the admin result through grading again, and counts agreement', async () => {
    seed();
    scriptedGrader([
      guest(),
      graded([misleading('small')]),
      guest(),
      graded([misleading('small')]),
      guest(),
      graded([misleading('large')]),
      guest(),
      graded([]),
    ]);
    await grade();

    // c1: the admin says large; c2: the admin says there is nothing.
    const first = await save('c1', {
      guestValid: true,
      problems: [misleading('large', 'assistant', '另一個名稱')],
    });
    await save('c2', { guestValid: true, problems: [] });

    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data.conversation.grading).toMatchObject({
      changed: true,
      score: 80,
      modelResult: { score: 97 },
    });
    expect((await readRun()).grading).toMatchObject({
      changedCount: 2,
      agreement: { now: { agreed: 0, compared: 2 } },
      averageScore: 90,
    });

    const run = await grade();

    expect(run.grading.agreement).toEqual({
      now: { agreed: 2, compared: 2 },
      last: { agreed: 0, compared: 2 },
    });
    expect((await readConversation('c1')).grading).toMatchObject({
      changed: true,
      problems: [expect.objectContaining({ subject: '另一個名稱' })],
    });

    const back = await request(app)
      .delete(`${conversationUrl('c2')}/grading`)
      .set('Authorization', admin());

    expect(back.body.data.conversation.grading).toMatchObject({
      changed: false,
      score: 100,
    });
  });

  it('asks again for an unreadable answer and sums the usage', async () => {
    seed([{}]);
    // A real answer's extra opening brace is read without a second call.
    const prompts = scriptedGrader([
      'not json',
      `{\n${guest()}`,
      'not json',
      '{\n{"problems": []}',
    ]);

    const run = await grade();

    expect(prompts).toHaveLength(4);
    expect(run.grading).toMatchObject({
      failed: 0,
      averageScore: 100,
      usage: {
        calls: 4,
        callsWithoutUsage: 0,
        inputTokens: 4000,
        outputTokens: 400,
      },
    });
    expect(mocks.conversations()[0]?.grading?.latest).toMatchObject({
      calls: 4,
      usage: { inputTokens: 4000, outputTokens: 400 },
    });
  });

  it('does not ask again when the call itself fails', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      new Error('no quota'),
      new Error('no quota'),
    ]);

    const run = await grade();

    expect(prompts).toHaveLength(2);
    expect(run.grading).toMatchObject({
      failed: 1,
      usage: { calls: 2, callsWithoutUsage: 2 },
    });
  });

  it('keeps the earlier result when grading again fails', async () => {
    seed([{}]);
    scriptedGrader([
      guest(),
      graded([misleading('medium')]),
      new Error('no quota'),
      new Error('no quota'),
    ]);
    await grade();

    const run = await grade();

    expect(run.grading).toMatchObject({ failed: 1, averageScore: 92 });
    expect(run.conversations[0].grading).toMatchObject({
      status: 'graded',
      score: 92,
      error: 'Error: no quota',
    });
  });

  it('keeps a guest result when the assistant grader fails', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      guest(),
      new Error('no quota'),
      graded([misleading('medium')]),
    ]);

    const failed = await grade();

    expect(failed.grading).toMatchObject({
      failed: 1,
      usage: { calls: 2, callsWithoutUsage: 1, inputTokens: 1000 },
    });
    expect(failed.conversations[0].grading).toMatchObject({
      status: 'failed',
    });
    expect(await readConversation('c1')).not.toHaveProperty('gradingKeptGuest');

    const run = await grade();

    // Only the assistant grader is asked again.
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toEqual(prompts[1]);
    expect(run.grading).toMatchObject({
      failed: 0,
      averageScore: 92,
      usage: { calls: 1, inputTokens: 1000 },
    });
    expect(mocks.conversations()[0]).not.toHaveProperty('gradingKeptGuest');
    // The kept guest call is still the conversation's.
    expect(mocks.conversations()[0]?.grading?.latest).toMatchObject({
      calls: 2,
      usage: { inputTokens: 2000, outputTokens: 200 },
    });
    expect((await readConversation('c1')).gradingTranscript).toMatchObject({
      guest: { answers: [guest()] },
      assistant: { answers: [expect.stringContaining('misleading')] },
    });
  });

  it('keeps an invalid guest result when the assistant grader fails', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      guest(false, '第 1 步沒有做。'),
      new Error('no quota'),
      graded([misleading('medium')]),
    ]);
    await grade();

    await grade();

    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toEqual(prompts[1]);
    expect((await readConversation('c1')).grading).toMatchObject({
      guestValid: false,
      guestIssues: [guestIssue('第 1 步沒有做。')],
      score: 92,
    });
  });

  it('asks the guest grader again when its input changed', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      guest(),
      new Error('no quota'),
      guest(false, '第 1 步沒有做。'),
      graded(),
    ]);
    await grade();
    mocks.conversations()[0]!.turns = [
      { turnNumber: 1, events: [], cartAfter: [] },
    ];

    await grade();

    expect(prompts).toHaveLength(4);
    expect(prompts[2]![0]).toBe(prompts[0]![0]);
    expect(mocks.conversations()[0]).not.toHaveProperty('gradingKeptGuest');
  });

  it('grades the assistant when the guest grader fails', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      new Error('no quota'),
      graded([misleading('medium')]),
      guest(false, '多點了。'),
    ]);

    const run = await grade();

    expect(run.grading).toMatchObject({ failed: 0, averageScore: 92 });
    expect(run.conversations[0].grading).toMatchObject({
      status: 'graded',
      score: 92,
    });
    expect(run.conversations[0].grading).not.toHaveProperty('guestValid');
    const first = await readConversation('c1');
    expect(first.grading).not.toHaveProperty('guestIssues');
    expect(first.grading.modelResult).not.toHaveProperty('guestValid');
    expect(first).not.toHaveProperty('gradingKeptAssistant');

    const again = await grade();

    // Only the guest grader is asked again.
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toEqual(prompts[0]);
    expect(again.grading).toMatchObject({
      averageScore: 92,
      usage: { calls: 1 },
    });
    expect((await readConversation('c1')).grading).toMatchObject({
      guestValid: false,
      guestIssues: [guestIssue('多點了。')],
      score: 92,
    });
    expect((await readConversation('c1')).gradingTranscript).toMatchObject({
      guest: { answers: [guest(false, '多點了。')] },
      assistant: { answers: [expect.stringContaining('misleading')] },
    });
    const stored = mocks.conversations()[0];
    expect(stored).not.toHaveProperty('gradingKeptAssistant');
    // The kept assistant call is still the conversation's, and finishing a
    // result is not a new one to compare with.
    expect(stored?.grading?.latest).toMatchObject({
      calls: 2,
      usage: { inputTokens: 2000 },
    });
    expect(stored?.grading).not.toHaveProperty('previous');
  });

  it('keeps the assistant result while the guest grader keeps failing', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      new Error('no quota'),
      graded([misleading('medium')]),
      new Error('no quota'),
      guest(),
    ]);
    await grade();
    await grade();

    await grade();

    expect(prompts).toHaveLength(4);
    expect((await readConversation('c1')).grading).toMatchObject({
      guestValid: true,
      score: 92,
    });
  });

  it('takes an admin result that says nothing of the guest as is', async () => {
    seed([{}]);
    scriptedGrader([new Error('no quota'), graded(), guest(false, '多點了。')]);
    await grade();

    const saved = await save('c1', { problems: [] });

    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(mocks.conversations()[0]?.grading?.admin).not.toHaveProperty(
      'guestValid',
    );
    expect((await readConversation('c1')).grading).not.toHaveProperty(
      'guestValid',
    );

    await grade();

    // What the admin did not say, the model's latest result does.
    expect((await readConversation('c1')).grading).toMatchObject({
      guestValid: false,
      changed: true,
    });
    expect((await readRun()).conversations[0].grading).toMatchObject({
      guestValid: false,
    });
  });

  it('reads and scores a result and transcript stored before the split', async () => {
    seed([
      {
        grading: {
          latest: {
            guestValid: true,
            problems: [misleading('large'), misleading('large', 'guest')],
            model: AI_ORDERING_EVAL_GRADING_MODEL,
            standard: AI_ORDERING_EVAL_PROBLEM_TYPES,
            usage: { inputTokens: 10, outputTokens: 1 },
            gradedAt: at,
          },
        },
        gradingTranscript: {
          instructions: '舊指示',
          input: '舊輸入',
          answers: ['舊回覆'],
          at,
        },
      },
    ]);

    const conversation = await readConversation('c1');

    expect(conversation.grading).toMatchObject({
      score: 80,
      modelResult: {
        comparable: false,
        usage: { calls: 1, inputTokens: 10 },
      },
    });
    expect((await readRun()).grading.notComparable).toBe(true);
    expect(conversation.grading.problems).toMatchObject([
      { who: 'assistant', points: 20 },
      { who: 'guest', points: 0 },
    ]);
    expect(conversation.gradingTranscript).toEqual({
      instructions: '舊指示',
      input: '舊輸入',
      answers: ['舊回覆'],
      at: at.toISOString(),
    });
  });

  it.each([
    ['another grader version', 'grader-v0'],
    ['no grader version', undefined],
  ])('does not compare a result with %s', async (_name, graderVersion) => {
    seed([
      {
        grading: {
          latest: {
            guestValid: true,
            problems: [],
            model: AI_ORDERING_EVAL_GRADING_MODEL,
            standard: AI_ORDERING_EVAL_PROBLEM_TYPES,
            splitGraders: true,
            ...(graderVersion ? { graderVersion } : {}),
            gradedAt: at,
          },
        },
      },
    ]);

    const { grading } = await readConversation('c1');
    const run = await readRun();

    expect(grading.modelResult.comparable).toBe(false);
    expect(grading.modelResult.graderVersion).toBe(graderVersion);
    expect(run.grading.notComparable).toBe(true);
    expect(run.grading.graderVersions).toEqual([graderVersion ?? null]);
    // A run stored before the guest had a version reads without one.
    expect(run).not.toHaveProperty('guestVersion');
  });

  it('asks again for a result kept from another grader version', async () => {
    seed([{}]);
    const prompts = scriptedGrader([
      new Error('no quota'),
      graded(),
      guest(),
      graded(),
    ]);
    await grade();
    const kept = mocks.conversations()[0]!.gradingKeptAssistant!;
    expect(kept.graderVersion).toBe('grader-v1');
    delete kept.graderVersion;

    await grade();

    expect(prompts).toHaveLength(4);
    expect(mocks.conversations()[0]?.grading?.latest?.graderVersion).toBe(
      'grader-v1',
    );
  });

  it('still reads the one reason of a result stored before issues', async () => {
    seed([
      {
        grading: {
          latest: {
            guestValid: false,
            guestReason: '舊理由',
            problems: [],
            model: AI_ORDERING_EVAL_GRADING_MODEL,
            standard: AI_ORDERING_EVAL_PROBLEM_TYPES,
            gradedAt: at,
          },
        },
      },
    ]);

    const { grading } = await readConversation('c1');

    expect(grading).toMatchObject({
      guestReason: '舊理由',
      modelResult: { guestReason: '舊理由' },
    });
    expect(grading).not.toHaveProperty('guestIssues');
  });

  it('refuses a second start, and a restart does not leave it running', async () => {
    seed([{}]);
    scriptedGrader(['hang', guest(), graded()]);
    expect((await post()).status).toBe(202);

    const second = await post();

    expect(second.status).toBe(409);
    expect(second.body.code).toBe('AI_ORDERING_EVAL_GRADING_ACTIVE');

    await expect(aiOrderingEvalGradingService.interruptActive()).resolves.toBe(
      1,
    );
    expect((await readRun()).grading.status).toBe('interrupted');
    expect((await post()).status).toBe(202);
  });

  it('refuses a run not ended, an unconfigured model and a merchant', async () => {
    seed([{}], 'running');

    expect((await post()).body.code).toBe('AI_ORDERING_EVAL_RUN_NOT_ENDED');

    mocks.runs()[0]!.status = 'finished';
    mocks.createGradingModel.mockReturnValue(null);
    const unconfigured = await post();

    expect(unconfigured.status).toBe(400);
    expect(unconfigured.body.code).toBe('AI_ORDERING_EVAL_MODEL_UNAVAILABLE');

    const merchant = await request(app)
      .post(`${RUN_URL}/grading`)
      .set('Authorization', token('user-merchant', false));

    expect(merchant.status).toBe(403);
  });

  it('refuses an admin result that does not fit', async () => {
    seed([{}, { status: 'failed', stopReason: 'error' }]);

    const noLevel = await save('c1', {
      guestValid: true,
      problems: [{ ...misleading('small'), level: undefined }],
    });
    const unfinished = await save('c2', { guestValid: true, problems: [] });

    expect(noLevel.status).toBe(400);
    expect(noLevel.body.code).toBe('AI_ORDERING_EVAL_GRADE_INVALID');
    expect(unfinished.status).toBe(409);
    expect(unfinished.body.code).toBe(
      'AI_ORDERING_EVAL_CONVERSATION_NOT_GRADEABLE',
    );
  });
});
