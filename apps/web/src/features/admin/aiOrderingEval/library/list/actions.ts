import type { EvalGroup, EvalRule } from '@/models/aiOrderingEval';
import type { EvalLibraryStore } from './store';

export function createEvalLibraryActions(store: EvalLibraryStore) {
  return {
    loadStarted() {
      store.setState({ error: null, isLoading: true });
    },

    loadSucceeded(result: { rules: EvalRule[]; groups: EvalGroup[] }) {
      store.setState({
        ...result,
        error: null,
        isLoaded: true,
        isLoading: false,
      });
    },

    loadFailed(error: string) {
      store.setState({ error, isLoading: false });
    },
  };
}

export type EvalLibraryActions = ReturnType<typeof createEvalLibraryActions>;
