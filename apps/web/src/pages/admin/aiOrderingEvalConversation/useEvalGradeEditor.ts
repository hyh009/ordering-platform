import { useCallback, useEffect, useRef, useState } from 'react';

import { useAppTranslation } from '@/app/i18n';
import {
  AI_ORDERING_EVAL_NO_PRODUCT,
  EMPTY_EVAL_PROBLEM_FORM,
  fromEvalProblemForm,
  toEvalGradeRequest,
  toEvalProblemForm,
} from '@/models/aiOrderingEval';

import { handleAdminFailure } from '../adminFailureFeedback';
import { useEvalProblemForm } from './useEvalProblemForm';

import type { EvalGradeFieldErrors } from '@/features/admin/aiOrderingEval/conversations/mutations/commands';
import type {
  EvalConversationDetail,
  EvalProblemType,
  SaveAiOrderingEvalGradeRequest,
} from '@/models/aiOrderingEval';
import type { createAiOrderingEvalConversationPageCommands } from './aiOrderingEvalConversationPage.commands';

/** The errors of one problem of the request, by the form's field names. */
function toProblemFieldErrors(
  errors: EvalGradeFieldErrors | undefined,
  position: number,
) {
  const prefix = `problems.${position}.`;

  return Object.fromEntries(
    Object.entries(errors ?? {}).flatMap(([path, message]) =>
      path.startsWith(prefix) ? [[path.slice(prefix.length), message]] : [],
    ),
  );
}

/** The admin's changes to the conversation's grading, and the problem form. */
export function useEvalGradeEditor({
  commands,
  runId,
  conversation,
  problemTypes,
}: {
  commands: ReturnType<typeof createAiOrderingEvalConversationPageCommands>;
  runId: string;
  conversation: EvalConversationDetail | null;
  problemTypes: EvalProblemType[];
}) {
  const { tDefault } = useAppTranslation();
  const form = useEvalProblemForm();
  const [isSaving, setIsSaving] = useState(false);
  // The form belongs to the conversation it was opened on. `index` is the
  // problem being changed; null adds one.
  const [editing, setEditing] = useState<{
    conversationId: string;
    index: number | null;
  } | null>(null);
  const openEditor =
    editing && editing.conversationId === conversation?.id ? editing : null;

  // While saving, the form cannot be closed or sent again.
  const savingRef = useRef(false);
  // The conversation on screen, so a late failure is not lost on a hidden form.
  const shownId = useRef<string | null>(null);

  useEffect(() => {
    shownId.current = conversation?.id ?? null;
    return () => {
      shownId.current = null;
    };
  }, [conversation?.id]);

  const save = async (request: SaveAiOrderingEvalGradeRequest) => {
    if (!conversation || savingRef.current) return null;

    savingRef.current = true;
    setIsSaving(true);
    const result = await commands.saveGrade(runId, conversation.id, request);
    setIsSaving(false);
    savingRef.current = false;
    return result;
  };

  const change = async (request: SaveAiOrderingEvalGradeRequest) => {
    const result = await save(request);

    if (result?.status === 'failed') handleAdminFailure(result);
  };

  const openProblem = (index: number | null) => {
    if (!conversation) return;

    const problem =
      index === null ? undefined : conversation.grading.problems?.[index];

    form.reset(
      problem
        ? toEvalProblemForm(problem)
        : { ...EMPTY_EVAL_PROBLEM_FORM, type: problemTypes[0]?.id ?? '' },
    );
    setEditing({ conversationId: conversation.id, index });
  };

  const closeProblem = useCallback(() => {
    if (!savingRef.current) setEditing(null);
  }, []);

  const saveProblem = async () => {
    const type = problemTypes.find(({ id }) => id === form.values.type);

    if (!conversation || !openEditor || !type) return;

    form.resetErrors();

    if (type.countedPer === 'kind' && !form.values.subject.trim()) {
      form.setFieldErrors({
        subject: tDefault(
          'admin.aiOrderingEval.grading.form.kindRequired',
          'Name the kind of problem.',
        ),
      });
      return;
    }

    const problem = fromEvalProblemForm(
      {
        ...form.values,
        // A conversation-wide type has no subject to send.
        subject:
          type.countedPer === 'conversation'
            ? ''
            : type.countedPer === 'product'
              ? form.values.subject || AI_ORDERING_EVAL_NO_PRODUCT
              : form.values.subject,
      },
      type.hasLevels,
    );
    const request = toEvalGradeRequest(conversation.grading);
    const { index } = openEditor;
    const result = await save({
      ...request,
      problems:
        index === null
          ? [...request.problems, problem]
          : request.problems.map((current, i) =>
              i === index ? problem : current,
            ),
    });

    if (!result) return;

    if (result.status === 'failed') {
      // The page moved on: the form is hidden, so say it globally.
      if (shownId.current !== conversation.id) {
        setEditing(null);
        handleAdminFailure(result);
        return;
      }

      const position = index ?? request.problems.length;

      handleAdminFailure(
        {
          ...result,
          fieldErrors: toProblemFieldErrors(result.fieldErrors, position),
        },
        {
          form: {
            setSubmitError: form.setSubmitError,
            setFieldErrors: form.setFieldErrors,
          },
        },
      );
      return;
    }

    setEditing(null);
  };

  const deleteProblem = async (index: number) => {
    if (!conversation) return;

    const request = toEvalGradeRequest(conversation.grading);

    await change({
      ...request,
      problems: request.problems.filter((_, i) => i !== index),
    });
  };

  const toggleGuestValid = async () => {
    if (!conversation) return;

    const request = toEvalGradeRequest(conversation.grading);

    // Unsaid reads as not the guest's doing, so the first press says it is.
    await change({ ...request, guestValid: request.guestValid === false });
  };

  const backToModel = async () => {
    if (!conversation) return;

    setIsSaving(true);
    const result = await commands.clearGrade(runId, conversation.id);
    setIsSaving(false);

    if (result.status === 'failed') handleAdminFailure(result);
  };

  return {
    problemForm: form,
    isSavingGrade: isSaving,
    editingProblem: openEditor ? { isNew: openEditor.index === null } : null,
    openProblem,
    closeProblem,
    saveProblem,
    deleteProblem,
    toggleGuestValid,
    backToModel,
  };
}
