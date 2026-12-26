import type { EvalRunSummary } from '@/models/aiOrderingEval';
import type { EvalRunListStore } from './store';

export function createEvalRunListActions(store: EvalRunListStore) {
  return {
    loadStarted() {
      store.setState({ error: null, isLoading: true });
    },

    loadSucceeded(result: { runs: EvalRunSummary[]; total: number }) {
      store.setState({
        runs: result.runs,
        total: result.total,
        error: null,
        isLoading: false,
      });
    },

    loadFailed(error: string) {
      store.setState({ error, isLoading: false });
    },
  };
}

export type EvalRunListActions = ReturnType<typeof createEvalRunListActions>;
