import { useAppTranslation } from '@/app/i18n';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { formatEvalCost } from '@/models/aiOrderingEval';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';

import type { EvalRunGrading } from '@/models/aiOrderingEval';

/** A run's grading: the average, what it leaves out, and the button. */
export function EvalGradingCard({
  grading,
  canStart,
  isStarting,
  onStart,
}: {
  grading: EvalRunGrading;
  /** False while the run has not ended. */
  canStart: boolean;
  isStarting: boolean;
  onStart: () => void;
}) {
  const { tDefault } = useAppTranslation();
  const isRunning = grading.status === 'running';
  const { agreement } = grading;

  return (
    <EvalCard
      title={tDefault('admin.aiOrderingEval.grading.title', 'Grading')}
      action={
        canStart ? (
          <Button disabled={isStarting || isRunning} onClick={onStart}>
            {grading.status === 'not_graded'
              ? tDefault('admin.aiOrderingEval.grading.start', 'Grade this run')
              : tDefault('admin.aiOrderingEval.grading.again', 'Grade again')}
          </Button>
        ) : null
      }
    >
      {grading.status === 'not_graded' && grading.changedCount === 0 ? (
        <p className="text-sm text-muted-foreground">
          {canStart
            ? tDefault(
                'admin.aiOrderingEval.grading.notGradedYet',
                'Not graded yet.',
              )
            : tDefault(
                'admin.aiOrderingEval.grading.afterRun',
                'The run can be graded once it has ended.',
              )}
        </p>
      ) : (
        <div className="space-y-1 text-sm">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-3xl font-bold">
              {grading.averageScore ?? '—'}
            </span>
            <span>
              {tDefault(
                'admin.aiOrderingEval.grading.average',
                'Average assistant score (out of 100)',
              )}
            </span>
          </p>
          <p>
            {tDefault(
              'admin.aiOrderingEval.grading.invalidCount',
              'Invalid guest tests, left out: {{count}}',
              { count: grading.invalidCount },
            )}
          </p>
          {isRunning ? (
            <p role="status">
              {tDefault(
                'admin.aiOrderingEval.grading.progress',
                'Grading… {{done}} of {{total}}',
                { done: grading.done, total: grading.total },
              )}
            </p>
          ) : null}
          {grading.status === 'interrupted' || grading.status === 'failed' ? (
            <p className="text-destructive">
              {tDefault(
                'admin.aiOrderingEval.grading.stopped',
                'Grading stopped before the end. Grade again.',
              )}
            </p>
          ) : null}
          {grading.failed > 0 ? (
            <p className="text-destructive">
              {tDefault(
                'admin.aiOrderingEval.grading.failedCount',
                'Could not be graded: {{count}}',
                { count: grading.failed },
              )}
            </p>
          ) : null}
          {agreement ? (
            <p>
              {tDefault(
                'admin.aiOrderingEval.grading.agreement',
                'Model agrees with your changes on {{agreed}} of {{compared}} conversations',
                {
                  agreed: agreement.now.agreed,
                  compared: agreement.now.compared,
                },
              )}
              {agreement.last ? (
                <span className="text-muted-foreground">
                  {' · '}
                  {tDefault(
                    'admin.aiOrderingEval.grading.agreementLast',
                    'last time {{agreed}} of {{compared}}',
                    {
                      agreed: agreement.last.agreed,
                      compared: agreement.last.compared,
                    },
                  )}
                </span>
              ) : null}
            </p>
          ) : null}
          {grading.notComparable ? (
            <Badge variant="destructive">
              {tDefault(
                'admin.aiOrderingEval.grading.notComparable',
                'Not comparable: graded with another model or standard',
              )}
            </Badge>
          ) : null}
          {grading.model ? (
            <p className="text-muted-foreground wrap-anywhere">
              {tDefault(
                'admin.aiOrderingEval.grading.modelAndCost',
                'Grading model {{model}} · grading cost {{cost}}',
                {
                  model: `${grading.model.provider}/${grading.model.model}`,
                  cost: formatEvalCost(
                    grading.usage?.costUsd ?? null,
                    tDefault(
                      'admin.aiOrderingEval.usage.unknownCost',
                      'Unknown',
                    ),
                  ),
                },
              )}
              {grading.usage && grading.usage.callsWithoutUsage > 0
                ? ` · ${tDefault(
                    'admin.aiOrderingEval.usage.callsWithoutUsage',
                    '{{count}} calls reported no usage',
                    { count: grading.usage.callsWithoutUsage },
                  )}`
                : null}
            </p>
          ) : null}
        </div>
      )}
    </EvalCard>
  );
}
