/**
 * The assistant's conversation store, held in memory.
 *
 * Same contract as the Mongo repository, so the service runs unchanged: a
 * decision is claimed once, a superseded proposal stays settled. Every read
 * returns a copy, as a database would, so the service cannot change a stored
 * turn by holding on to it.
 */

import { AI_ORDERING_MAX_TURNS_PER_CONVERSATION } from '@src/models/aiOrdering/model';
import { ConflictError } from '@src/utils/errors';

import type {
  AiOrderingConversationEntity,
  AiOrderingTurnSnapshot,
} from '@src/models/aiOrdering/model';
import type {
  AiOrderingRepository,
  AiOrderingStoredProposal,
  FindAiOrderingConversationInput,
} from '@src/repositories/aiOrdering/repository';

/**
 * Everything a guest's conversation needs. The merchant's unanswered list is
 * not part of a simulated guest's run, so it is left out, not stubbed.
 */
export type MemoryAiOrderingRepository = Pick<
  AiOrderingRepository,
  | 'findByParticipant'
  | 'create'
  | 'appendTurn'
  | 'updateSummary'
  | 'listByStore'
  | 'countByStore'
  | 'findById'
  | 'findProposal'
  | 'recordProposalDecision'
  | 'setProposalResults'
>;

export function createMemoryAiOrderingRepository(input: {
  newId: (prefix: string) => string;
  now: () => Date;
}): MemoryAiOrderingRepository {
  const conversations: AiOrderingConversationEntity[] = [];

  const copy = <T>(value: T): T => structuredClone(value);

  const byParticipant = (lookup: FindAiOrderingConversationInput) =>
    conversations.find(
      (conversation) =>
        conversation.storeId === lookup.storeId &&
        conversation.cartId === lookup.cartId &&
        conversation.participantId === lookup.participantId,
    );

  const proposalTurn = (
    lookup: FindAiOrderingConversationInput,
    proposalId: string,
  ): AiOrderingTurnSnapshot | undefined =>
    byParticipant(lookup)?.turns.find(
      (turn) => turn.proposal?.proposalId === proposalId,
    );

  const stored = (
    turn: AiOrderingTurnSnapshot | undefined,
  ): AiOrderingStoredProposal | null =>
    turn?.proposal && turn.response.type === 'proposal'
      ? copy({ snapshot: turn.proposal, response: turn.response })
      : null;

  return {
    async findByParticipant(lookup) {
      const found = byParticipant(lookup);
      return found ? copy(found) : null;
    },

    async create(create) {
      const conversation: AiOrderingConversationEntity = {
        id: input.newId('ai-conversation'),
        ...create,
        turns: [],
        createdAt: input.now(),
        updatedAt: input.now(),
      };
      conversations.push(conversation);
      return copy(conversation);
    },

    async appendTurn(conversationId, turn, promptPrelude) {
      const conversation = conversations.find((c) => c.id === conversationId);

      if (!conversation) {
        return null;
      }

      if (conversation.turns.length >= AI_ORDERING_MAX_TURNS_PER_CONVERSATION) {
        throw new ConflictError(
          `AI ordering conversation "${conversationId}" has reached its limit of ${AI_ORDERING_MAX_TURNS_PER_CONVERSATION} turns.`,
        );
      }

      conversation.turns.push(copy(turn));

      if (promptPrelude) {
        conversation.promptPreludes = [
          ...(conversation.promptPreludes ?? []),
          copy(promptPrelude),
        ];
      }

      conversation.updatedAt = input.now();
      return copy(conversation);
    },

    async updateSummary(update) {
      const conversation = conversations.find(
        (c) => c.id === update.conversationId,
      );

      if (!conversation) {
        return null;
      }

      conversation.summary = update.summary;
      conversation.summarizedUpToTurnIndex = update.summarizedUpToTurnIndex;
      return copy(conversation);
    },

    async listByStore(list) {
      return copy(
        conversations
          .filter((conversation) => conversation.storeId === list.storeId)
          .reverse()
          .slice(list.skip, list.skip + list.limit),
      );
    },

    async countByStore(storeId) {
      return conversations.filter((c) => c.storeId === storeId).length;
    },

    async findById(find) {
      const found = conversations.find(
        (c) => c.id === find.conversationId && c.storeId === find.storeId,
      );
      return found ? copy(found) : null;
    },

    async findProposal(find) {
      return stored(proposalTurn(find, find.proposalId));
    },

    async recordProposalDecision(record) {
      const turn = proposalTurn(record, record.proposalId);

      if (!turn?.proposal || turn.proposal.decision) {
        return { claimed: false, proposal: stored(turn) };
      }

      const before = stored(turn);
      turn.proposal.decision = copy(record.decision);
      return { claimed: true, proposal: before };
    },

    async setProposalResults(set) {
      const decision = proposalTurn(set, set.proposalId)?.proposal?.decision;

      if (!decision) {
        return;
      }

      decision.results = copy(set.results);

      if (set.appliedOperations !== undefined) {
        decision.appliedOperations = copy(set.appliedOperations);
      }

      if (set.reply !== undefined) {
        decision.reply = set.reply;
      }
    },
  };
}
