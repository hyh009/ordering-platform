/**
 * Everything about calling the assistant's model that does not depend on WHICH
 * provider is behind it.
 *
 * LangChain unifies the INTERFACE — `invoke`, `bindTools`, message types, and the
 * normalised `usage_metadata` the runtime reads — but not the CONSTRUCTION: picking
 * a provider always means a package and a constructor. That part is the only part
 * that lives in a provider file (`gemini.ts`), and it is small on purpose.
 *
 * Adding a provider should mean one new file and one line in `index.ts`.
 */

import type { BaseMessage } from '@langchain/core/messages';
import type { AiOrderingTokenUsage } from '@src/modules/aiOrdering/runtime/tokenUsage';
import type { AiOrderingVersionConfig } from '@src/modules/aiOrdering/types';

/**
 * How long the NEXT provider call may take.
 *
 * Whichever is smaller: this version's per-call timeout, or what is left of the
 * turn's overall budget. Without the second half, a turn's last call could start
 * with 2 seconds left and still run for 20, pushing the turn past the deadline
 * the in-flight lock's expiry was chosen against — the turn's duration would
 * stop being a guarantee.
 */
export function nextAiOrderingCallTimeoutMs(
  config: AiOrderingVersionConfig,
  deadlineAt: number | undefined,
): number {
  if (deadlineAt === undefined) {
    return config.timeoutMs;
  }

  return Math.max(0, Math.min(config.timeoutMs, deadlineAt - Date.now()));
}

/**
 * A plain-text call, for work that is not one of the four response types.
 */
export type AiOrderingTextModel = {
  invoke(
    messages: BaseMessage[],
    /**
     * `seed` asks for the same answer to the same input. Best effort: only the
     * OpenAI-compatible routes send it, and a provider may still vary.
     */
    options?: { signal?: AbortSignal; seed?: number },
    /** `usage` is absent when the provider reported none. */
  ): Promise<{ content: unknown; usage?: AiOrderingTokenUsage }>;
};

/**
 * LangChain content, flattened to a string.
 *
 * Exported for the user simulator, which reads its guest model's replies with
 * it.
 */
export function extractText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  // LangChain may return content as an array of typed blocks.
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        typeof block === 'object' &&
        block !== null &&
        typeof (block as { text?: unknown }).text === 'string'
          ? (block as { text: string }).text
          : '',
      )
      .join('');
  }

  return '';
}
