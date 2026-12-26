import { createEvalLibraryCommands } from '@/features/admin/aiOrderingEval/library/list/commands';
import { createEvalLibraryMutationCommands } from '@/features/admin/aiOrderingEval/library/mutations/commands';

import type { EvalLibraryActions } from '@/features/admin/aiOrderingEval/library/list/actions';
import type { EvalLibraryMutationResult } from '@/features/admin/aiOrderingEval/library/mutations/commands';
import type {
  SaveAiOrderingEvalGroupRequest,
  SaveAiOrderingEvalRuleRequest,
} from '@/models/aiOrderingEval';

/** Every change reads the lists again, a refused one too: they may be old. */
export function createAiOrderingEvalRulesPageCommands(
  actions: EvalLibraryActions,
) {
  const list = createEvalLibraryCommands(actions);
  const mutations = createEvalLibraryMutationCommands();

  async function thenReload(write: Promise<EvalLibraryMutationResult>) {
    const result = await write;

    if (result.status === 'saved' || result.reason !== 'invalid') {
      await list.loadLibrary();
    }

    return result;
  }

  return {
    loadLibrary: () => list.loadLibrary(),
    saveRule: (request: SaveAiOrderingEvalRuleRequest, ruleId?: string) =>
      thenReload(mutations.saveRule(request, ruleId)),
    deleteRule: (ruleId: string) => thenReload(mutations.deleteRule(ruleId)),
    saveGroup: (request: SaveAiOrderingEvalGroupRequest, groupId?: string) =>
      thenReload(mutations.saveGroup(request, groupId)),
    deleteGroup: (groupId: string) =>
      thenReload(mutations.deleteGroup(groupId)),
  };
}
