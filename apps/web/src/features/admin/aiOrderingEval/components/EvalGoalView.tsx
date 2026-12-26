import { useAppTranslation } from '@/app/i18n';
import {
  EVAL_END_TYPE_LABELS,
  EVAL_KNOB_LABELS,
  EVAL_KNOB_VALUE_LABELS,
} from '@/models/aiOrderingEval';
import { Badge } from '@/shared/components/ui/badge';

import { EvalCartLines } from './EvalCartLines';

import type { EvalGoalSummary } from '@/models/aiOrderingEval';

const KNOBS = ['delivery', 'naming', 'tone', 'options'] as const;

/** What one goal asks of the simulated guest. */
export function EvalGoalView({ goal }: { goal: EvalGoalSummary }) {
  const { tDefault } = useAppTranslation();
  const endType = EVAL_END_TYPE_LABELS[goal.endType];

  return (
    <div className="space-y-3 text-sm">
      <div>
        <h4 className="font-medium">
          {tDefault('admin.aiOrderingEval.goalView.list', 'List to buy')}
        </h4>
        {goal.list ? (
          <EvalCartLines lines={goal.list} />
        ) : (
          <p className="text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.goalView.noList',
              'The goal does not say what to expect.',
            )}
          </p>
        )}
      </div>

      <div>
        <h4 className="font-medium">
          {tDefault(
            'admin.aiOrderingEval.goalView.alongTheWay',
            'Along the way',
          )}
        </h4>
        <EvalAlongTheWay steps={goal.alongTheWay} />
      </div>

      <div>
        <h4 className="font-medium">
          {tDefault('admin.aiOrderingEval.goalView.talking', 'Way of talking')}
        </h4>
        <div className="mt-1 flex flex-wrap gap-1">
          {KNOBS.map((knob) => {
            const name = EVAL_KNOB_LABELS[knob];
            const value = EVAL_KNOB_VALUE_LABELS[goal.knobs[knob]]!;

            return (
              <Badge key={knob} variant="outline">
                {tDefault(name.key, name.fallback)}:{' '}
                {tDefault(value.key, value.fallback)}
              </Badge>
            );
          })}
          <Badge variant="secondary">
            {tDefault(endType.key, endType.fallback)}
          </Badge>
        </div>
        {goal.answers.length > 0 ? (
          <div className="mt-2">
            <p className="text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.goalView.answers',
                'Says these only when asked',
              )}
            </p>
            <ul>
              {goal.answers.map((answer, index) => (
                <li key={index}>
                  {answer.product} · {answer.modifier}:{' '}
                  {answer.options.join(', ') || '—'}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EvalAlongTheWay({ steps }: { steps: string[] }) {
  const { tDefault } = useAppTranslation();

  if (steps.length === 0) {
    return (
      <p className="text-muted-foreground">
        {tDefault('admin.aiOrderingEval.goalView.nothing', 'Nothing else')}
      </p>
    );
  }

  return (
    <ul className="space-y-1">
      {steps.map((step, index) => {
        // Lines after the first are menu reference for the guest.
        const [first, ...rest] = step.split('\n');

        return (
          <li key={index} className="whitespace-pre-wrap">
            {first}
            {rest.length > 0 ? (
              <span className="block text-xs text-muted-foreground">
                {rest.join('\n')}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
