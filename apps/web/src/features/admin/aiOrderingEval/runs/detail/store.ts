import { createStore } from 'zustand/vanilla';

import type { EvalRunDetail } from '@/models/aiOrderingEval';

export type EvalRunDetailState = {
  run: EvalRunDetail | null;
  isLoading: boolean;
  error: string | null;
};

export function createEvalRunDetailStore() {
  return createStore<EvalRunDetailState>(() => ({
    run: null,
    isLoading: false,
    error: null,
  }));
}

export type EvalRunDetailStore = ReturnType<typeof createEvalRunDetailStore>;
