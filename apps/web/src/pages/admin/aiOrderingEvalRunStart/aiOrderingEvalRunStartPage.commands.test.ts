import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createEvalStartRunRuntime } from '@/features/admin/aiOrderingEval/startRun/runtime';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';

import { createAiOrderingEvalRunStartPageCommands } from './aiOrderingEvalRunStartPage.commands';

import type { EvalGoalBatch, EvalRunSummary } from '@/models/aiOrderingEval';

vi.mock('@/services/adminAiOrderingEval.service', () => ({
  adminAiOrderingEvalService: {
    generateGoals: vi.fn(),
    startRun: vi.fn(),
    listModels: vi.fn(),
  },
}));

const service = vi.mocked(adminAiOrderingEvalService);
const request = { storeId: 'a', count: 20, includeSoldOut: true };
const model = { provider: 'gemini' as const, model: 'm' };
const batch: EvalGoalBatch = {
  storeId: 'a',
  goals: [
    {
      id: 'eval-001',
      source: 'sampled',
      seed: 1,
      locale: 'zh-TW',
      rules: [],
      knobs: {
        delivery: 'all_at_once',
        naming: 'exact',
        tone: 'polite',
        options: 'say_all',
      },
      endType: 'complete',
      steps: [{ kind: 'order', text: 'tea' }],
    },
  ],
  coverage: {} as EvalGoalBatch['coverage'],
  menu: {} as EvalGoalBatch['menu'],
};

function setup() {
  const { actions, store } = createEvalStartRunRuntime();

  return {
    commands: createAiOrderingEvalRunStartPageCommands(actions),
    store,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  service.generateGoals.mockResolvedValue(batch);
  service.startRun.mockResolvedValue({ id: 'run-1' } as EvalRunSummary);
});

describe('the start run page commands', () => {
  it('starts the batch’s goals against the store they were drawn for', async () => {
    const { commands, store } = setup();
    await commands.generateGoals(request);

    await expect(
      commands.startRun(
        store.getState().batch!,
        {
          assistant: model,
          simulator: model,
        },
        'talk',
      ),
    ).resolves.toEqual({ status: 'started', runId: 'run-1' });
    expect(service.startRun).toHaveBeenCalledWith({
      storeId: 'a',
      goals: batch.goals,
      models: { assistant: model, simulator: model },
      pickMode: 'talk',
    });
  });

  it('clears a drawn batch when a draw setting changes', async () => {
    const { commands, store } = setup();
    await commands.generateGoals(request);

    commands.discardBatch();

    expect(store.getState()).toMatchObject({ batch: null, isOutdated: true });
  });

  it('drops a batch that arrives after the settings changed', async () => {
    const { commands, store } = setup();
    let answer!: (value: EvalGoalBatch) => void;
    service.generateGoals.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );

    const generating = commands.generateGoals(request);
    commands.discardBatch();
    answer(batch);

    await expect(generating).resolves.toEqual({ status: 'stale' });
    expect(store.getState()).toMatchObject({
      batch: null,
      isGenerating: false,
      isOutdated: true,
    });
  });

  it('marks nothing outdated when there was no batch', () => {
    const { commands, store } = setup();

    commands.discardBatch();

    expect(store.getState().isOutdated).toBe(false);
  });

  it('puts a count out of range on the field, without a request', async () => {
    const { commands } = setup();

    await expect(
      commands.generateGoals({ ...request, count: 101 }),
    ).resolves.toMatchObject({
      status: 'failed',
      fieldErrors: { count: expect.any(String) },
    });
    expect(service.generateGoals).not.toHaveBeenCalled();
  });
});
