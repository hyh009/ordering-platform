import { createEvalStartRunActions } from './actions';
import { createEvalStartRunStore } from './store';

export function createEvalStartRunRuntime() {
  const store = createEvalStartRunStore();
  const actions = createEvalStartRunActions(store);

  return { actions, store };
}
