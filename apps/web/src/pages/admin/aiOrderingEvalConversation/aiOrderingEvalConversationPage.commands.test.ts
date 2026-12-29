import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createEvalConversationDetailRuntime } from '@/features/admin/aiOrderingEval/conversations/detail/runtime';
import { adminAiOrderingEvalService } from '@/services/adminAiOrderingEval.service';

import { createAiOrderingEvalConversationPageCommands } from './aiOrderingEvalConversationPage.commands';

import type {
  EvalConversationDetail,
  EvalRunDetail,
} from '@/models/aiOrderingEval';

vi.mock('@/services/adminAiOrderingEval.service', () => ({
  adminAiOrderingEvalService: {
    getRun: vi.fn(),
    getConversation: vi.fn(),
    saveGrade: vi.fn(),
    clearGrade: vi.fn(),
  },
}));

const service = vi.mocked(adminAiOrderingEvalService);
const conversationOf = (id: string, score = 100) =>
  ({ id, grading: { score } }) as EvalConversationDetail;

async function setup() {
  const { actions, store } = createEvalConversationDetailRuntime();
  const commands = createAiOrderingEvalConversationPageCommands(actions);
  await commands.loadConversation('run', 'a');

  return { commands, store };
}

beforeEach(() => {
  vi.resetAllMocks();
  service.getRun.mockResolvedValue({ id: 'run' } as EvalRunDetail);
  service.getConversation.mockResolvedValue(conversationOf('a'));
});

describe('the eval conversation page commands', () => {
  it('shows what a saved result answers with', async () => {
    const { commands, store } = await setup();
    service.saveGrade.mockResolvedValue(conversationOf('a', 80));

    await commands.saveGrade('run', 'a', { guestValid: true, problems: [] });

    expect(store.getState().conversation?.grading.score).toBe(80);
  });

  it('does not show a save of a conversation no longer on screen', async () => {
    const { commands, store } = await setup();
    service.clearGrade.mockResolvedValue(conversationOf('b', 1));

    await commands.clearGrade('run', 'b');

    expect(store.getState().conversation?.id).toBe('a');
  });

  it('refuses turns out of order without calling the server', async () => {
    const { commands } = await setup();

    const result = await commands.saveGrade('run', 'a', {
      guestValid: true,
      problems: [
        {
          type: 'wording',
          level: 'small',
          who: 'assistant',
          firstTurn: 2,
          lastTurn: 1,
          reason: '',
        },
      ],
    });

    expect(result).toMatchObject({
      status: 'failed',
      reason: 'invalid',
      fieldErrors: { 'problems.0.lastTurn': expect.any(String) },
    });
    expect(service.saveGrade).not.toHaveBeenCalled();
  });
});
