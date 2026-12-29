import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createEvalRunDetailRuntime } from '@/features/admin/aiOrderingEval/runs/detail/runtime';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';

import { createAiOrderingEvalRunDetailPageCommands } from './aiOrderingEvalRunDetailPage.commands';

import type { EvalRunDetail } from '@/models/aiOrderingEval';

vi.mock('@/services/adminAiOrderingEval.service', () => ({
  adminAiOrderingEvalService: {
    getRun: vi.fn(),
    cancelRun: vi.fn(),
    rerunRun: vi.fn(),
    startGrading: vi.fn(),
  },
}));

const service = vi.mocked(adminAiOrderingEvalService);
const runOf = (id: string) => ({ id }) as EvalRunDetail;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function setup() {
  const { actions, store } = createEvalRunDetailRuntime();

  return {
    commands: createAiOrderingEvalRunDetailPageCommands(actions),
    store,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  service.getRun.mockImplementation(async (id) => runOf(id));
});

describe('the run detail page commands', () => {
  it('reads the run again after cancelling it', async () => {
    const { commands } = setup();
    await commands.loadRun('a');

    await commands.cancelRun('a', () => true);

    expect(service.getRun).toHaveBeenCalledTimes(2);
  });

  it('reads the run again after starting a grading', async () => {
    const { commands } = setup();
    await commands.loadRun('a');

    const result = await commands.startGrading('a', () => true);

    expect(result).toMatchObject({ status: 'started' });
    expect(service.startGrading).toHaveBeenCalledWith('a');
    expect(service.getRun).toHaveBeenCalledTimes(2);
  });

  it('shows the started grading when the read after it fails', async () => {
    const { commands, store } = setup();
    await commands.loadRun('a');
    service.startGrading.mockResolvedValue({
      status: 'running',
    } as EvalRunDetail['grading']);
    service.getRun.mockRejectedValue(new Error('offline'));

    await commands.startGrading('a', () => true);

    expect(store.getState().run?.grading.status).toBe('running');
  });

  it('leaves the run now shown alone when a cancel answers late', async () => {
    const { commands, store } = setup();
    const cancel = deferred<EvalRunDetail>();
    const other = deferred<EvalRunDetail>();
    service.cancelRun.mockReturnValue(cancel.promise);
    await commands.loadRun('a');
    let shown = 'a';

    const cancelling = commands.cancelRun('a', () => shown === 'a');
    service.getRun.mockReturnValueOnce(other.promise);
    shown = 'b';
    const loading = commands.loadRun('b');
    cancel.resolve(runOf('a'));
    await cancelling;
    other.resolve(runOf('b'));
    await loading;

    expect(store.getState()).toMatchObject({
      run: { id: 'b' },
      isLoading: false,
    });
  });
});
