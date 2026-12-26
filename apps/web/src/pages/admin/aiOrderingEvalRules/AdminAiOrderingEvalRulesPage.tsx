import { Plus } from 'lucide-react';

import { useAppTranslation } from '@/app/i18n';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { EvalSectionTabs } from '@/features/admin/aiOrderingEval/components/EvalSectionTabs';
import { useEvalNames } from '@/features/admin/aiOrderingEval/components/useEvalNames';
import {
  EVAL_RULE_KIND_LABELS,
  isCustomEvalRuleAction,
} from '@/models/aiOrderingEval';
import { getLocalizedText, languageToLocale } from '@/models/metadata';
import { ErrorState } from '@/shared/components/ErrorState';
import { LoadingState } from '@/shared/components/LoadingState';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';

import { EvalGroupFormModal } from './EvalGroupFormModal';
import { EvalRuleFormModal } from './EvalRuleFormModal';
import { useAdminAiOrderingEvalRulesPageVM } from './useAdminAiOrderingEvalRulesPageVM';

import type { EvalRule } from '@/models/aiOrderingEval';

export function AdminAiOrderingEvalRulesPage() {
  const { tDefault, language } = useAppTranslation();
  const locale = languageToLocale(language);
  const { ruleName, groupName } = useEvalNames();
  const vm = useAdminAiOrderingEvalRulesPageVM();

  const ruleDetail = ({ action }: EvalRule) => {
    if (action.kind === 'instruction') return action.text;

    return action.kind === 'order_size'
      ? tDefault(
          'admin.aiOrderingEval.library.sizeRange',
          '{{min}}–{{max}} items',
          {
            min: action.min,
            max: action.max,
          },
        )
      : null;
  };

  return (
    <section className="admin-page-content">
      <EvalSectionTabs />
      <h1 className="text-3xl leading-tight font-bold md:text-4xl">
        {tDefault('admin.aiOrderingEval.tabs.rules', 'Rules and groups')}
      </h1>

      {!vm.isLoaded ? (
        vm.error ? (
          <ErrorState message={vm.error} onRetry={vm.retry} />
        ) : (
          <LoadingState label={tDefault('common.loading', 'Loading…')} />
        )
      ) : (
        <>
          <EvalCard
            title={tDefault('admin.aiOrderingEval.library.groups', 'Groups')}
            action={
              <Button size="sm" onClick={vm.createGroup}>
                <Plus className="mr-1 h-4 w-4" />
                {tDefault('admin.aiOrderingEval.library.newGroup', 'New group')}
              </Button>
            }
          >
            <ul className="divide-y divide-border">
              {vm.groups.map((group) => (
                <Row
                  key={group.id}
                  builtIn={group.builtIn}
                  name={groupName(group)}
                  badge={
                    // A store that is gone has no name to show.
                    group.storeId
                      ? (group.storeName &&
                          getLocalizedText(group.storeName, locale)) ||
                        tDefault(
                          'admin.aiOrderingEval.library.oneStore',
                          'One store',
                        )
                      : tDefault(
                          'admin.aiOrderingEval.library.shared',
                          'Every store',
                        )
                  }
                  detail={vm.rules
                    .filter((rule) => group.ruleIds.includes(rule.id))
                    .map(ruleName)
                    .join(', ')}
                  onCopy={() => {
                    vm.copyGroup(group);
                  }}
                  onDelete={() => void vm.deleteGroup(group)}
                  onEdit={() => {
                    vm.editGroup(group);
                  }}
                />
              ))}
            </ul>
          </EvalCard>

          <EvalCard
            title={tDefault('admin.aiOrderingEval.library.rules', 'Rules')}
            action={
              <Button size="sm" onClick={vm.createRule}>
                <Plus className="mr-1 h-4 w-4" />
                {tDefault('admin.aiOrderingEval.library.newRule', 'New rule')}
              </Button>
            }
          >
            <ul className="divide-y divide-border">
              {vm.rules.map((rule) => {
                const kind = EVAL_RULE_KIND_LABELS[rule.action.kind];
                // Ways of talking and the other built-in kinds cannot be made.
                const canCopy = isCustomEvalRuleAction(rule.action);

                return (
                  <Row
                    key={rule.id}
                    builtIn={rule.builtIn}
                    name={ruleName(rule)}
                    badge={tDefault(kind.key, kind.fallback)}
                    detail={ruleDetail(rule)}
                    onCopy={
                      canCopy
                        ? () => {
                            vm.copyRule(rule);
                          }
                        : undefined
                    }
                    onDelete={() => void vm.deleteRule(rule)}
                    onEdit={() => {
                      vm.editRule(rule);
                    }}
                  />
                );
              })}
            </ul>
          </EvalCard>
        </>
      )}

      {vm.editor?.type === 'rule' ? (
        <EvalRuleFormModal
          form={vm.ruleForm}
          isNew={!vm.editor.id}
          onClose={vm.close}
          onSave={vm.saveRule}
        />
      ) : null}
      {vm.editor?.type === 'group' ? (
        <EvalGroupFormModal
          form={vm.groupForm}
          isNew={!vm.editor.id}
          picker={vm.picker}
          rules={vm.rules}
          onClose={vm.close}
          onSave={vm.saveGroup}
        />
      ) : null}
    </section>
  );
}

/** One rule or group. A built-in one can only be copied. */
function Row({
  builtIn,
  name,
  badge,
  detail,
  onCopy,
  onEdit,
  onDelete,
}: {
  builtIn: boolean;
  name: string;
  badge: string;
  detail: string | null;
  onCopy?: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { tDefault } = useAppTranslation();

  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {name}
          <Badge variant="outline">{badge}</Badge>
          {builtIn ? (
            <Badge variant="secondary">
              {tDefault('admin.aiOrderingEval.library.builtIn', 'Built-in')}
            </Badge>
          ) : null}
        </p>
        {detail ? <p className="text-muted-foreground">{detail}</p> : null}
      </div>
      <div className="flex gap-2">
        {builtIn ? null : (
          <Button size="sm" variant="outline" onClick={onEdit}>
            {tDefault('common.actions.edit', 'Edit')}
          </Button>
        )}
        {onCopy ? (
          <Button size="sm" variant="outline" onClick={onCopy}>
            {tDefault('admin.aiOrderingEval.library.copy', 'Copy')}
          </Button>
        ) : null}
        {builtIn ? null : (
          <Button size="sm" variant="outline" onClick={onDelete}>
            {tDefault('common.actions.delete', 'Delete')}
          </Button>
        )}
      </div>
    </li>
  );
}
