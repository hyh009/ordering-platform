import { cn } from '@/shared/utils/cn';

import type { ReactNode } from 'react';

/** One titled block of an eval page. Content inside takes no border of its own. */
export function EvalCard({
  title,
  action,
  className,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        'min-w-0 space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="mb-0 text-lg font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
