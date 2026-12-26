import { createStore } from 'zustand/vanilla';

import type { EvalGroup, EvalRule } from '@/models/aiOrderingEval';

/** The rules and groups goals are drawn from. */
export type EvalLibraryState = {
  rules: EvalRule[];
  groups: EvalGroup[];
  isLoaded: boolean;
  isLoading: boolean;
  error: string | null;
};

export function createEvalLibraryStore() {
  return createStore<EvalLibraryState>(() => ({
    rules: [],
    groups: [],
    isLoaded: false,
    isLoading: false,
    error: null,
  }));
}

export type EvalLibraryStore = ReturnType<typeof createEvalLibraryStore>;
