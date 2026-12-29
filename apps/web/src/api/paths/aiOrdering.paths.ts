const EVAL = '/v1/admin/ai-ordering';
const EVAL_RUNS = `${EVAL}/eval-runs`;
const EVAL_RULES = `${EVAL}/eval-rules`;
const EVAL_GROUPS = `${EVAL}/eval-groups`;

/** Simulated-guest eval runs, for the platform only. */
export const adminAiOrderingEvalPaths = {
  runs: EVAL_RUNS,
  goals: `${EVAL}/eval-goals`,
  models: `${EVAL}/eval-models`,
  rules: EVAL_RULES,
  groups: EVAL_GROUPS,
  run(runId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}`;
  },
  cancel(runId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}/cancel`;
  },
  rerun(runId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}/rerun`;
  },
  conversation(runId: string, conversationId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}/conversations/${encodeURIComponent(conversationId)}`;
  },
  grading(runId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}/grading`;
  },
  conversationGrading(runId: string, conversationId: string) {
    return `${EVAL_RUNS}/${encodeURIComponent(runId)}/conversations/${encodeURIComponent(conversationId)}/grading`;
  },
  rule(ruleId: string) {
    return `${EVAL_RULES}/${encodeURIComponent(ruleId)}`;
  },
  group(groupId: string) {
    return `${EVAL_GROUPS}/${encodeURIComponent(groupId)}`;
  },
};

/**
 * The platform's read of a store's assistant conversations.
 *
 * Store-scoped like the merchant's, but under `/admin`, because access is
 * resolved by platform role instead of by organization membership. The
 * merchant's own paths stay in `store.paths.ts`.
 */
export const adminAiOrderingPaths = {
  conversations(storeId: string) {
    return `/v1/admin/ai-ordering/stores/${encodeURIComponent(storeId)}/conversations`;
  },
  conversation(storeId: string, conversationId: string) {
    return `/v1/admin/ai-ordering/stores/${encodeURIComponent(storeId)}/conversations/${encodeURIComponent(conversationId)}`;
  },
};
