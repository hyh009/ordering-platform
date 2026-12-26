import { NavLink } from 'react-router';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import { cn } from '@/shared/utils/cn';

/** The two pages of the eval sidebar entry. */
export function EvalSectionTabs() {
  const { tDefault } = useAppTranslation();
  const tabs = [
    {
      to: PATHS.SUPER_ADMIN.AI_EVAL_RUNS,
      label: tDefault('admin.aiOrderingEval.tabs.runs', 'Runs'),
    },
    {
      to: PATHS.SUPER_ADMIN.AI_EVAL_RULES,
      label: tDefault('admin.aiOrderingEval.tabs.rules', 'Rules and groups'),
    },
  ];

  return (
    <nav
      aria-label={tDefault(
        'admin.aiOrderingEval.tabs.label',
        'Assistant eval pages',
      )}
      className="flex gap-4 border-b border-border text-sm font-medium"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          end
          className={({ isActive }) =>
            cn(
              '-mb-px border-b-2 px-1 pb-2',
              isActive
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )
          }
          to={tab.to}
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}
