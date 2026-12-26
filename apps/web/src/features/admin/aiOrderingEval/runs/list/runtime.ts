import { createEvalRunListActions } from './actions';
import { createEvalRunListStore } from './store';

export function createEvalRunListRuntime() {
  const store = createEvalRunListStore();
  const actions = createEvalRunListActions(store);

  return { actions, store };
}
