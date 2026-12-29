import type { EvalRunDetail } from '@/models/aiOrderingEval';
import type { EvalRunDetailStore } from './store';

export function createEvalRunDetailActions(store: EvalRunDetailStore) {
  return {
    /** Another run's data is dropped, so it never shows under this one. */
    loadStarted(runId: string) {
      const { run } = store.getState();

      store.setState({
        run: run?.id === runId ? run : null,
        error: null,
        isLoading: true,
      });
    },

    loadSucceeded(run: EvalRunDetail) {
      store.setState({ run, error: null, isLoading: false });
    },

    loadFailed(error: string) {
      store.setState({ error, isLoading: false });
    },

    /** The grading as the start answered, so polling does not wait on a read. */
    gradingStarted(runId: string, grading: EvalRunDetail['grading']) {
      const { run } = store.getState();

      if (run?.id !== runId) return;

      store.setState({ run: { ...run, grading } });
    },
  };
}

export type EvalRunDetailActions = ReturnType<
  typeof createEvalRunDetailActions
>;
