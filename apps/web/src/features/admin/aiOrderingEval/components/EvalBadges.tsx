import { useAppTranslation } from '@/app/i18n';
import {
  aiOrderingEvalStopReasons,
  EVAL_CART_GRADE_LABELS,
  EVAL_STATUS_LABELS,
  EVAL_STOP_REASON_LABELS,
} from '@/models/aiOrderingEval';
import { Badge } from '@/shared/components/ui/badge';

import type {
  EvalCartGrade,
  EvalConversationStatus,
  EvalRunStatus,
  EvalRunSummary,
} from '@/models/aiOrderingEval';

export function EvalStatusBadge({
  status,
}: {
  status: EvalRunStatus | EvalConversationStatus;
}) {
  const { tDefault } = useAppTranslation();
  const label = EVAL_STATUS_LABELS[status];
  const variant =
    status === 'failed'
      ? 'destructive'
      : status === 'finished'
        ? 'default'
        : status === 'running'
          ? 'secondary'
          : 'outline';

  return <Badge variant={variant}>{tDefault(label.key, label.fallback)}</Badge>;
}

/** Not a verdict on the assistant, so no success or failure colours. */
export function EvalCartResultBadge({ grade }: { grade: EvalCartGrade }) {
  const { tDefault } = useAppTranslation();
  const label = EVAL_CART_GRADE_LABELS[grade];

  return (
    <Badge variant={grade === 'fail' ? 'secondary' : 'outline'}>
      {tDefault(label.key, label.fallback)}
    </Badge>
  );
}

export function EvalStopReasonCounts({
  counts,
}: {
  counts: EvalRunSummary['stopReasonCounts'];
}) {
  const { tDefault } = useAppTranslation();
  const reasons = aiOrderingEvalStopReasons.filter((reason) => counts[reason]);

  if (reasons.length === 0) {
    return <span className="text-muted-foreground">—</span>;
  }

  return (
    <div className="flex flex-wrap gap-1">
      {reasons.map((reason) => {
        const label = EVAL_STOP_REASON_LABELS[reason];

        return (
          <Badge
            key={reason}
            variant={reason === 'done' ? 'secondary' : 'outline'}
          >
            {tDefault(label.key, label.fallback)}: {counts[reason]}
          </Badge>
        );
      })}
    </div>
  );
}
