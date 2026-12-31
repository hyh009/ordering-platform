import { useEffect, useRef } from 'react';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import {
  EvalCartResultBadge,
  EvalStatusBadge,
} from '@/features/admin/aiOrderingEval/components/EvalBadges';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { EvalCartLines } from '@/features/admin/aiOrderingEval/components/EvalCartLines';
import { EvalChatTranscript } from '@/features/admin/aiOrderingEval/components/EvalChatTranscript';
import { EvalGoalView } from '@/features/admin/aiOrderingEval/components/EvalGoalView';
import { EvalTracePanel } from '@/features/admin/aiOrderingEval/components/EvalTracePanel';
import { EvalUsageCard } from '@/features/admin/aiOrderingEval/components/EvalUsageCard';
import { EVAL_STOP_REASON_LABELS } from '@/models/aiOrderingEval';
import { Breadcrumb } from '@/shared/components/Breadcrumb';
import { ErrorState } from '@/shared/components/ErrorState';
import { LoadingState } from '@/shared/components/LoadingState';
import { Button } from '@/shared/components/ui/button';

import { EvalGradeCard } from './EvalGradeCard';
import { EvalGradingTranscript } from './EvalGradingTranscript';
import { EvalProblemFormModal } from './EvalProblemFormModal';
import { useAdminAiOrderingEvalConversationPageVM } from './useAdminAiOrderingEvalConversationPageVM';

export function AdminAiOrderingEvalConversationPage() {
  const { tDefault } = useAppTranslation();
  const vm = useAdminAiOrderingEvalConversationPageVM();
  const { conversation, view } = vm;
  const panel = useRef<HTMLElement>(null);

  // On a narrow screen the panel is below the chat: bring it into view. Beside
  // the chat it is already on screen, so the page barely moves, if at all.
  useEffect(() => {
    if (vm.selectedTurn !== null) {
      panel.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [vm.selectedTurn]);

  if (!conversation || !view) {
    return vm.error && !vm.isLoading ? (
      <ErrorState message={vm.error} onRetry={vm.retry} />
    ) : (
      <LoadingState
        label={tDefault(
          'common.aiOrdering.loadingConversation',
          'Loading conversation…',
        )}
      />
    );
  }

  const stopReason = conversation.stopReason
    ? EVAL_STOP_REASON_LABELS[conversation.stopReason]
    : null;
  const title = tDefault(
    'admin.aiOrderingEval.conversationTitle',
    'Conversation {{number}}',
    { number: conversation.index + 1 },
  );

  return (
    <section className="admin-page-content">
      <Breadcrumb
        items={[
          {
            label: tDefault('admin.aiOrderingEval.title', 'Assistant evals'),
            href: PATHS.SUPER_ADMIN.AI_EVAL_RUNS,
          },
          {
            label: tDefault('admin.aiOrderingEval.run', 'Run'),
            href: PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(vm.runId),
          },
          { label: title },
        ]}
      />

      <div className="space-y-2 rounded-xl border border-border bg-card p-5 text-sm shadow-sm wrap-anywhere">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="mb-0 text-2xl leading-tight font-bold md:text-3xl">
            {title}
          </h1>
          <EvalStatusBadge status={conversation.status} />
          <EvalCartResultBadge grade={conversation.cartGrade} />
        </div>
        {stopReason ? (
          <p>
            {tDefault('admin.aiOrderingEval.stopReasonColumn', 'Stop reason')}:{' '}
            {tDefault(stopReason.key, stopReason.fallback)}
            {conversation.stopDetail ? (
              <span className="text-muted-foreground">
                {' '}
                — {conversation.stopDetail}
              </span>
            ) : null}
          </p>
        ) : null}
        {conversation.error ? (
          <p className="text-destructive">{conversation.error}</p>
        ) : null}
        {vm.notice === 'in_progress' ? (
          <p className="text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.inProgress',
              'This conversation has not ended. Each turn is saved as it finishes, but model calls only when the conversation does. Reload to see new ones.',
            )}
          </p>
        ) : vm.notice === 'never_started' ? (
          <p className="text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.neverStarted',
              'The run stopped before this conversation started.',
            )}
          </p>
        ) : null}
      </div>

      {vm.notice === 'in_progress' ? null : (
        <EvalGradeCard
          cartDiffers={conversation.cartGrade === 'fail'}
          grading={conversation.grading}
          isSaving={vm.isSavingGrade}
          names={view.names}
          problemTypes={vm.problemTypes}
          onAdd={() => {
            vm.openProblem(null);
          }}
          onBackToModel={() => void vm.backToModel()}
          onDelete={(index) => void vm.deleteProblem(index)}
          onEdit={vm.openProblem}
          onToggleGuestValid={() => void vm.toggleGuestValid()}
        />
      )}
      {vm.notice === 'in_progress' ||
      conversation.grading.status === 'skipped' ? null : (
        <EvalGradingTranscript transcript={conversation.gradingTranscript} />
      )}
      {vm.editingProblem ? (
        <EvalProblemFormModal
          form={vm.problemForm}
          isNew={vm.editingProblem.isNew}
          isSaving={vm.isSavingGrade}
          problemTypes={vm.problemTypes}
          products={vm.products}
          onClose={vm.closeProblem}
          onSave={vm.saveProblem}
        />
      ) : null}

      {/* Usage is written at the end: until then there is nothing to say. */}
      {conversation.usage || vm.notice !== 'in_progress' ? (
        <EvalUsageCard usage={conversation.usage} />
      ) : null}

      {/* Long unbroken text wraps, so it never widens the page. */}
      <div className="grid min-w-0 grid-cols-1 gap-6 wrap-anywhere lg:grid-cols-2 lg:items-start">
        <div className="min-w-0">
          <EvalChatTranscript
            names={view.names}
            selectedTurn={vm.selectedTurn}
            turns={view.turns}
            onSelectTurn={vm.selectTurn}
          />
        </div>

        {/* Stays in view beside a long chat, scrolling on its own. */}
        <aside
          ref={panel}
          className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:max-h-[calc(100vh-var(--app-header-height)-2rem)] lg:overflow-y-auto"
        >
          {vm.selectedTurn === null ? (
            <>
              <EvalCard
                title={tDefault(
                  'admin.aiOrderingEval.cart.resultTitle',
                  'Cart result',
                )}
                action={<EvalCartResultBadge grade={conversation.cartGrade} />}
              >
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  <div className="rounded-lg bg-muted p-3">
                    <h3 className="mb-1 font-medium">
                      {view.finalCart.kind === 'soFar'
                        ? tDefault(
                            'admin.aiOrderingEval.cart.soFar',
                            'Cart so far',
                          )
                        : tDefault(
                            'admin.aiOrderingEval.cart.final',
                            'Final cart',
                          )}
                    </h3>
                    {view.finalCart.kind === 'unavailable' ? (
                      <p className="text-muted-foreground">
                        {tDefault(
                          'admin.aiOrderingEval.cart.notRecorded',
                          'Not recorded',
                        )}
                      </p>
                    ) : (
                      <EvalCartLines lines={view.finalCart.lines} />
                    )}
                  </div>
                  <div className="rounded-lg bg-muted p-3">
                    <h3 className="mb-1 font-medium">
                      {tDefault(
                        'admin.aiOrderingEval.cart.expected',
                        'Expected cart',
                      )}
                    </h3>
                    {view.expectedCart ? (
                      <EvalCartLines lines={view.expectedCart} />
                    ) : (
                      <p className="text-muted-foreground">
                        {tDefault(
                          'admin.aiOrderingEval.cart.noExpected',
                          'Nothing to compare with',
                        )}
                      </p>
                    )}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tDefault(
                    'admin.aiOrderingEval.cartNote',
                    'The cart result only compares the final cart. A difference can be the simulated guest’s fault, and a match says nothing about the replies.',
                  )}
                </p>
              </EvalCard>

              <EvalCard
                title={tDefault(
                  'admin.aiOrderingEval.testContent',
                  'What this test asks for',
                )}
              >
                <EvalGoalView goal={view.goal} />
              </EvalCard>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-5 shadow-sm">
                <h2 className="mb-0 text-lg font-semibold">
                  {tDefault(
                    'admin.aiOrderingEval.trace.turnTitle',
                    'Turn {{number}}: prompt and model answers',
                    { number: vm.selectedTurn },
                  )}
                </h2>
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => {
                    vm.selectTurn(null);
                  }}
                >
                  {tDefault(
                    'admin.aiOrderingEval.trace.back',
                    'Back to the test content',
                  )}
                </Button>
              </div>
              <EvalTracePanel
                key={vm.selectedTurn}
                hasUsage={conversation.usage !== undefined}
                turn={view.trace.find(
                  (turn) => turn.turnNumber === vm.selectedTurn,
                )}
              />
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
