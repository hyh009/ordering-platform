import { createEvalConversationDetailActions } from './actions';
import { createEvalConversationDetailStore } from './store';

export function createEvalConversationDetailRuntime() {
  const store = createEvalConversationDetailStore();
  const actions = createEvalConversationDetailActions(store);

  return { actions, store };
}
