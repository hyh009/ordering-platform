import { useAppTranslation } from '@/app/i18n';
import {
  AI_ORDERING_EVAL_MAX_ORDER_SIZE,
  CUSTOM_EVAL_RULE_KINDS,
  EVAL_RULE_KIND_LABELS,
} from '@/models/aiOrderingEval';
import { Field } from '@/shared/components/form/Field';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Checkbox } from '@/shared/components/ui/checkbox';
import { Input } from '@/shared/components/ui/input';
import { Textarea } from '@/shared/components/ui/textarea';

import type { EvalRuleFormValues } from '@/models/aiOrderingEval';
import type { FormState } from '@/shared/hooks/useFormState';

export function EvalRuleFormModal({
  isNew,
  form,
  onClose,
  onSave,
}: {
  isNew: boolean;
  form: FormState<EvalRuleFormValues>;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const { tDefault } = useAppTranslation();
  const { values, fieldErrors, submitError } = form;

  const sizeField = (name: 'min' | 'max', label: string) => (
    <Field
      label={label}
      error={fieldErrors[name]}
      renderControl={(id) => (
        <Input
          id={id}
          aria-invalid={Boolean(fieldErrors[name])}
          max={AI_ORDERING_EVAL_MAX_ORDER_SIZE}
          min={1}
          type="number"
          value={values[name]}
          onChange={(event) => {
            form.setField(name, event.target.value);
          }}
        />
      )}
    />
  );

  return (
    <Modal
      isOpen
      title={
        isNew
          ? tDefault('admin.aiOrderingEval.library.newRule', 'New rule')
          : tDefault('admin.aiOrderingEval.library.editRule', 'Edit rule')
      }
      onClose={onClose}
    >
      <form
        className="space-y-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
      >
        <fieldset className="space-y-1 text-sm">
          <legend className="font-medium">
            {tDefault('admin.aiOrderingEval.library.kind', 'Kind')}
          </legend>
          {CUSTOM_EVAL_RULE_KINDS.map((kind) => (
            <label key={kind} className="flex items-center gap-2">
              <input
                checked={values.kind === kind}
                name="rule-kind"
                type="radio"
                onChange={() => {
                  form.setField('kind', kind);
                }}
              />
              {tDefault(
                EVAL_RULE_KIND_LABELS[kind].key,
                EVAL_RULE_KIND_LABELS[kind].fallback,
              )}
            </label>
          ))}
        </fieldset>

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

        {values.kind === 'instruction' ? (
          <>
            <Field
              label={tDefault(
                'admin.aiOrderingEval.library.sentence',
                'What the guest does',
              )}
              description={tDefault(
                'admin.aiOrderingEval.library.sentenceNote',
                'One sentence. It must not change what the guest ends up with.',
              )}
              error={fieldErrors.text}
              renderControl={(id) => (
                <Textarea
                  id={id}
                  aria-invalid={Boolean(fieldErrors.text)}
                  value={values.text}
                  onChange={(event) => {
                    form.setField('text', event.target.value);
                  }}
                />
              )}
            />
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={values.needsOptions}
                onChange={(event) => {
                  form.setField('needsOptions', event.target.checked);
                }}
              />
              {tDefault(
                'admin.aiOrderingEval.library.needsOptions',
                'Only for orders with an option to choose',
              )}
            </label>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {sizeField(
              'min',
              tDefault('admin.aiOrderingEval.library.atLeast', 'At least'),
            )}
            {sizeField(
              'max',
              tDefault('admin.aiOrderingEval.library.atMost', 'At most'),
            )}
          </div>
        )}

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
