import { createEvalLibraryActions } from './actions';
import { createEvalLibraryStore } from './store';

export function createEvalLibraryRuntime() {
  const store = createEvalLibraryStore();
  const actions = createEvalLibraryActions(store);

  return { actions, store };
}
