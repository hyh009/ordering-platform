import { useAppTranslation } from '@/app/i18n';
import { formatEvalCost, formatEvalTokens } from '@/models/aiOrderingEval';

import { EvalCard } from './EvalCard';

import type { EvalSideUsage, EvalUsage } from '@/models/aiOrderingEval';

/** Each side's approximate cost and tokens, one line per side. */
export function EvalUsageCard({
  usage,
  conversationsWithoutUsage = 0,
}: {
  usage: EvalUsage | undefined;
  /** On a run's sums: the conversations they leave out. */
  conversationsWithoutUsage?: number;
}) {
  const { tDefault } = useAppTranslation();

  return (
    <EvalCard
      title={tDefault('admin.aiOrderingEval.usage.title', 'Usage and cost')}
    >
      {usage ? (
        <dl className="space-y-1 text-sm wrap-anywhere">
          {usage.assistant ? (
            <Side
              label={tDefault(
                'admin.aiOrderingEval.usage.assistant',
                'Assistant',
              )}
              side={usage.assistant}
            />
          ) : null}
          <Side
            label={tDefault('admin.aiOrderingEval.usage.guest', 'Guest')}
            side={usage.simulator}
          />
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tDefault('admin.aiOrderingEval.usage.notRecorded', 'Not recorded')}
        </p>
      )}
      {usage && conversationsWithoutUsage > 0 ? (
        <p className="text-sm text-muted-foreground">
          {tDefault(
            'admin.aiOrderingEval.usage.conversationsNotCounted',
            '{{count}} conversations are not counted',
            { count: conversationsWithoutUsage },
          )}
        </p>
      ) : null}
    </EvalCard>
  );
}

function Side({ label, side }: { label: string; side: EvalSideUsage }) {
  const { tDefault } = useAppTranslation();

  return (
    <div className="flex flex-wrap gap-x-3">
      <dt className="w-20 text-muted-foreground">{label}</dt>
      <dd className="flex flex-wrap gap-x-3">
        <span className="font-medium">
          {formatEvalCost(
            side.costUsd,
            tDefault('admin.aiOrderingEval.usage.unknownCost', 'Unknown'),
          )}
        </span>
        {side.callsWithoutUsage > 0 ? (
          <span className="text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.usage.callsWithoutUsage',
              '{{count}} calls reported no usage',
              { count: side.callsWithoutUsage },
            )}
          </span>
        ) : null}
        <span>
          {tDefault(
            'admin.aiOrderingEval.usage.tokens',
            'Input {{input}} · Output {{output}} tokens',
            {
              input: formatEvalTokens(side.inputTokens),
              output: formatEvalTokens(side.outputTokens),
            },
          )}
        </span>
      </dd>
    </div>
  );
}
