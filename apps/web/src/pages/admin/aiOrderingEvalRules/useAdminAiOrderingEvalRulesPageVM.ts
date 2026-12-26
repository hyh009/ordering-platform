import { useCallback, useEffect, useState } from 'react';
import { useStore } from 'zustand';

import { feedbackCommands } from '@/app/global/feedback/feedback.commands';
import { useAppTranslation } from '@/app/i18n';
import { useEvalStorePicker } from '@/features/admin/aiOrderingEval/components/storePicker/useEvalStorePicker';
import { useEvalNames } from '@/features/admin/aiOrderingEval/components/useEvalNames';
import { createEvalLibraryRuntime } from '@/features/admin/aiOrderingEval/library/list/runtime';
import {
  toEvalGroupFormValues,
  toEvalRuleFormValues,
  toSaveEvalGroupRequest,
  toSaveEvalRuleRequest,
} from '@/models/aiOrderingEval';

import { handleAdminFailure } from '../adminFailureFeedback';
import { createAiOrderingEvalRulesPageCommands } from './aiOrderingEvalRulesPage.commands';
import { useEvalGroupForm } from './useEvalGroupForm';
import { useEvalRuleForm } from './useEvalRuleForm';

import type { EvalGroup, EvalRule } from '@/models/aiOrderingEval';

/** The open form. With `id` it replaces that record, without it creates one. */
type Editor = { type: 'rule' | 'group'; id?: string };

function createContext() {
  const { actions, store } = createEvalLibraryRuntime();

  return {
    commands: createAiOrderingEvalRulesPageCommands(actions),
    store,
  };
}

export function useAdminAiOrderingEvalRulesPageVM() {
  const [{ commands, store }] = useState(createContext);
  const { tDefault } = useAppTranslation();
  const { ruleName, groupName } = useEvalNames();

  const rules = useStore(store, (state) => state.rules);
  const groups = useStore(store, (state) => state.groups);
  const isLoaded = useStore(store, (state) => state.isLoaded);
  const error = useStore(store, (state) => state.error);

  const [editor, setEditor] = useState<Editor | null>(null);
  const ruleForm = useEvalRuleForm();
  const groupForm = useEvalGroupForm();

  const picker = useEvalStorePicker({
    organizationId:
      editor?.type === 'group' ? groupForm.values.organizationId : '',
    storeId: editor?.type === 'group' ? groupForm.values.storeId : '',
  });

  const load = useCallback(async () => {
    await commands.loadLibrary();
  }, [commands]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = useCallback(() => {
    setEditor(null);
  }, []);

  const copyName = (name: string) =>
    tDefault('admin.aiOrderingEval.library.copyName', '{{name}} (copy)', {
      name,
    });

  const createRule = () => {
    ruleForm.reset();
    setEditor({ type: 'rule' });
  };

  const editRule = (rule: EvalRule) => {
    const values = toEvalRuleFormValues(rule);

    if (!values) return;

    ruleForm.reset(values);
    setEditor({ type: 'rule', id: rule.id });
  };

  const copyRule = (rule: EvalRule) => {
    const values = toEvalRuleFormValues(rule);

    if (!values) return;

    ruleForm.reset({ ...values, name: copyName(ruleName(rule)) });
    setEditor({ type: 'rule' });
  };

  const createGroup = () => {
    groupForm.reset();
    setEditor({ type: 'group' });
  };

  const editGroup = (group: EvalGroup) => {
    groupForm.reset(toEvalGroupFormValues(group));
    setEditor({ type: 'group', id: group.id });
  };

  const copyGroup = (group: EvalGroup) => {
    groupForm.reset({
      ...toEvalGroupFormValues(group),
      name: copyName(groupName(group)),
    });
    setEditor({ type: 'group' });
  };

  const saveRule = async () => {
    ruleForm.resetErrors();
    ruleForm.setIsSubmitting(true);
    const result = await commands.saveRule(
      toSaveEvalRuleRequest(ruleForm.values),
      editor?.id,
    );
    ruleForm.setIsSubmitting(false);

    if (result.status === 'saved') {
      close();
      return;
    }

    handleAdminFailure(result, {
      form: {
        setSubmitError: ruleForm.setSubmitError,
        setFieldErrors: ruleForm.setFieldErrors,
      },
    });
  };

  const saveGroup = async () => {
    groupForm.resetErrors();
    groupForm.setIsSubmitting(true);
    const result = await commands.saveGroup(
      toSaveEvalGroupRequest(groupForm.values),
      editor?.id,
    );
    groupForm.setIsSubmitting(false);

    if (result.status === 'saved') {
      close();
      return;
    }

    handleAdminFailure(result, {
      form: {
        setSubmitError: groupForm.setSubmitError,
        setFieldErrors: groupForm.setFieldErrors,
      },
    });
  };

  const confirmDelete = async (name: string) =>
    feedbackCommands.confirm({
      title: tDefault('admin.aiOrderingEval.library.deleteTitle', 'Delete?'),
      message: tDefault(
        'admin.aiOrderingEval.library.deleteMessage',
        '“{{name}}” is removed. Past runs keep their goals.',
        { name },
      ),
    });

  const deleteRule = async (rule: EvalRule) => {
    if (!(await confirmDelete(ruleName(rule)))) return;

    const result = await commands.deleteRule(rule.id);

    if (result.status === 'failed') handleAdminFailure(result);
  };

  const deleteGroup = async (group: EvalGroup) => {
    if (!(await confirmDelete(groupName(group)))) return;

    const result = await commands.deleteGroup(group.id);

    if (result.status === 'failed') handleAdminFailure(result);
  };

  return {
    rules,
    groups,
    isLoaded,
    error,
    retry: load,
    picker,
    editor,
    ruleForm,
    groupForm,
    close,
    saveRule,
    saveGroup,
    createRule,
    editRule,
    copyRule,
    deleteRule,
    createGroup,
    editGroup,
    copyGroup,
    deleteGroup,
  };
}
