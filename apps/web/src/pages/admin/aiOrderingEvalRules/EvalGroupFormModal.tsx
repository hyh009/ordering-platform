import { useAppTranslation } from '@/app/i18n';
import { EvalStorePicker } from '@/features/admin/aiOrderingEval/components/storePicker/EvalStorePicker';
import { useEvalNames } from '@/features/admin/aiOrderingEval/components/useEvalNames';
import { Field } from '@/shared/components/form/Field';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { Input } from '@/shared/components/ui/input';

import type { EvalStorePickerState } from '@/features/admin/aiOrderingEval/components/storePicker/useEvalStorePicker';
import type { EvalGroupFormValues, EvalRule } from '@/models/aiOrderingEval';
import type { FormState } from '@/shared/hooks/useFormState';

export function EvalGroupFormModal({
  isNew,
  form,
  rules,
  picker,
  onClose,
  onSave,
}: {
  isNew: boolean;
  form: FormState<EvalGroupFormValues>;
  rules: EvalRule[];
  picker: EvalStorePickerState;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const { tDefault } = useAppTranslation();
  const { ruleName } = useEvalNames();
  const { values, fieldErrors, submitError } = form;

  return (
    <Modal
      isOpen
      title={
        isNew
          ? tDefault('admin.aiOrderingEval.library.newGroup', 'New group')
          : tDefault('admin.aiOrderingEval.library.editGroup', 'Edit group')
      }
      onClose={onClose}
    >
      <form
        className="max-h-[70vh] space-y-3 overflow-y-auto p-1"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
      >
        <Field
          label={tDefault('admin.aiOrderingEval.library.name', 'Name')}
          error={fieldErrors.name}
          renderControl={(id) => (
            <Input
              id={id}
              aria-invalid={Boolean(fieldErrors.name)}
              value={values.name}
              onChange={(event) => {
                form.setField('name', event.target.value);
              }}
            />
          )}
        />

        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">
            {tDefault('admin.aiOrderingEval.library.rules', 'Rules')}
          </legend>
          <ul className="max-h-60 overflow-y-auto rounded-lg border border-border p-2">
            {rules.map((rule) => (
              <li key={rule.id}>
                <label className="flex items-center gap-2">
                  <Checkbox
                    checked={values.ruleIds.includes(rule.id)}
                    onChange={(event) => {
                      form.setField(
                        'ruleIds',
                        event.target.checked
                          ? [...values.ruleIds, rule.id]
                          : values.ruleIds.filter((id) => id !== rule.id),
                      );
                    }}
                  />
                  {ruleName(rule)}
                </label>
              </li>
            ))}
          </ul>
          {fieldErrors.ruleIds ? (
            <p className="font-medium text-destructive">
              {fieldErrors.ruleIds}
            </p>
          ) : null}
        </fieldset>

        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">
            {tDefault('admin.aiOrderingEval.library.usableBy', 'Used by')}
          </legend>
          {(['shared', 'store'] as const).map((scope) => (
            <label key={scope} className="flex items-center gap-2">
              <input
                checked={values.scope === scope}
                name="group-scope"
                type="radio"
                onChange={() => {
                  form.setField('scope', scope);
                }}
              />
              {scope === 'shared'
                ? tDefault('admin.aiOrderingEval.library.shared', 'Every store')
                : tDefault(
                    'admin.aiOrderingEval.library.oneStore',
                    'One store',
                  )}
            </label>
          ))}
        </fieldset>

        {values.scope === 'store' ? (
          <EvalStorePicker
            organizationId={values.organizationId}
            picker={picker}
            storeError={fieldErrors.storeId}
            storeId={values.storeId}
            onOrganizationChange={(organizationId) => {
              form.setField('organizationId', organizationId);
              form.setField('storeId', '');
            }}
            onStoreChange={(storeId) => {
              form.setField('storeId', storeId);
            }}
          />
        ) : null}

        {submitError ? (
          <p className="text-sm font-medium text-destructive" role="alert">
            {submitError}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {tDefault('common.actions.cancel', 'Cancel')}
          </Button>
          <Button disabled={form.isSubmitting} type="submit">
            {tDefault('common.actions.save', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
