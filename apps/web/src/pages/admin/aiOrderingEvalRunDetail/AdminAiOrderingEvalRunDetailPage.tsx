import { Link } from 'react-router';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import {
  EvalCartResultBadge,
  EvalStatusBadge,
  EvalStopReasonCounts,
} from '@/features/admin/aiOrderingEval/components/EvalBadges';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { EvalCartMatchCard } from '@/features/admin/aiOrderingEval/components/EvalCartMatchCard';
import { EvalUsageCard } from '@/features/admin/aiOrderingEval/components/EvalUsageCard';
import {
  EVAL_PICK_MODE_LABELS,
  EVAL_STOP_REASON_LABELS,
  formatEvalCost,
  formatEvalGraderVersions,
} from '@/models/aiOrderingEval';
import { getLocalizedText, languageToLocale } from '@/models/metadata';
import { Breadcrumb } from '@/shared/components/Breadcrumb';
import { DataTable, type DataTableColumn } from '@/shared/components/DataTable';
import { ErrorState } from '@/shared/components/ErrorState';
import { LoadingState } from '@/shared/components/LoadingState';
import { Button } from '@/shared/components/ui/button';
import { buttonVariants } from '@/shared/components/ui/buttonVariants';
import { Checkbox } from '@/shared/components/ui/checkbox';

import { EvalGradingCard } from './EvalGradingCard';
import { useAdminAiOrderingEvalRunDetailPageVM } from './useAdminAiOrderingEvalRunDetailPageVM';

type ConversationRow = ReturnType<
  typeof useAdminAiOrderingEvalRunDetailPageVM
>['rows'][number];

/** How many items of a list to buy a row names. */
const SHOWN_ITEMS = 2;

const time = (value: string | undefined) =>
  value ? new Date(value).toLocaleString() : '—';

export function AdminAiOrderingEvalRunDetailPage() {
  const { tDefault, language } = useAppTranslation();
  const vm = useAdminAiOrderingEvalRunDetailPageVM();
  const { run } = vm;

  if (!run) {
    return vm.error && !vm.isLoading ? (
      <ErrorState message={vm.error} onRetry={vm.retry} />
    ) : (
      <LoadingState
        label={tDefault('admin.aiOrderingEval.loadingRun', 'Loading run…')}
      />
    );
  }

  const title = run.storeName
    ? getLocalizedText(run.storeName, languageToLocale(language))
    : run.storeId;

  const notRecorded = tDefault(
    'admin.aiOrderingEval.versionNotRecorded',
    'Not recorded',
  );

  const facts = [
    {
      label: tDefault('admin.aiOrderingEval.assistantModel', 'Assistant model'),
      value: `${run.models.assistant.provider}/${run.models.assistant.model}`,
    },
    {
      label: tDefault('admin.aiOrderingEval.guestModel', 'Guest model'),
      value: `${run.models.simulator.provider}/${run.models.simulator.model}`,
    },
    ...(run.pickMode
      ? [
          {
            label: tDefault(
              'admin.aiOrderingEval.pickMode.label',
              'How the guest picks options',
            ),
            value: tDefault(
              EVAL_PICK_MODE_LABELS[run.pickMode].key,
              EVAL_PICK_MODE_LABELS[run.pickMode].fallback,
            ),
          },
        ]
      : []),
    {
      label: tDefault('admin.aiOrderingEval.promptVersion', 'Prompt version'),
      value: run.versionId,
    },
    {
      label: tDefault('admin.aiOrderingEval.guestVersion', 'Guest version'),
      value: run.guestVersion ?? notRecorded,
    },
    {
      label: tDefault('admin.aiOrderingEval.graderVersion', 'Grader version'),
      value: formatEvalGraderVersions(run.grading.graderVersions, notRecorded),
    },
    {
      label: tDefault('admin.aiOrderingEval.createdAt', 'Created'),
      value: time(run.createdAt),
    },
    {
      label: tDefault('admin.aiOrderingEval.startedAt', 'Started'),
      value: time(run.startedAt),
    },
    {
      label: tDefault('admin.aiOrderingEval.finishedAt', 'Finished'),
      value: time(run.finishedAt),
    },
  ];

  const columns: DataTableColumn<ConversationRow>[] = [
    {
      key: 'index',
      header: '#',
      className: 'w-12 pl-5',
      cellClassName: 'py-3 text-muted-foreground',
      render: ({ conversation }) => conversation.index + 1,
    },
    {
      key: 'list',
      header: tDefault('admin.aiOrderingEval.goalView.list', 'List to buy'),
      cellClassName: 'py-3 font-medium',
      // One line per row: options and the rest are on the conversation page.
      render: ({ goal }) => {
        if (!goal.list) return '—';

        const items = goal.list
          .slice(0, SHOWN_ITEMS)
          .map((line) => `${line.name} ×${line.quantity}`)
          .join('、');

        return (
          <p className="max-w-64 truncate xl:max-w-sm" title={items}>
            {goal.list.length > SHOWN_ITEMS
              ? tDefault(
                  'admin.aiOrderingEval.listMore',
                  '{{items}} ({{count}} items)',
                  { items, count: goal.list.length },
                )
              : items || '—'}
          </p>
        );
      },
    },
    {
      key: 'stopReason',
      header: tDefault('admin.aiOrderingEval.stopReasonColumn', 'Stop reason'),
      cellClassName: 'py-3',
      render: ({ conversation }) => {
        if (!conversation.stopReason) {
          return <EvalStatusBadge status={conversation.status} />;
        }

        const label = EVAL_STOP_REASON_LABELS[conversation.stopReason];

        return tDefault(label.key, label.fallback);
      },
    },
    {
      key: 'cartResult',
      header: tDefault('admin.aiOrderingEval.cartResultColumn', 'Cart result'),
      cellClassName: 'py-3',
      render: ({ conversation }) => (
        <EvalCartResultBadge grade={conversation.cartGrade} />
      ),
    },
    {
      key: 'score',
      header: tDefault('admin.aiOrderingEval.grading.scoreColumn', 'Score'),
      cellClassName: 'py-3 whitespace-nowrap',
      render: ({ conversation }) => {
        const { grading } = conversation;

        if (grading.status === 'failed') {
          return (
            <span className="text-destructive" title={grading.error}>
              {tDefault(
                'admin.aiOrderingEval.grading.failedShort',
                'Grading failed',
              )}
            </span>
          );
        }

        if (grading.status !== 'graded') {
          return (
            <span className="text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.grading.notGradedShort',
                'Not graded',
              )}
            </span>
          );
        }

        return <span className="font-medium">{grading.score}</span>;
      },
    },
    {
      key: 'assistantCost',
      header: tDefault(
        'admin.aiOrderingEval.usage.assistantCost',
        'Assistant cost',
      ),
      cellClassName: 'py-3 whitespace-nowrap',
      render: ({ conversation }) => {
        const side = conversation.usage?.assistant;

        if (!side) return '—';

        const cost = formatEvalCost(
          side.costUsd,
          tDefault('admin.aiOrderingEval.usage.unknownCost', 'Unknown'),
        );

        if (side.callsWithoutUsage === 0) return cost;

        // Some calls are missing from the sum: marked, so it never looks exact.
        return (
          <span
            className="cursor-help"
            title={tDefault(
              'admin.aiOrderingEval.usage.callsWithoutUsage',
              '{{count}} calls reported no usage',
              { count: side.callsWithoutUsage },
            )}
          >
            {cost} *
          </span>
        );
      },
    },
    {
      key: 'open',
      header: '',
      align: 'right',
      className: 'pr-5',
      cellClassName: 'py-3',
      // The whole row opens it too; the link works from the keyboard.
      render: ({ conversation }) => (
        <Link
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
          to={PATHS.SUPER_ADMIN.AI_EVAL_CONVERSATION_BUILD(
            run.id,
            conversation.id,
          )}
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          {tDefault(
            'admin.aiOrderingEval.openConversation',
            'See conversation',
          )}
        </Link>
      ),
    },
  ];

  return (
    <section className="admin-page-content">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Breadcrumb
            items={[
              {
                label: tDefault(
                  'admin.aiOrderingEval.title',
                  'Assistant evals',
                ),
                href: PATHS.SUPER_ADMIN.AI_EVAL_RUNS,
              },
              { label: tDefault('admin.aiOrderingEval.run', 'Run') },
            ]}
          />
          <div className="mt-4 mb-2 flex flex-wrap items-center gap-3">
            <h1 className="mb-0 text-3xl leading-tight font-bold md:text-4xl">
              {title}
            </h1>
            <EvalStatusBadge status={run.status} />
          </div>
          <p className="font-mono text-xs text-muted-foreground">{run.id}</p>
          {run.rerunOfRunId ? (
            <p className="text-sm text-muted-foreground">
              <Link
                className="underline hover:text-foreground"
                to={PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(
                  run.rerunOfRunId,
                )}
              >
                {tDefault(
                  'admin.aiOrderingEval.rerunOf',
                  'Rerun of an earlier run',
                )}
              </Link>
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          {vm.isActive ? (
            <Button
              disabled={vm.isCancelling}
              variant="outline"
              onClick={() => void vm.cancelRun()}
            >
              {tDefault('admin.aiOrderingEval.cancelRun', 'Cancel run')}
            </Button>
          ) : null}
          <Button disabled={vm.isRerunning} onClick={() => void vm.rerunRun()}>
            {tDefault('admin.aiOrderingEval.rerun', 'Rerun')}
          </Button>
        </div>
      </div>

      {run.error ? (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
          {run.error}
        </p>
      ) : null}

      <EvalGradingCard
        canStart={!vm.isActive}
        grading={run.grading}
        isStarting={vm.isStartingGrading}
        onStart={() => void vm.startGrading()}
      />

      <EvalCartMatchCard rate={vm.cartMatchRate} />

      <EvalCard
        title={tDefault('admin.aiOrderingEval.runFacts', 'About this run')}
      >
        <dl className="grid gap-4 text-sm wrap-anywhere sm:grid-cols-2 lg:grid-cols-3">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className="font-medium">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </EvalCard>

      {/* Usage is written as conversations end: until then, nothing to say. */}
      {run.usage || !vm.isActive ? (
        <EvalUsageCard
          conversationsWithoutUsage={run.usage?.conversationsWithoutUsage}
          usage={run.usage}
        />
      ) : null}

      <EvalCard
        title={tDefault('admin.aiOrderingEval.stopReasons', 'Stop reasons')}
      >
        <EvalStopReasonCounts counts={run.stopReasonCounts} />
      </EvalCard>

      <EvalCard
        title={tDefault('admin.aiOrderingEval.conversations', 'Conversations')}
        action={
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={vm.onlyDiffering}
              onChange={(event) => {
                vm.setOnlyDiffering(event.target.checked);
              }}
            />
            {tDefault(
              'admin.aiOrderingEval.onlyDiffering',
              'Only carts that differ ({{count}})',
              { count: vm.differingCount },
            )}
          </label>
        }
      >
        <p className="max-w-3xl text-sm text-muted-foreground">
          {tDefault(
            'admin.aiOrderingEval.cartNote',
            'The cart result only compares the final cart. A difference can be the simulated guest’s fault, and a match says nothing about the replies.',
          )}
        </p>

        {/* The table draws its own card: flattened to fill this one's width. */}
        <div className="-mx-5 -mb-5 min-w-0 border-t border-border [&>div>div]:rounded-t-none [&>div>div]:border-0 [&>div>div]:shadow-none">
          <DataTable
            columns={columns}
            data={vm.rows}
            labels={{
              empty: vm.onlyDiffering
                ? tDefault(
                    'admin.aiOrderingEval.noDiffering',
                    'No cart differs.',
                  )
                : tDefault(
                    'admin.aiOrderingEval.noConversations',
                    'This run has no conversations.',
                  ),
            }}
            rowKey={({ conversation }) => conversation.id}
            onRowClick={({ conversation }) => {
              vm.openConversation(conversation.id);
            }}
          />
        </div>
      </EvalCard>
    </section>
  );
}
