import { createStore } from 'zustand/vanilla';

import type {
  EvalConversationDetail,
  EvalRunDetail,
} from '@/models/aiOrderingEval';

export type EvalConversationDetailState = {
  /** The run holds the menu and prompt preludes the conversation refers to. */
  run: EvalRunDetail | null;
  conversation: EvalConversationDetail | null;
  isLoading: boolean;
  error: string | null;
};

export function createEvalConversationDetailStore() {
  return createStore<EvalConversationDetailState>(() => ({
    run: null,
    conversation: null,
    isLoading: false,
    error: null,
  }));
}

export type EvalConversationDetailStore = ReturnType<
  typeof createEvalConversationDetailStore
>;
