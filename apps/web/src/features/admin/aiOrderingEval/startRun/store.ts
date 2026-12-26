import { createStore } from 'zustand/vanilla';

import type { EvalGoalBatch, EvalModels } from '@/models/aiOrderingEval';

export type EvalStartRunState = {
  models: EvalModels | null;
  modelsError: string | null;
  /** The drawn goals not started yet. Nothing else keeps them. */
  batch: EvalGoalBatch | null;
  /** A batch was dropped because what it was drawn with changed. */
  isOutdated: boolean;
  isGenerating: boolean;
};

export function createEvalStartRunStore() {
  return createStore<EvalStartRunState>(() => ({
    models: null,
    modelsError: null,
    batch: null,
    isOutdated: false,
    isGenerating: false,
  }));
}

export type EvalStartRunStore = ReturnType<typeof createEvalStartRunStore>;
