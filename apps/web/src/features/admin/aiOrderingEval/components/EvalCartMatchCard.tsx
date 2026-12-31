import { useAppTranslation } from '@/app/i18n';
import { EVAL_CART_GRADE_LABELS } from '@/models/aiOrderingEval';

import { EvalCard } from './EvalCard';

import type { EvalCartMatchRate } from '@/models/aiOrderingEval';

/**
 * The share of a run's ended conversations whose final cart matches, leaving
 * out the ones the guest itself made differ.
 */
export function EvalCartMatchCard({ rate }: { rate: EvalCartMatchRate }) {
  const { tDefault } = useAppTranslation();
  const { fail, ungraded } = EVAL_CART_GRADE_LABELS;

  const others = [
    { label: tDefault(fail.key, fail.fallback), count: rate.differed },
    {
      label: tDefault(
        'admin.aiOrderingEval.matchRate.guestCaused',
        'Differs because of the guest (not counted)',
      ),
      count: rate.guestCaused,
    },
    {
      label: tDefault(ungraded.key, ungraded.fallback),
      count: rate.notCompared,
    },
    {
      label: tDefault(
        'admin.aiOrderingEval.matchRate.notEnded',
        'Not finished',
      ),
      count: rate.notEnded,
    },
  ].filter(({ count }) => count > 0);

  return (
    <EvalCard
      title={tDefault(
        'admin.aiOrderingEval.matchRate.title',
        'Cart match rate',
      )}
    >
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-3xl font-bold">
          {rate.percent === null ? '—' : `${rate.percent}%`}
        </span>
        <span className="text-sm">
          {tDefault(
            'admin.aiOrderingEval.matchRate.matched',
            '{{matched}} of {{counted}} conversations match',
            { matched: rate.matched, counted: rate.counted },
          )}
        </span>
      </p>
      {others.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          {others.map(({ label, count }) => `${label}: ${count}`).join(' · ')}
        </p>
      ) : null}
    </EvalCard>
  );
}
