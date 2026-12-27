import type { AiOrderingConversationEntity } from '@src/models/aiOrdering/model';
import type { AiOrderingHistoryTurn } from '@src/modules/aiOrdering/types';

export type AiOrderingHistoryWindow = {
  /** Most recent last, capped by the version's `maxHistoryTurns`. */
  history: AiOrderingHistoryTurn[];
};

/**
 * Windows a conversation into what the model sees this turn.
 *
 * This is a cap on what is SENT, and it is entirely separate from
 * `AI_ORDERING_MAX_TURNS_PER_CONVERSATION`, which caps what is STORED. Every
 * turn stays stored forever — the merchant review surface and the replay corpus
 * both need the originals — and only the model's view is trimmed. Do not unify
 * the two numbers.
 *
 * Each turn is reduced to its number, the guest message, the reply they saw,
 * and the response type. The raw model output is never included: it is stored for
 * offline evaluation, not to be fed back to a model.
 */
export function windowAiOrderingHistory(
  conversation: AiOrderingConversationEntity | null,
  maxHistoryTurns: number,
): AiOrderingHistoryWindow {
  if (!conversation) {
    return { history: [] };
  }

  const windowStart = Math.max(0, conversation.turns.length - maxHistoryTurns);

  return {
    // Numbered from the conversation, not from the window, so a turn keeps the
    // number it had when it was written and its proposal can be written under it.
    history: conversation.turns.slice(windowStart).map((turn, index) => ({
      turnNumber: windowStart + index + 1,
      message: turn.message,
      reply: turn.response.reply,
      responseType: turn.response.type,
    })),
  };
}
