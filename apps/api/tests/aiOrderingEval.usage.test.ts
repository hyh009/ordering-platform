import { beforeEach, describe, expect, it, vi } from 'vitest';

const conversations = { aggregate: vi.fn(), findOne: vi.fn() };

vi.mock('@src/models/aiOrderingEval/mongo', () => ({
  AiOrderingEvalConversationMongoModel: conversations,
  AiOrderingEvalRunMongoModel: {},
}));

const { aiOrderingEvalConversationMongoRepository: repository } =
  await import('../src/repositories/aiOrderingEval/mongo.repository.js');
const { toAiOrderingEvalConversationDetailDto, toAiOrderingEvalRunDetailDto } =
  await import('../src/models/aiOrderingEval/mapper.js');
const { aiModelCostUsd } =
  await import('../src/modules/aiOrdering/evaluation/modelCost.js');

const totals = (
  inputTokens: number,
  outputTokens: number,
  calls = 1,
  callsWithoutUsage = 0,
) => ({ calls, callsWithoutUsage, inputTokens, outputTokens });

describe('aiModelCostUsd', () => {
  it('prices input and output per million tokens', () => {
    expect(
      aiModelCostUsd(
        'gemini/gemini-3.5-flash-lite',
        totals(1_000_000, 2_000_000),
      ),
    ).toBeCloseTo(5.3);
  });

  it.each(['gemini/unknown', 'toString', '__proto__'])(
    'does not know the cost of %s',
    (model) => {
      expect(aiModelCostUsd(model, totals(10, 10))).toBeNull();
    },
  );

  it('does not know the cost when no call reported usage', () => {
    expect(
      aiModelCostUsd('bedrock-mantle/openai.gpt-oss-20b', totals(0, 0, 2, 2)),
    ).toBeNull();
  });

  it('is nothing when there were no calls', () => {
    expect(
      aiModelCostUsd('bedrock-mantle/openai.gpt-oss-20b', totals(0, 0, 0)),
    ).toBe(0);
  });
});

const run = {
  id: 'run-1',
  organizationId: 'org-1',
  storeId: 'store-1',
  status: 'finished' as const,
  versionId: 'v1',
  models: {
    assistant: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
    simulator: { provider: 'gemini', model: 'unpriced' },
  },
  goals: [],
  menu: {} as never,
  promptPreludes: [],
  createdByUserId: 'user-1',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const goal = { id: 'goal-1', locale: 'zh-TW', seed: 1 } as never;

const summary = (
  id: string,
  status: 'pending' | 'finished' | 'cancelled',
  usage?: {
    simulator: ReturnType<typeof totals>;
    assistant?: ReturnType<typeof totals>;
  },
) => ({
  id,
  runId: run.id,
  index: 0,
  goal,
  status,
  assistantRuns: 0,
  turnCount: 0,
  finalOwnCart: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  ...(usage ? { usage } : {}),
});

const detailOf = (rows: ReturnType<typeof summary>[]) =>
  toAiOrderingEvalRunDetailDto(
    run,
    { counts: {} as never, stopReasonCounts: {} },
    rows.map((conversation) => ({ conversation, cartGrade: 'ungraded' })),
  );

describe('usage in the eval DTOs', () => {
  const usage = {
    assistant: totals(1_000_000, 0, 3, 1),
    simulator: totals(500, 50),
  };

  it('leaves usage out for conversations stored without it', () => {
    const detail = detailOf([summary('old', 'finished')]);

    expect(detail).not.toHaveProperty('usage');
    expect(detail.conversations[0]).not.toHaveProperty('usage');
  });

  it('sums the recorded conversations and counts the ones it could not', () => {
    const detail = detailOf([
      summary('a', 'finished', usage),
      summary('b', 'finished', usage),
      summary('old', 'finished'),
      summary('stopped', 'cancelled'),
      summary('waiting', 'pending'),
    ]);

    expect(detail.usage).toEqual({
      assistant: { ...totals(2_000_000, 0, 6, 2), costUsd: 0.6 },
      simulator: { ...totals(1000, 100, 2), costUsd: null },
      conversationsWithoutUsage: 2,
    });
  });

  it('prices a conversation the same in its row and on its own', () => {
    const row = detailOf([summary('a', 'finished', usage)]).conversations[0];
    const detail = toAiOrderingEvalConversationDetailDto(
      {
        ...summary('a', 'finished', usage),
        turns: [],
        invalidOutputs: [],
      },
      { cartGrade: 'ungraded', runModels: run.models },
    );

    expect(row?.usage?.assistant?.costUsd).toBeCloseTo(0.3);
    expect(detail.usage).toEqual(row?.usage);
  });
});

describe("a stored guest reply's notes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([
    ['with notes', { notes: ['asked for one more'] }],
    ['without, as older records are', {}],
  ])('reads back %s', async (_name, notes) => {
    const turns = [
      {
        turnNumber: 1,
        events: [
          {
            type: 'simulator' as const,
            raw: 'one tea',
            reply: { message: 'one tea', leaves: false, ...notes },
            attempts: 1,
            durationMs: 1,
          },
        ],
        cartAfter: [],
      },
    ];
    conversations.findOne.mockReturnValue({
      lean: async () => ({ ...summary('a', 'finished'), turns }),
    });

    const found = await repository.findById({
      runId: 'run-1',
      conversationId: 'a',
    });
    const detail = toAiOrderingEvalConversationDetailDto(found!, {
      cartGrade: 'ungraded',
      runModels: run.models,
    });

    expect(detail.turns).toEqual(turns);
  });
});

describe('the conversation repository and usage', () => {
  const usage = { simulator: totals(1, 2) };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('asks for it in the list read and keeps it', async () => {
    conversations.aggregate.mockResolvedValue([{ id: 'c', usage }]);

    const [row] = await repository.listByRun('run-1');

    expect(conversations.aggregate.mock.calls[0]?.[0]).toContainEqual({
      $project: expect.objectContaining({ usage: 1 }),
    });
    expect(row?.usage).toEqual(usage);
  });

  it('keeps it in the full read', async () => {
    conversations.findOne.mockReturnValue({
      lean: async () => ({ id: 'c', usage }),
    });

    const found = await repository.findById({
      runId: 'run-1',
      conversationId: 'c',
    });

    expect(found?.usage).toEqual(usage);
  });
});
