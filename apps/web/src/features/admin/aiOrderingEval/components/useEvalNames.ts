import { useAppTranslation } from '@/app/i18n';
import {
  EVAL_BUILT_IN_GROUP_LABELS,
  EVAL_BUILT_IN_RULE_LABELS,
} from '@/models/aiOrderingEval';

/** Built-in rule and group names are translated; custom ones show as typed. */
export function useEvalNames() {
  const { tDefault } = useAppTranslation();

  return {
    ruleName({ id, name }: { id: string; name: string }) {
      const label = EVAL_BUILT_IN_RULE_LABELS[id];

      return label ? tDefault(label.key, label.fallback) : name;
    },
    groupName({ id, name }: { id: string; name: string }) {
      const label = EVAL_BUILT_IN_GROUP_LABELS[id];

      return label ? tDefault(label.key, label.fallback) : name;
    },
  };
}
