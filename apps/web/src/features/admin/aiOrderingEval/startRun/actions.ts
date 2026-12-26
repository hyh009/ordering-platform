import type { EvalGoalBatch, EvalModels } from '@/models/aiOrderingEval';
import type { EvalStartRunStore } from './store';

export function createEvalStartRunActions(store: EvalStartRunStore) {
  return {
    modelsLoadStarted() {
      store.setState({ modelsError: null });
    },

    modelsLoadSucceeded(models: EvalModels) {
      store.setState({ models, modelsError: null });
    },

    modelsLoadFailed(modelsError: string) {
      store.setState({ modelsError });
    },

    generateStarted() {
      store.setState({ batch: null, isOutdated: false, isGenerating: true });
    },

    generateSucceeded(batch: EvalGoalBatch) {
      store.setState({ batch, isGenerating: false });
    },

    generateFailed() {
      store.setState({ isGenerating: false });
    },

    batchDiscarded() {
      const { batch, isGenerating, isOutdated } = store.getState();

      store.setState({
        batch: null,
        isGenerating: false,
        isOutdated: isOutdated || batch !== null || isGenerating,
      });
    },
  };
}

export type EvalStartRunActions = ReturnType<typeof createEvalStartRunActions>;
