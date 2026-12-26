/** A batch as text, for reading a config's effect before spending on a run. */

import type { GeneratedBatch } from '@src/modules/aiOrdering/evaluation/generator/generate';

const counts = (record: Record<string, number>) =>
  Object.entries(record)
    .map(([key, value]) => `${key} ${value}`)
    .join(', ') || '(none)';

const names = (products: { id: string; name: string }[]) =>
  products.map((p) => `${p.name} (${p.id})`).join(', ') || '(none)';

export function formatBatch(batch: GeneratedBatch): string {
  const { coverage, goals, pinned } = batch;
  const lines: string[] = [
    `Config ${batch.config.id} (hash ${batch.configHash}), seed ${batch.config.seed}, ${goals.length} goal(s)`,
    '',
  ];

  for (const goal of goals) {
    lines.push(
      `${goal.id} [${goal.source}] ${goal.endType}, ${Object.values(goal.knobs).join('/')}, maxTurns ${goal.maxTurns ?? '-'}`,
    );

    if (goal.rules.length) {
      lines.push(`  rules: ${goal.rules.join(', ')}`);
    }

    for (const [index, step] of goal.steps.entries()) {
      const cart = step.expectedCart
        ?.map(
          (line) =>
            `${line.productId} x${line.quantity}${line.optionIds ? ` [${line.optionIds.join(' ')}]` : ''}`,
        )
        .join('; ');
      lines.push(`  ${index + 1}. (${step.kind}) ${step.text}`);

      if (cart !== undefined) {
        lines.push(`     cart: ${cart || '(empty)'}`);
      }
    }

    for (const answer of goal.answers ?? []) {
      lines.push(
        `  answer: ${answer.productId} ${answer.modifierId} = ${answer.optionIds.join(' ')}`,
      );
    }
  }

  lines.push(
    '',
    `Coverage of ${coverage.sampled} sampled goal(s), ${coverage.skipped} skipped`,
    '  rules:',
    ...coverage.rules.map(
      (rule) =>
        `    ${rule.name} (${rule.id}): ${rule.count}${rule.reason ? `  <- ${rule.reason}` : ''}`,
    ),
    '  rule x style:',
    ...coverage.stylePairs.map(
      (pair) =>
        `    ${pair.ruleId} x ${pair.style}=${pair.value}: ${pair.count}`,
    ),
    `  styles left at their default: ${coverage.defaultStyles.join(', ') || '(none)'}`,
    `  order sizes: ${counts(coverage.sizes)} (${coverage.cappedByMenu} capped by the menu)`,
    `  lines by quantity: ${
      Object.entries(coverage.quantities)
        .map(([quantity, count]) => `x${quantity}: ${count}`)
        .join(', ') || '(none)'
    }`,
    '  option choices:',
    ...coverage.optionPairs.map(
      (pair) =>
        `    ${pair.choice} x ${pair.said}: ${pair.count}${pair.count ? '' : pair.onMenu ? '  <- never reached' : '  (not on this menu)'}`,
    ),
    `  products never picked: ${names(coverage.neverPicked)}`,
    `  cannot be ordered: ${names(coverage.unorderable)}`,
  );

  if (pinned.length) {
    lines.push('', 'Pinned cases:');

    for (const check of pinned) {
      lines.push(
        check.status === 'ok'
          ? `  ${check.id}: ok`
          : `  ${check.id}: needs update: ${check.reasons.join('; ')}`,
      );
    }
  }

  return lines.join('\n');
}
