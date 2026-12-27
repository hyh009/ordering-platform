import { describe, expect, it } from 'vitest';

import { AI_ORDERING_MAX_TURNS_PER_CONVERSATION } from '../src/models/aiOrdering/model.js';
import { windowAiOrderingHistory } from '../src/modules/aiOrdering/history.js';
import {
  resolveAiOrderingPrompt,
  readAiOrderingLastProposalOutcome,
} from '../src/modules/aiOrdering/promptResolution.js';

import type {
  AiOrderingConversationEntity,
  AiOrderingTurnSnapshot,
} from '../src/models/aiOrdering/model.js';

const NOW = new Date('2026-09-30T00:00:00.000Z');

function turn(
  index: number,
  overrides: Partial<AiOrderingTurnSnapshot> = {},
): AiOrderingTurnSnapshot {
  return {
    id: `turn-${index}`,
    message: `訊息 ${index}`,
    versionId: 'v1-2026-09-30',
    versionFingerprint: 'test-fingerprint',
    provider: 'gemini',
    modelName: 'test-model',
    response: { type: 'message', reply: `回覆 ${index}` },
    quality: {
      repairAttempted: false,
      droppedOperationCount: 0,
      ownershipViolationCount: 0,
    },
    createdAt: NOW,
    ...overrides,
  };
}

function conversation(
  turns: AiOrderingTurnSnapshot[],
): AiOrderingConversationEntity {
  return {
    id: 'ai-conversation-1',
    organizationId: 'org-1',
    storeId: 'store-ai-eval',
    cartId: 'cart-ai-eval',
    participantId: 'participant-self',
    turns,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe('AI ordering history window', () => {
  it('sends nothing on a guest first turn', () => {
    expect(windowAiOrderingHistory(null, 10)).toEqual({ history: [] });
  });

  it('bounds what the model sees while storage keeps every turn', () => {
    const turns = Array.from({ length: 40 }, (_, index) => turn(index + 1));
    const stored = conversation(turns);

    const windowed = windowAiOrderingHistory(stored, 10);

    // Two different caps: one on what is SENT, one on what is STORED. Unifying
    // them would quietly start discarding the evaluation corpus.
    expect(windowed.history).toHaveLength(10);
    expect(stored.turns).toHaveLength(40);
    expect(AI_ORDERING_MAX_TURNS_PER_CONVERSATION).toBeGreaterThan(10);
  });

  it('keeps the most recent turns, most recent last', () => {
    const turns = Array.from({ length: 5 }, (_, index) => turn(index + 1));

    const windowed = windowAiOrderingHistory(conversation(turns), 2);

    expect(windowed.history.map((entry) => entry.message)).toEqual([
      '訊息 4',
      '訊息 5',
    ]);
  });

  it('compacts a turn to its number, message, reply and response type', () => {
    const windowed = windowAiOrderingHistory(
      conversation([turn(1, { modelOutput: { secret: 'raw model output' } })]),
      10,
    );

    // The raw model output is stored for offline evaluation, never fed back.
    expect(Object.keys(windowed.history[0] ?? {}).sort()).toEqual([
      'message',
      'reply',
      'responseType',
      'turnNumber',
    ]);
    expect(JSON.stringify(windowed.history)).not.toContain('raw model output');
  });

  it('numbers a windowed turn by its place in the conversation', () => {
    const windowed = windowAiOrderingHistory(
      conversation([turn(1), turn(2), turn(3), turn(4)]),
      2,
    );

    // Not 1 and 2. The proposal log is rendered outside the history and names
    // the turn that made each change, so a turn's number has to survive older
    // turns ageing out of the window.
    expect(windowed.history.map((entry) => entry.turnNumber)).toEqual([3, 4]);
  });
});

describe('AI ordering prompt resolution', () => {
  const promptTurn = turn(1, {
    response: {
      type: 'choices',
      reply: '要什麼甜度？',
      promptId: 'prompt-1',
      question: '要什麼甜度？',
      inputMode: 'single_choice',
      options: [
        { id: 'option-1', label: '半糖' },
        { id: 'option-2', label: '無糖' },
      ],
      allowFreeText: true,
    },
    prompt: {
      promptId: 'prompt-1',
      question: '要什麼甜度？',
      options: [
        { id: 'option-1', label: '半糖' },
        { id: 'option-2', label: '無糖' },
      ],
    },
  });

  it('resolves nothing when the guest is not answering a question', () => {
    const result = resolveAiOrderingPrompt(conversation([promptTurn]), {});

    expect(result).toEqual({ ok: true });
  });

  it('resolves the question and the chosen option label', () => {
    const result = resolveAiOrderingPrompt(conversation([promptTurn]), {
      responseToPromptId: 'prompt-1',
      selectedOptionId: 'option-2',
    });

    if (!result.ok) {
      throw new Error('expected resolution to succeed');
    }

    // A bare option id means nothing to the model on its own.
    expect(result.resolvedPrompt?.question).toBe('要什麼甜度？');
    expect(result.resolvedPrompt?.selectedOption?.label).toBe('無糖');
  });

  it('resolves the prompt with no option when the guest typed instead', () => {
    const result = resolveAiOrderingPrompt(conversation([promptTurn]), {
      responseToPromptId: 'prompt-1',
    });

    if (!result.ok) {
      throw new Error('expected resolution to succeed');
    }

    expect(result.resolvedPrompt?.selectedOption).toBeUndefined();
  });

  it("does not find another guest's prompt id", () => {
    // The lookup starts from this guest's own conversation, so another guest's
    // prompt is unreachable by construction rather than by a permission check.
    const result = resolveAiOrderingPrompt(conversation([promptTurn]), {
      responseToPromptId: 'prompt-belonging-to-someone-else',
    });

    expect(result).toEqual({ ok: false, reason: 'prompt_not_found' });
  });

  it('rejects an option that the prompt never offered', () => {
    const result = resolveAiOrderingPrompt(conversation([promptTurn]), {
      responseToPromptId: 'prompt-1',
      selectedOptionId: 'option-99',
    });

    expect(result).toEqual({ ok: false, reason: 'option_not_found' });
  });
});

describe('AI ordering recorded proposal outcomes', () => {
  const operations = [
    {
      type: 'add_item' as const,
      operationId: 'op-1',
      summary: '白飯 x1',
      item: { productId: 'prod-rice', quantity: 1 },
    },
  ];

  const proposalTurn = (decided: boolean) =>
    turn(1, {
      response: {
        type: 'proposal',
        reply: '幫你加白飯。',
        proposalId: 'proposal-1',
        confirmationRequired: true,
        operations,
      },
      proposal: {
        proposalId: 'proposal-1',
        operations,
        ...(decided
          ? {
              decision: {
                decidedAt: new Date('2026-09-30T00:00:00.000Z'),
                results: [{ operationId: 'op-1', outcome: 'rejected' as const }],
              },
            }
          : {}),
      },
    });

  it('reports nothing while the proposal is still undecided', () => {
    expect(
      readAiOrderingLastProposalOutcome(conversation([proposalTurn(false)])),
    ).toEqual([]);
  });

  it('reports what the backend recorded, with no guest message in between', () => {
    // The outcome exists because the backend executed it, not because a client
    // reported it on a later turn. A guest who accepts and then says nothing
    // still leaves the assistant able to reason about what happened.
    expect(
      readAiOrderingLastProposalOutcome(conversation([proposalTurn(true)])),
    ).toEqual([{ operationId: 'op-1', outcome: 'rejected' }]);
  });

  it('reports nothing when the conversation has no proposal at all', () => {
    expect(readAiOrderingLastProposalOutcome(conversation([turn(1)]))).toEqual(
      [],
    );
  });

  it('reports the most recent proposal, not an older one', () => {
    const older = proposalTurn(true);
    const newer = turn(2, {
      response: {
        type: 'proposal',
        reply: '再幫你加一份。',
        proposalId: 'proposal-2',
        confirmationRequired: true,
        operations,
      },
      proposal: {
        proposalId: 'proposal-2',
        operations,
        decision: {
          decidedAt: new Date('2026-09-30T00:01:00.000Z'),
          results: [{ operationId: 'op-1', outcome: 'accepted' as const }],
        },
      },
    });

    expect(
      readAiOrderingLastProposalOutcome(conversation([older, newer])),
    ).toEqual([{ operationId: 'op-1', outcome: 'accepted' }]);
  });

  it('reports nothing when the newest proposal is undecided', () => {
    // An older decided proposal is history; what the next turn needs to know is
    // the fate of the one it just made.
    expect(
      readAiOrderingLastProposalOutcome(
        conversation([proposalTurn(true), turn(2, {
          response: {
            type: 'proposal',
            reply: '再幫你加一份。',
            proposalId: 'proposal-2',
            confirmationRequired: true,
            operations,
          },
          proposal: { proposalId: 'proposal-2', operations },
        })]),
      ),
    ).toEqual([]);
  });
});
