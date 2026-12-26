import type {
  EvalConversationDetail,
  EvalRunDetail,
} from '@/models/aiOrderingEval';
import type { EvalConversationDetailStore } from './store';

export function createEvalConversationDetailActions(
  store: EvalConversationDetailStore,
) {
  return {
    loadStarted() {
      store.setState({
        run: null,
        conversation: null,
        error: null,
        isLoading: true,
      });
    },

    loadSucceeded(result: {
      run: EvalRunDetail;
      conversation: EvalConversationDetail;
    }) {
      store.setState({ ...result, error: null, isLoading: false });
    },

    loadFailed(error: string) {
      store.setState({ error, isLoading: false });
    },
  };
}

export type EvalConversationDetailActions = ReturnType<
  typeof createEvalConversationDetailActions
>;
