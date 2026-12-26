import { Plus } from 'lucide-react';
import { Link } from 'react-router';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import {
  EvalStatusBadge,
  EvalStopReasonCounts,
} from '@/features/admin/aiOrderingEval/components/EvalBadges';
import { EvalSectionTabs } from '@/features/admin/aiOrderingEval/components/EvalSectionTabs';
import { getLocalizedText, languageToLocale } from '@/models/metadata';
import { DataTable, type DataTableColumn } from '@/shared/components/DataTable';
import { ErrorState } from '@/shared/components/ErrorState';
import { Button } from '@/shared/components/ui/button';
import { buttonVariants } from '@/shared/components/ui/buttonVariants';

import { useAdminAiOrderingEvalRunListPageVM } from './useAdminAiOrderingEvalRunListPageVM';

type RunRow = ReturnType<
  typeof useAdminAiOrderingEvalRunListPageVM
>['runs'][number];

export function AdminAiOrderingEvalRunListPage() {
  const { tDefault, language } = useAppTranslation();
  const vm = useAdminAiOrderingEvalRunListPageVM();
  const locale = languageToLocale(language);

  const columns: DataTableColumn<RunRow>[] = [
    {
      key: 'store',
      header: tDefault('admin.stores.store', 'Store'),
      className: 'pl-4 font-medium',
      render: (run) =>
        run.storeName ? getLocalizedText(run.storeName, locale) : run.storeId,
    },
    {
      key: 'status',
      header: tDefault('admin.aiOrderingEval.statusColumn', 'Status'),
      render: (run) => <EvalStatusBadge status={run.status} />,
    },
    {
      key: 'goals',
      header: tDefault('admin.aiOrderingEval.goalsDone', 'Goals done'),
      align: 'right',
      // Ones a cancel or restart cut off or never started are not done.
      render: (run) =>
        `${run.counts.finished + run.counts.failed}/${run.goalCount}`,
    },
    {
      key: 'stopReasons',
      header: tDefault('admin.aiOrderingEval.stopReasons', 'Stop reasons'),
      render: (run) => <EvalStopReasonCounts counts={run.stopReasonCounts} />,
    },
    {
      key: 'startedAt',
      header: tDefault('admin.aiOrderingEval.startedAt', 'Started'),
      render: (run) =>
        run.startedAt ? new Date(run.startedAt).toLocaleString() : '—',
    },
    {
      key: 'open',
      header: '',
      align: 'right',
      // The whole row opens the run too; the link works from the keyboard.
      render: (run) => (
        <Link
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
          to={PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(run.id)}
          onClick={(event) => {
            event.stopPropagation();
          }}
        >
          {tDefault('admin.aiOrderingEval.openRun', 'See results')}
        </Link>
      ),
    },
  ];

  return (
    <section className="admin-page-content">
      <EvalSectionTabs />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="mb-2 text-xs font-bold tracking-[0.08em] text-primary uppercase">
            {tDefault('admin.eyebrow', 'Super admin')}
          </p>
          <h1 className="mb-3 text-3xl leading-tight font-bold md:text-4xl">
            {tDefault('admin.aiOrderingEval.title', 'Assistant evals')}
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.description',
              'Simulated guests run against a store’s menu, with every conversation and model call.',
            )}
          </p>
        </div>
        <Button onClick={vm.startRun}>
          <Plus className="mr-2 h-4 w-4" />
          {tDefault('admin.aiOrderingEval.startRun', 'Start run')}
        </Button>
      </div>

      {vm.error && vm.runs.length === 0 ? (
        <ErrorState message={vm.error} onRetry={vm.retry} />
      ) : (
        <DataTable
          columns={columns}
          data={vm.runs}
          isLoading={vm.isLoading}
          labels={{
            empty: tDefault('admin.aiOrderingEval.empty', 'No eval runs yet.'),
          }}
          pagination={{
            type: 'offset',
            page: vm.page,
            totalPages: vm.totalPages,
            onPageChange: vm.setPage,
          }}
          rowKey={(run) => run.id}
          onRowClick={(run) => {
            vm.openRun(run.id);
          }}
        />
      )}
    </section>
  );
}
