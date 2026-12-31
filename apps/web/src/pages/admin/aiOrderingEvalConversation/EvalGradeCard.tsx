import { useAppTranslation } from '@/app/i18n';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import {
  AI_ORDERING_EVAL_NO_PRODUCT,
  EVAL_GUEST_ISSUE_TYPE_LABELS,
  EVAL_PROBLEM_LEVEL_LABELS,
  formatEvalCost,
  toEvalGuestIssueTask,
} from '@/models/aiOrderingEval';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';

import type {
  EvalGradingDetail,
  EvalGuestIssue,
  EvalMenuNames,
  EvalProblem,
  EvalProblemType,
} from '@/models/aiOrderingEval';
import type { ReactNode } from 'react';

/**
 * A conversation's grading, the guest's apart from the assistant's: whether the
 * test counts, the score, the problems with their buttons on the right, and
 * beside an admin's result the model's own.
 */
export function EvalGradeCard({
  grading,
  problemTypes,
  names,
  isSaving,
  onAdd,
  onEdit,
  onDelete,
  onToggleGuestValid,
  onBackToModel,
}: {
  grading: EvalGradingDetail;
  problemTypes: EvalProblemType[];
  names: EvalMenuNames;
  isSaving: boolean;
  onAdd: () => void;
  onEdit: (index: number) => void;
  onDelete: (index: number) => void;
  onToggleGuestValid: () => void;
  onBackToModel: () => void;
}) {
  const { tDefault } = useAppTranslation();
  const { status, modelResult } = grading;
  const canEdit = status === 'graded' || status === 'failed';
  const title = tDefault('admin.aiOrderingEval.grading.title', 'Grading');

  if (!canEdit) {
    return (
      <EvalCard title={title}>
        <p className="text-sm text-muted-foreground">
          {status === 'skipped'
            ? tDefault(
                'admin.aiOrderingEval.grading.skipped',
                'Not graded: this conversation did not finish.',
              )
            : tDefault(
                'admin.aiOrderingEval.grading.gradeFromRun',
                'Not graded yet. Grade the run from the run page.',
              )}
        </p>
      </EvalCard>
    );
  }

  const listProps = { problemTypes, names };
  const comparison = grading.changed ? modelResult : undefined;

  return (
    <EvalCard
      title={title}
      action={
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {status === 'graded' ? (
            <Button
              disabled={isSaving}
              size="sm"
              type="button"
              variant="outline"
              onClick={onToggleGuestValid}
            >
              {grading.guestValid
                ? tDefault(
                    'admin.aiOrderingEval.grading.markInvalid',
                    'Mark guest test invalid',
                  )
                : tDefault(
                    'admin.aiOrderingEval.grading.markValid',
                    'Mark guest test valid',
                  )}
            </Button>
          ) : null}
          <Button
            disabled={isSaving}
            size="sm"
            type="button"
            variant="outline"
            onClick={onAdd}
          >
            {tDefault('admin.aiOrderingEval.grading.add', 'Add problem')}
          </Button>
          {grading.changed ? (
            <Button
              disabled={isSaving}
              size="sm"
              type="button"
              variant="outline"
              onClick={onBackToModel}
            >
              {tDefault(
                'admin.aiOrderingEval.grading.backToModel',
                'Back to the model’s result',
              )}
            </Button>
          ) : null}
        </div>
      }
    >
      {grading.error ? (
        <p className="text-sm wrap-anywhere text-destructive">
          {tDefault(
            'admin.aiOrderingEval.grading.lastFailed',
            'The latest grading failed: {{error}}',
            { error: grading.error },
          )}
        </p>
      ) : null}

      <div className={comparison ? 'grid gap-4 lg:grid-cols-2' : undefined}>
        {status === 'graded' ? (
          <Result
            heading={
              grading.changed
                ? tDefault(
                    'admin.aiOrderingEval.grading.adminResult',
                    'Admin’s result (in use)',
                  )
                : null
            }
            guestIssues={grading.guestIssues}
            guestReason={grading.guestReason}
            guestValid={grading.guestValid ?? true}
            score={grading.score ?? 0}
            {...listProps}
            problems={grading.problems ?? []}
            actions={(index) => (
              <>
                <Button
                  disabled={isSaving}
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onEdit(index);
                  }}
                >
                  {tDefault('common.actions.edit', 'Edit')}
                </Button>
                <Button
                  disabled={isSaving}
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => {
                    onDelete(index);
                  }}
                >
                  {tDefault('common.actions.delete', 'Delete')}
                </Button>
              </>
            )}
          />
        ) : null}
        {comparison ? (
          <Result
            heading={tDefault(
              'admin.aiOrderingEval.grading.modelResult',
              'Model’s latest result',
            )}
            guestIssues={comparison.guestIssues}
            guestReason={comparison.guestReason}
            guestValid={comparison.guestValid}
            score={comparison.score}
            {...listProps}
            problems={comparison.problems}
          />
        ) : null}
      </div>

      {modelResult ? (
        <div className="space-y-1 text-xs text-muted-foreground wrap-anywhere">
          <p>
            {tDefault(
              'admin.aiOrderingEval.grading.modelAndCost',
              'Grading model {{model}} · grading cost {{cost}}',
              {
                model: `${modelResult.model.provider}/${modelResult.model.model}`,
                cost: formatEvalCost(
                  modelResult.usage?.costUsd ?? null,
                  tDefault('admin.aiOrderingEval.usage.unknownCost', 'Unknown'),
                ),
              },
            )}
          </p>
          {modelResult.comparable ? null : (
            <Badge variant="destructive">
              {tDefault(
                'admin.aiOrderingEval.grading.notComparable',
                'Not comparable: graded with another model or standard',
              )}
            </Badge>
          )}
        </div>
      ) : null}
    </EvalCard>
  );
}

function Result({
  heading,
  score,
  guestValid,
  guestIssues,
  guestReason,
  problems,
  problemTypes,
  names,
  actions,
}: {
  heading: string | null;
  score: number;
  guestValid: boolean;
  guestIssues: EvalGuestIssue[] | undefined;
  guestReason: string | undefined;
  problems: EvalProblem[];
  problemTypes: EvalProblemType[];
  names: EvalMenuNames;
  actions?: (index: number) => ReactNode;
}) {
  const { tDefault } = useAppTranslation();
  // Each keeps its place in the whole list, which editing goes by.
  const entries = problems.map((problem, index) => ({ problem, index }));
  const guestEntries = entries.filter(({ problem }) => problem.who === 'guest');
  const assistantEntries = entries.filter(
    ({ problem }) => problem.who === 'assistant',
  );
  const listProps = {
    problemTypes,
    names,
    ...(actions ? { actions } : {}),
  };

  return (
    <div className="min-w-0 space-y-3 text-sm">
      {heading ? <h3 className="font-medium">{heading}</h3> : null}
      <section className="space-y-2 rounded-lg border border-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium">
            {tDefault('admin.aiOrderingEval.speaker.guest', 'Simulated guest')}
          </h4>
          {guestValid ? (
            <Badge variant="outline">
              {tDefault(
                'admin.aiOrderingEval.grading.validTest',
                'Guest test valid',
              )}
            </Badge>
          ) : (
            <Badge variant="secondary">
              {tDefault(
                'admin.aiOrderingEval.grading.invalidLeftOut',
                'Guest test invalid: left out of the average',
              )}
            </Badge>
          )}
        </div>
        {!guestValid && guestReason ? (
          <p className="whitespace-pre-line text-muted-foreground wrap-anywhere">
            {guestReason}
          </p>
        ) : null}
        {guestIssues?.length ? <GuestIssueList issues={guestIssues} /> : null}
        {guestEntries.length > 0 ? (
          <ProblemList {...listProps} entries={guestEntries} />
        ) : null}
      </section>
      <section className="space-y-2 rounded-lg border border-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium">
            {tDefault(
              'admin.aiOrderingEval.speaker.assistant',
              'Ordering assistant',
            )}
          </h4>
          <span className="font-semibold">
            {tDefault(
              'admin.aiOrderingEval.grading.assistantScore',
              'Assistant score: {{score}}',
              { score },
            )}
          </span>
        </div>
        <ProblemList {...listProps} entries={assistantEntries} />
      </section>
    </div>
  );
}

function GuestIssueList({ issues }: { issues: EvalGuestIssue[] }) {
  const { tDefault } = useAppTranslation();

  return (
    <ul className="divide-y divide-border">
      {issues.map((issue, index) => {
        const type = EVAL_GUEST_ISSUE_TYPE_LABELS[issue.type];
        const task = toEvalGuestIssueTask(issue);

        return (
          <li key={index} className="flex flex-wrap items-center gap-2 py-2">
            <span className="font-medium">
              {tDefault(type.key, type.fallback)}
              {' · '}
              {typeof task === 'string'
                ? task
                : tDefault(task.key, task.fallback)}
            </span>
            <span className="min-w-40 flex-1 wrap-anywhere">
              {issue.reason}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ProblemList({
  entries,
  problemTypes,
  names,
  actions,
}: {
  entries: { problem: EvalProblem; index: number }[];
  problemTypes: EvalProblemType[];
  names: EvalMenuNames;
  actions?: (index: number) => ReactNode;
}) {
  const { tDefault } = useAppTranslation();

  if (entries.length === 0) {
    return (
      <p className="text-muted-foreground">
        {tDefault('admin.aiOrderingEval.grading.noProblems', 'No problems.')}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border">
      {entries.map(({ problem, index }) => {
        const type = problemTypes.find(({ id }) => id === problem.type);
        const level = problem.level
          ? EVAL_PROBLEM_LEVEL_LABELS[problem.level]
          : null;
        const subject =
          !problem.subject || problem.subject === AI_ORDERING_EVAL_NO_PRODUCT
            ? null
            : type?.countedPer === 'product'
              ? names.product(problem.subject)
              : problem.subject;

        return (
          <li key={index} className="flex flex-wrap items-center gap-2 py-2">
            <span className="font-medium">
              {type?.name ?? problem.type}
              {level ? ` · ${tDefault(level.key, level.fallback)}` : ''}
              {subject ? ` · ${subject}` : ''}
            </span>
            <span className="text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.grading.turns',
                'Turns {{first}}–{{last}}',
                { first: problem.firstTurn, last: problem.lastTurn },
              )}
              {' · '}
              {tDefault(
                'admin.aiOrderingEval.grading.points',
                'Points off: {{points}}',
                { points: problem.points },
              )}
            </span>
            <span className="min-w-40 flex-1 wrap-anywhere">
              {problem.reason}
            </span>
            {actions ? (
              <span className="ml-auto flex gap-2">{actions(index)}</span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
