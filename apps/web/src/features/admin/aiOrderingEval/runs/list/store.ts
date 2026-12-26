import { createStore } from 'zustand/vanilla';

import type { EvalRunSummary } from '@/models/aiOrderingEval';

export type EvalRunListState = {
  runs: EvalRunSummary[];
  total: number;
  isLoading: boolean;
  error: string | null;
};

export function createEvalRunListStore() {
  return createStore<EvalRunListState>(() => ({
    runs: [],
    total: 0,
    isLoading: false,
    error: null,
  }));
}

export type EvalRunListStore = ReturnType<typeof createEvalRunListStore>;
