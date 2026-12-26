import { useAppTranslation } from '@/app/i18n';

import type { EvalCartLineView } from '@/models/aiOrderingEval';

export function EvalCartLines({ lines }: { lines: EvalCartLineView[] }) {
  const { tDefault } = useAppTranslation();

  if (lines.length === 0) {
    return (
      <p className="text-muted-foreground">
        {tDefault('admin.aiOrderingEval.cart.empty', 'Empty cart')}
      </p>
    );
  }

  return (
    <ul className="space-y-0.5">
      {lines.map((line, index) => (
        <li key={index}>
          {line.name} ×{line.quantity}
          {line.options.length > 0 ? (
            <span className="text-muted-foreground">
              {' '}
              ({line.options.join(', ')})
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
