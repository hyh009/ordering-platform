import { useAppTranslation } from '@/app/i18n';
import { useEvalNames } from '@/features/admin/aiOrderingEval/components/useEvalNames';
import {
  EVAL_KNOB_LABELS,
  EVAL_KNOB_VALUE_LABELS,
  EVAL_OPTION_CHOICE_LABELS,
  EVAL_UNCOVERED_REASON_LABELS,
} from '@/models/aiOrderingEval';

import type { EvalCoverage } from '@/models/aiOrderingEval';
import type { ReactNode } from 'react';

/** What the drawn goals cover, read before a run is paid for. */
export function GoalCoverage({ coverage }: { coverage: EvalCoverage }) {
  const { tDefault } = useAppTranslation();
  const { ruleName } = useEvalNames();

  const label = (
    table: Record<string, { key: string; fallback: string }>,
    value: string,
  ) => {
    const message = table[value];

    return message ? tDefault(message.key, message.fallback) : value;
  };
  const coverageRuleName = (ruleId: string) => {
    const rule = coverage.rules.find((item) => item.id === ruleId);

    return rule ? ruleName(rule) : ruleId;
  };
  const counts = (
    record: Record<string, number>,
    name: (key: string) => string,
  ) => Object.entries(record).map(([key, count]) => `${name(key)}: ${count}`);
  const productNames = (products: { name: string }[]) =>
    products.map((product) => product.name);

  return (
    <div className="space-y-4 text-sm">
      {coverage.skipped > 0 ? (
        <p className="font-medium text-destructive">
          {tDefault(
            'admin.aiOrderingEval.coverage.skipped',
            '{{count}} goals could not be filled from this menu.',
            { count: coverage.skipped },
          )}
        </p>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.rules',
            'Goals per rule',
          )}
        >
          <ul>
            {coverage.rules.map((rule) => (
              <li key={rule.id}>
                {ruleName(rule)}: {rule.count}
                {rule.reason ? (
                  <span className="text-muted-foreground">
                    {' '}
                    — {label(EVAL_UNCOVERED_REASON_LABELS, rule.reason)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.stylePairs',
            'Rules with ways of talking',
          )}
        >
          <Lines
            lines={coverage.stylePairs.map(
              (pair) =>
                `${coverageRuleName(pair.ruleId)} × ${label(EVAL_KNOB_VALUE_LABELS, pair.value)}: ${pair.count}`,
            )}
          />
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.defaultStyles',
            'Styles left at their default',
          )}
        >
          <Lines
            lines={coverage.defaultStyles.map((style) =>
              label(EVAL_KNOB_LABELS, style),
            )}
          />
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.sizes',
            'Goals by number of products',
          )}
        >
          <Lines lines={counts(coverage.sizes, (size) => size)} />
          {coverage.cappedByMenu > 0 ? (
            <p className="text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.coverage.capped',
                '{{count}} goals asked for more products than the menu has.',
                { count: coverage.cappedByMenu },
              )}
            </p>
          ) : null}
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.quantities',
            'Items by quantity',
          )}
        >
          <Lines
            lines={counts(coverage.quantities, (quantity) => `×${quantity}`)}
          />
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.options',
            'Option choices',
          )}
        >
          <Lines
            lines={coverage.optionPairs.map(
              (pair) =>
                `${label(EVAL_OPTION_CHOICE_LABELS, pair.choice)} × ${label(EVAL_KNOB_VALUE_LABELS, pair.said)}: ${pair.count}${
                  pair.onMenu
                    ? ''
                    : ` (${tDefault('admin.aiOrderingEval.coverage.notOnMenu', 'not on this menu')})`
                }`,
            )}
          />
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.neverPicked',
            'Products never picked',
          )}
        >
          <Lines lines={productNames(coverage.neverPicked)} />
        </Block>

        <Block
          title={tDefault(
            'admin.aiOrderingEval.coverage.unorderable',
            'Products that cannot be ordered',
          )}
        >
          <Lines lines={productNames(coverage.unorderable)} />
        </Block>
      </div>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3">
      <h3 className="mb-1 font-medium">{title}</h3>
      {children}
    </div>
  );
}

function Lines({ lines }: { lines: string[] }) {
  const { tDefault } = useAppTranslation();

  if (lines.length === 0) {
    return (
      <p className="text-muted-foreground">
        {tDefault('admin.aiOrderingEval.coverage.none', 'None')}
      </p>
    );
  }

  return (
    <ul>
      {lines.map((line, index) => (
        <li key={index}>{line}</li>
      ))}
    </ul>
  );
}
