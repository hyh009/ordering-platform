import { createEvalRunDetailActions } from './actions';
import { createEvalRunDetailStore } from './store';

export function createEvalRunDetailRuntime() {
  const store = createEvalRunDetailStore();
  const actions = createEvalRunDetailActions(store);

  return { actions, store };
}
