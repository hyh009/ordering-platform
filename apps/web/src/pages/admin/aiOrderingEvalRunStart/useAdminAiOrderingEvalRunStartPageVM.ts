import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useStore } from 'zustand';

import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import { useEvalStorePicker } from '@/features/admin/aiOrderingEval/components/storePicker/useEvalStorePicker';
import { createEvalLibraryRuntime } from '@/features/admin/aiOrderingEval/library/list/runtime';
import { createEvalStartRunRuntime } from '@/features/admin/aiOrderingEval/startRun/runtime';
import {
  buildEvalMenuNames,
  keepSharedEvalGroupIds,
  toDefaultEvalGroupIds,
  toEvalGoalView,
  toEvalModelKey,
  toGenerateEvalGoalsRequest,
} from '@/models/aiOrderingEval';
import { languageToLocale } from '@/models/metadata';

import { handleAdminFailure } from '../adminFailureFeedback';
import {
  createAiOrderingEvalRunStartLibraryCommands,
  createAiOrderingEvalRunStartPageCommands,
} from './aiOrderingEvalRunStartPage.commands';
import { useEvalRunStartForm } from './useEvalRunStartForm';

function createContext() {
  const { actions, store } = createEvalStartRunRuntime();

  return {
    commands: createAiOrderingEvalRunStartPageCommands(actions),
    store,
  };
}

function createLibraryContext() {
  const { actions, store } = createEvalLibraryRuntime();

  return {
    commands: createAiOrderingEvalRunStartLibraryCommands(actions),
    store,
  };
}

export function useAdminAiOrderingEvalRunStartPageVM() {
  const [{ commands, store }] = useState(createContext);
  const navigate = useNavigate();
  const { language } = useAppTranslation();
  const locale = languageToLocale(language);
  const [searchParams] = useSearchParams();
  const form = useEvalRunStartForm({
    organizationId: searchParams.get('organizationId') ?? '',
    storeId: searchParams.get('storeId') ?? '',
  });
  const { organizationId, storeId, count, includeSoldOut, tickedGroupIds } =
    form.values;

  const models = useStore(store, (state) => state.models);
  const modelsError = useStore(store, (state) => state.modelsError);
  const batch = useStore(store, (state) => state.batch);
  const isOutdated = useStore(store, (state) => state.isOutdated);
  const isGenerating = useStore(store, (state) => state.isGenerating);

  const picker = useEvalStorePicker({ organizationId, storeId });

  // A fresh list per store, so another store's groups never show under this one.
  const library = useMemo(
    () => ({ storeId, ...createLibraryContext() }),
    [storeId],
  );
  const rules = useStore(library.store, (state) => state.rules);
  const groups = useStore(library.store, (state) => state.groups);
  const isLibraryLoaded = useStore(library.store, (state) => state.isLoaded);
  const libraryError = useStore(library.store, (state) => state.error);

  const loadModels = useCallback(async () => {
    await commands.loadModels();
  }, [commands]);

  const loadLibrary = useCallback(async () => {
    if (library.storeId) await library.commands.loadLibrary(library.storeId);
  }, [library]);

  // A run that starts after the page was left must not pull the reader back.
  const isShown = useRef(true);

  useEffect(() => {
    isShown.current = true;
    void loadModels();
    return () => {
      isShown.current = false;
    };
  }, [loadModels]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const groupIds = tickedGroupIds ?? toDefaultEvalGroupIds(groups);
  const selectedGroupIds = groups
    .map((group) => group.id)
    .filter((id) => groupIds.includes(id));

  // What the goals are drawn with: changing any of it drops the batch.
  const changeStore = (nextStoreId: string) => {
    if (nextStoreId === storeId) return;

    commands.discardBatch();
    form.setField(
      'tickedGroupIds',
      tickedGroupIds && keepSharedEvalGroupIds(tickedGroupIds, groups),
    );
    form.setField('storeId', nextStoreId);
  };

  const changeOrganization = (nextOrganizationId: string) => {
    if (nextOrganizationId === organizationId) return;

    form.setField('organizationId', nextOrganizationId);
    changeStore('');
  };

  const changeCount = (value: string) => {
    commands.discardBatch();
    form.setField('count', value);
  };

  const changeIncludeSoldOut = (value: boolean) => {
    commands.discardBatch();
    form.setField('includeSoldOut', value);
  };

  const toggleGroup = (groupId: string, isTicked: boolean) => {
    commands.discardBatch();
    form.setField(
      'tickedGroupIds',
      isTicked
        ? [...groupIds, groupId]
        : groupIds.filter((id) => id !== groupId),
    );
  };

  const generate = async () => {
    form.resetErrors();

    const result = await commands.generateGoals(
      toGenerateEvalGoalsRequest({
        storeId,
        count,
        includeSoldOut,
        groupIds: selectedGroupIds,
      }),
    );

    if (result.status !== 'failed') return;

    handleAdminFailure(result, {
      form: {
        setSubmitError: form.setSubmitError,
        setFieldErrors: form.setFieldErrors,
      },
    });
  };

  const modelByKey = (key: string) =>
    models?.models.find((model) => toEvalModelKey(model) === key);
  const defaultKey = (role: 'assistant' | 'simulator') => {
    const choice = models?.defaults[role];

    return choice ? toEvalModelKey(choice) : '';
  };
  const assistant = modelByKey(
    form.values.assistantKey ?? defaultKey('assistant'),
  );
  const simulator = modelByKey(
    form.values.simulatorKey ?? defaultKey('simulator'),
  );

  const start = async () => {
    if (!batch || !assistant || !simulator) return;

    form.setIsSubmitting(true);
    const result = await commands.startRun(
      batch,
      { assistant, simulator },
      form.values.pickMode,
    );
    form.setIsSubmitting(false);

    if (result.status === 'failed') {
      handleAdminFailure(result);
      return;
    }

    if (!isShown.current) return;

    void navigate(PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(result.runId));
  };

  const goals = useMemo(() => {
    if (!batch) return [];

    const names = buildEvalMenuNames(batch.menu, locale);

    return batch.goals.map((goal) => ({
      id: goal.id,
      view: toEvalGoalView(goal, names),
    }));
  }, [batch, locale]);

  return {
    picker,
    form,
    changeOrganization,
    changeStore,
    changeCount,
    changeIncludeSoldOut,
    rules,
    groups,
    selectedGroupIds,
    toggleGroup,
    isLibraryLoaded,
    libraryError,
    retryLibrary: loadLibrary,
    models: models?.models ?? [],
    defaultAssistantKey: defaultKey('assistant'),
    defaultSimulatorKey: defaultKey('simulator'),
    assistantKey: assistant ? toEvalModelKey(assistant) : '',
    simulatorKey: simulator ? toEvalModelKey(simulator) : '',
    modelsError,
    retryModels: loadModels,
    batch,
    goals,
    isOutdated,
    isGenerating,
    canGenerate: isLibraryLoaded && selectedGroupIds.length > 0,
    canStart: Boolean(batch?.goals.length && assistant && simulator),
    generate,
    start,
  };
}
