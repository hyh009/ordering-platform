import { useAppTranslation } from '@/app/i18n';
import {
  AI_ORDERING_EVAL_GRADE_LIMITS,
  AI_ORDERING_EVAL_NO_PRODUCT,
  aiOrderingEvalProblemLevels,
  EVAL_PROBLEM_LEVEL_LABELS,
} from '@/models/aiOrderingEval';
import { Field } from '@/shared/components/form/Field';
import { OptionsSelect } from '@/shared/components/form/OptionsSelect';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/ui/button';
import { Input } from '@/shared/components/ui/input';
import { Textarea } from '@/shared/components/ui/textarea';

import type {
  EvalProblemFormValues,
  EvalProblemLevel,
  EvalProblemSide,
  EvalProblemType,
} from '@/models/aiOrderingEval';
import type { FormState } from '@/shared/hooks/useFormState';

export function EvalProblemFormModal({
  isNew,
  isSaving,
  form,
  problemTypes,
  products,
  onClose,
  onSave,
}: {
  isNew: boolean;
  /** Nothing can be changed, sent or closed while a save is on its way. */
  isSaving: boolean;
  form: FormState<EvalProblemFormValues>;
  problemTypes: EvalProblemType[];
  products: { id: string; name: string }[];
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const { tDefault } = useAppTranslation();
  const { values, fieldErrors, submitError } = form;
  const type = problemTypes.find(({ id }) => id === values.type);

  return (
    <Modal
      isOpen
      title={
        isNew
          ? tDefault('admin.aiOrderingEval.grading.add', 'Add problem')
          : tDefault('admin.aiOrderingEval.grading.edit', 'Edit problem')
      }
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void onSave();
        }}
      >
        <fieldset className="min-w-0 space-y-1" disabled={isSaving}>
          <Field
            label={tDefault(
              'admin.aiOrderingEval.grading.form.type',
              'Problem',
            )}
            error={fieldErrors.type}
            renderControl={(id) => (
              <OptionsSelect
                id={id}
                disabled={isSaving}
                options={problemTypes.map((option) => ({
                  value: option.id,
                  label: option.name,
                }))}
                value={values.type}
                onValueChange={(value) => {
                  form.setField('type', value);
                  // A product id and a kind's label do not carry over.
                  form.setField('subject', '');
                }}
              />
            )}
          />
          {type?.hasLevels ? (
            <Field
              label={tDefault(
                'admin.aiOrderingEval.grading.form.level',
                'Level',
              )}
              error={fieldErrors.level}
              renderControl={(id) => (
                <OptionsSelect
                  id={id}
                  disabled={isSaving}
                  options={aiOrderingEvalProblemLevels.map((level) => ({
                    value: level,
                    label: tDefault(
                      EVAL_PROBLEM_LEVEL_LABELS[level].key,
                      EVAL_PROBLEM_LEVEL_LABELS[level].fallback,
                    ),
                  }))}
                  value={values.level}
                  onValueChange={(value) => {
                    form.setField('level', value as EvalProblemLevel);
                  }}
                />
              )}
            />
          ) : null}
          <Field
            label={tDefault(
              'admin.aiOrderingEval.grading.form.who',
              'Caused by',
            )}
            error={fieldErrors.who}
            renderControl={(id) => (
              <OptionsSelect
                id={id}
                disabled={isSaving}
                options={[
                  {
                    value: 'assistant',
                    label: tDefault(
                      'admin.aiOrderingEval.speaker.assistant',
                      'Ordering assistant',
                    ),
                  },
                  {
                    value: 'guest',
                    label: tDefault(
                      'admin.aiOrderingEval.speaker.guest',
                      'Simulated guest',
                    ),
                  },
                ]}
                value={values.who}
                onValueChange={(value) => {
                  form.setField('who', value as EvalProblemSide);
                }}
              />
            )}
          />
          {type?.countedPer === 'product' ? (
            <Field
              label={tDefault(
                'admin.aiOrderingEval.grading.form.product',
                'Product',
              )}
              error={fieldErrors.subject}
              renderControl={(id) => (
                <OptionsSelect
                  id={id}
                  disabled={isSaving}
                  options={[
                    {
                      value: AI_ORDERING_EVAL_NO_PRODUCT,
                      label: tDefault(
                        'admin.aiOrderingEval.grading.form.noProduct',
                        'No one product',
                      ),
                    },
                    ...products.map((product) => ({
                      value: product.id,
                      label: product.name,
                    })),
                  ]}
                  value={values.subject || AI_ORDERING_EVAL_NO_PRODUCT}
                  onValueChange={(value) => {
                    form.setField('subject', value);
                  }}
                />
              )}
            />
          ) : null}
          {type?.countedPer === 'kind' ? (
            <Field
              label={tDefault(
                'admin.aiOrderingEval.grading.form.kind',
                'Kind of problem (same name counts once)',
              )}
              error={fieldErrors.subject}
              renderControl={(id) => (
                <Input
                  id={id}
                  aria-invalid={Boolean(fieldErrors.subject)}
                  maxLength={AI_ORDERING_EVAL_GRADE_LIMITS.subjectLength}
                  value={values.subject}
                  onChange={(event) => {
                    form.setField('subject', event.target.value);
                  }}
                />
              )}
            />
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                [
                  'firstTurn',
                  tDefault(
                    'admin.aiOrderingEval.grading.form.firstTurn',
                    'First turn',
                  ),
                ],
                [
                  'lastTurn',
                  tDefault(
                    'admin.aiOrderingEval.grading.form.lastTurn',
                    'Last turn',
                  ),
                ],
              ] as const
            ).map(([name, label]) => (
              <Field
                key={name}
                label={label}
                error={fieldErrors[name]}
                renderControl={(id) => (
                  <Input
                    id={id}
                    aria-invalid={Boolean(fieldErrors[name])}
                    max={AI_ORDERING_EVAL_GRADE_LIMITS.turnNumber}
                    min={1}
                    type="number"
                    value={values[name]}
                    onChange={(event) => {
                      form.setField(name, event.target.value);
                    }}
                  />
                )}
              />
            ))}
          </div>
          <Field
            label={tDefault(
              'admin.aiOrderingEval.grading.form.reason',
              'Reason',
            )}
            error={fieldErrors.reason}
            renderControl={(id) => (
              <Textarea
                id={id}
                aria-invalid={Boolean(fieldErrors.reason)}
                maxLength={AI_ORDERING_EVAL_GRADE_LIMITS.reasonLength}
                value={values.reason}
                onChange={(event) => {
                  form.setField('reason', event.target.value);
                }}
              />
            )}
          />

          {submitError ? (
            <p className="text-sm font-medium text-destructive" role="alert">
              {submitError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {tDefault('common.actions.cancel', 'Cancel')}
            </Button>
            <Button disabled={isSaving} type="submit">
              {tDefault('common.actions.save', 'Save')}
            </Button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
