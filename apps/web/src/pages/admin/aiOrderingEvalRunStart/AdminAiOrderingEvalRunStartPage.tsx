import { Link } from 'react-router';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import { EvalCard } from '@/features/admin/aiOrderingEval/components/EvalCard';
import { EvalGoalView } from '@/features/admin/aiOrderingEval/components/EvalGoalView';
import { EvalStorePicker } from '@/features/admin/aiOrderingEval/components/storePicker/EvalStorePicker';
import { useEvalNames } from '@/features/admin/aiOrderingEval/components/useEvalNames';
import { EVAL_PICK_MODE_LABELS, toEvalModelKey } from '@/models/aiOrderingEval';
import { Breadcrumb } from '@/shared/components/Breadcrumb';
import { ErrorState } from '@/shared/components/ErrorState';
import { Field } from '@/shared/components/form/Field';
import { OptionsSelect } from '@/shared/components/form/OptionsSelect';
import { Button } from '@/shared/components/ui/button';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { Input } from '@/shared/components/ui/input';

import { GoalCoverage } from './GoalCoverage';
import { useAdminAiOrderingEvalRunStartPageVM } from './useAdminAiOrderingEvalRunStartPageVM';

import type { EvalPickMode } from '@/models/aiOrderingEval';

export function AdminAiOrderingEvalRunStartPage() {
  const { tDefault } = useAppTranslation();
  const { ruleName, groupName } = useEvalNames();
  const vm = useAdminAiOrderingEvalRunStartPageVM();

  const modelOptions = (defaultKey: string) =>
    vm.models.map((model) => {
      const key = toEvalModelKey(model);

      return {
        value: key,
        label:
          key === defaultKey
            ? tDefault(
                'admin.aiOrderingEval.form.defaultModel',
                '{{model}} (default)',
                { model: key },
              )
            : key,
      };
    });
  const selectModel = tDefault(
    'admin.aiOrderingEval.form.selectModel',
    'Choose a model',
  );

  return (
    <section className="admin-page-content">
      <div>
        <Breadcrumb
          items={[
            {
              label: tDefault('admin.aiOrderingEval.title', 'Assistant evals'),
              href: PATHS.SUPER_ADMIN.AI_EVAL_RUNS,
            },
            { label: tDefault('admin.aiOrderingEval.startRun', 'Start run') },
          ]}
        />
        <h1 className="mt-4 text-3xl leading-tight font-bold md:text-4xl">
          {tDefault('admin.aiOrderingEval.startRun', 'Start run')}
        </h1>
      </div>

      <form
        className="max-w-3xl space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void vm.generate();
        }}
      >
        <EvalCard
          title={tDefault(
            'admin.aiOrderingEval.form.storeStep',
            '1. Choose a store',
          )}
        >
          <EvalStorePicker
            organizationId={vm.form.values.organizationId}
            picker={vm.picker}
            storeId={vm.form.values.storeId}
            onOrganizationChange={vm.changeOrganization}
            onStoreChange={vm.changeStore}
          />
        </EvalCard>

        <EvalCard
          title={tDefault(
            'admin.aiOrderingEval.form.countStep',
            '2. Choose how many tests',
          )}
        >
          <Field
            label={tDefault(
              'admin.aiOrderingEval.form.count',
              'How many goals',
            )}
            description={tDefault(
              'admin.aiOrderingEval.form.countHint',
              '1 to 100.',
            )}
            error={vm.form.fieldErrors.count}
            renderControl={(id) => (
              <Input
                id={id}
                aria-invalid={Boolean(vm.form.fieldErrors.count)}
                max={100}
                min={1}
                type="number"
                value={vm.form.values.count}
                onChange={(event) => {
                  vm.changeCount(event.target.value);
                }}
              />
            )}
          />

          <div className="text-sm">
            <label className="flex items-center gap-2 font-medium">
              <Checkbox
                checked={vm.form.values.includeSoldOut}
                onChange={(event) => {
                  vm.changeIncludeSoldOut(event.target.checked);
                }}
              />
              {tDefault(
                'admin.aiOrderingEval.form.includeSoldOut',
                'Include sold-out items',
              )}
            </label>
            <p className="mt-1 text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.form.soldOutNote',
                'Sold-out items are only drawn when the store has some.',
              )}
            </p>
          </div>
        </EvalCard>

        <EvalCard
          title={tDefault(
            'admin.aiOrderingEval.form.groupsStep',
            '3. Choose groups',
          )}
        >
          <p className="text-sm text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.form.groupsNote',
              'The rules of all ticked groups are drawn from together.',
            )}{' '}
            <Link
              className="font-medium text-primary underline"
              to={PATHS.SUPER_ADMIN.AI_EVAL_RULES}
            >
              {tDefault(
                'admin.aiOrderingEval.form.manageLibrary',
                'Add or edit rules and groups',
              )}
            </Link>
          </p>
          {!vm.form.values.storeId ? (
            <p className="text-muted-foreground">
              {tDefault(
                'admin.aiOrderingEval.form.chooseStoreFirst',
                'Choose a store to see its groups.',
              )}
            </p>
          ) : vm.libraryError ? (
            <ErrorState message={vm.libraryError} onRetry={vm.retryLibrary} />
          ) : !vm.isLibraryLoaded ? (
            <p className="text-muted-foreground">
              {tDefault('common.loading', 'Loading…')}
            </p>
          ) : (
            <ul className="space-y-3 text-sm">
              {vm.groups.map((group) => (
                <li key={group.id}>
                  <label className="flex items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      checked={vm.selectedGroupIds.includes(group.id)}
                      onChange={(event) => {
                        vm.toggleGroup(group.id, event.target.checked);
                      }}
                    />
                    <span>
                      <span className="font-medium">{groupName(group)}</span>
                      <span className="block text-muted-foreground">
                        {vm.rules
                          .filter((rule) => group.ruleIds.includes(rule.id))
                          .map(ruleName)
                          .join(', ')}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </EvalCard>

        {vm.form.submitError ? (
          <p className="text-sm font-medium text-destructive" role="alert">
            {vm.form.submitError}
          </p>
        ) : null}

        <Button disabled={!vm.canGenerate || vm.isGenerating} type="submit">
          {vm.isGenerating
            ? tDefault('admin.aiOrderingEval.form.generating', 'Generating…')
            : tDefault('admin.aiOrderingEval.form.generate', 'Generate')}
        </Button>
      </form>

      {vm.isOutdated ? (
        <p className="text-sm font-medium" role="status">
          {tDefault(
            'admin.aiOrderingEval.form.outdated',
            'The settings changed, so the goals were cleared. Generate again.',
          )}
        </p>
      ) : null}

      {vm.batch ? (
        <div className="max-w-3xl space-y-4 wrap-anywhere">
          <EvalCard
            title={tDefault('admin.aiOrderingEval.coverage.title', 'Coverage')}
          >
            <GoalCoverage coverage={vm.batch.coverage} />
          </EvalCard>

          <EvalCard
            title={tDefault(
              'admin.aiOrderingEval.goalsTitle',
              'Goals ({{count}})',
              { count: vm.goals.length },
            )}
          >
            <div className="space-y-2">
              {vm.goals.map((goal, index) => (
                <details
                  key={goal.id}
                  className="rounded-lg bg-muted/60 p-3 text-sm"
                >
                  <summary className="cursor-pointer">
                    {index + 1}.{' '}
                    {goal.view.list
                      ?.map((line) => `${line.name} ×${line.quantity}`)
                      .join(', ') || goal.view.alongTheWay[0]}
                  </summary>
                  <div className="mt-3">
                    <EvalGoalView goal={goal.view} />
                  </div>
                </details>
              ))}
            </div>
          </EvalCard>
        </div>
      ) : null}

      <EvalCard
        className="max-w-3xl"
        title={tDefault(
          'admin.aiOrderingEval.form.modelsStep',
          '4. Choose models and start',
        )}
      >
        {vm.modelsError ? (
          <ErrorState message={vm.modelsError} onRetry={vm.retryModels} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={tDefault(
                'admin.aiOrderingEval.assistantModel',
                'Assistant model',
              )}
              renderControl={(id) => (
                <OptionsSelect
                  id={id}
                  options={modelOptions(vm.defaultAssistantKey)}
                  placeholder={selectModel}
                  value={vm.assistantKey}
                  onValueChange={(key) => {
                    vm.form.setField('assistantKey', key);
                  }}
                />
              )}
            />
            <Field
              label={tDefault('admin.aiOrderingEval.guestModel', 'Guest model')}
              renderControl={(id) => (
                <OptionsSelect
                  id={id}
                  options={modelOptions(vm.defaultSimulatorKey)}
                  placeholder={selectModel}
                  value={vm.simulatorKey}
                  onValueChange={(key) => {
                    vm.form.setField('simulatorKey', key);
                  }}
                />
              )}
            />
            <Field
              label={tDefault(
                'admin.aiOrderingEval.pickMode.label',
                'How the guest picks options',
              )}
              renderControl={(id) => (
                <OptionsSelect
                  id={id}
                  options={Object.entries(EVAL_PICK_MODE_LABELS).map(
                    ([value, label]) => ({
                      value,
                      label: tDefault(label.key, label.fallback),
                    }),
                  )}
                  value={vm.form.values.pickMode}
                  onValueChange={(mode) => {
                    vm.form.setField('pickMode', mode as EvalPickMode);
                  }}
                />
              )}
            />
          </div>
        )}

        {vm.batch ? (
          <Button
            disabled={!vm.canStart || vm.form.isSubmitting}
            onClick={() => void vm.start()}
          >
            {vm.form.isSubmitting
              ? tDefault('admin.aiOrderingEval.form.starting', 'Starting…')
              : tDefault('admin.aiOrderingEval.form.start', 'Start')}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            {tDefault(
              'admin.aiOrderingEval.form.generateFirst',
              'Generate the tests before starting.',
            )}
          </p>
        )}
      </EvalCard>
    </section>
  );
}
