import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useStore } from 'zustand';

import { feedbackCommands } from '@/app/global/feedback/feedback.commands';
import { useAppTranslation } from '@/app/i18n';
import { PATHS } from '@/app/routing/paths';
import { createEvalRunDetailRuntime } from '@/features/admin/aiOrderingEval/runs/detail/runtime';
import {
  buildEvalMenuNames,
  isEvalStatusActive,
  shouldPollEvalRun,
  toEvalCartMatchRate,
  toEvalGoalView,
} from '@/models/aiOrderingEval';
import { languageToLocale } from '@/models/metadata';

import { handleAdminFailure } from '../adminFailureFeedback';
import { createAiOrderingEvalRunDetailPageCommands } from './aiOrderingEvalRunDetailPage.commands';

const POLL_MS = 4000;

function createContext() {
  const { actions, store } = createEvalRunDetailRuntime();

  return {
    commands: createAiOrderingEvalRunDetailPageCommands(actions),
    store,
  };
}

export function useAdminAiOrderingEvalRunDetailPageVM() {
  const [{ commands, store }] = useState(createContext);
  const navigate = useNavigate();
  const { tDefault, language } = useAppTranslation();
  const locale = languageToLocale(language);
  const runId = useParams<{ runId: string }>().runId ?? '';

  const stored = useStore(store, (state) => state.run);
  const isLoading = useStore(store, (state) => state.isLoading);
  const error = useStore(store, (state) => state.error);
  // The route changes under this page on a rerun: never show the last run.
  const run = stored?.id === runId ? stored : null;
  const isActive = run ? isEvalStatusActive(run.status) : false;
  const shouldPoll = run ? shouldPollEvalRun(run) : false;

  const [isCancelling, setIsCancelling] = useState(false);
  const [isRerunning, setIsRerunning] = useState(false);
  const [isStartingGrading, setIsStartingGrading] = useState(false);
  // The filter belongs to the run it was set on: a rerun reuses this page.
  const [filteredRunId, setFilteredRunId] = useState<string | null>(null);
  const onlyDiffering = filteredRunId === runId;
  const setOnlyDiffering = useCallback(
    (value: boolean) => {
      setFilteredRunId(value ? runId : null);
    },
    [runId],
  );

  const load = useCallback(async () => {
    await commands.loadRun(runId);
  }, [commands, runId]);

  // The run on screen, so a late answer for another one is not acted on.
  const shownRunId = useRef<string | null>(null);

  useEffect(() => {
    shownRunId.current = runId;
    void load();
    return () => {
      shownRunId.current = null;
    };
  }, [load, runId]);

  // The next read is scheduled only once the last has answered, so reads never
  // overlap. A failed one is retried in silence.
  useEffect(() => {
    if (!shouldPoll) return;

    let stopped = false;
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(() => {
        void commands.refreshRun(runId).then(() => {
          if (!stopped) schedule();
        });
      }, POLL_MS);
    };

    schedule();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [commands, runId, shouldPoll]);

  const cancelRun = useCallback(async () => {
    const confirmed = await feedbackCommands.confirm({
      title: tDefault('admin.aiOrderingEval.cancelTitle', 'Cancel this run?'),
      message: tDefault(
        'admin.aiOrderingEval.cancelMessage',
        'The conversation in progress stops and the rest never start.',
      ),
    });

    if (!confirmed) return;

    setIsCancelling(true);
    const result = await commands.cancelRun(
      runId,
      () => shownRunId.current === runId,
    );
    setIsCancelling(false);

    if (result.status === 'failed') {
      handleAdminFailure(result);
    }
  }, [commands, runId, tDefault]);

  const rerunRun = useCallback(async () => {
    setIsRerunning(true);
    const result = await commands.rerunRun(runId);
    setIsRerunning(false);

    if (result.status === 'failed') {
      handleAdminFailure(result);
      return;
    }

    // Left the run while the rerun was starting: stay where the reader went.
    if (shownRunId.current !== runId) return;

    void navigate(PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(result.runId));
  }, [commands, navigate, runId]);

  const startGrading = useCallback(async () => {
    setIsStartingGrading(true);
    const result = await commands.startGrading(
      runId,
      () => shownRunId.current === runId,
    );
    setIsStartingGrading(false);

    if (result.status === 'failed') {
      handleAdminFailure(result);
    }
  }, [commands, runId]);

  const openConversation = useCallback(
    (conversationId: string) => {
      void navigate(
        PATHS.SUPER_ADMIN.AI_EVAL_CONVERSATION_BUILD(runId, conversationId),
      );
    },
    [navigate, runId],
  );

  const rows = useMemo(() => {
    if (!run) return [];

    const names = buildEvalMenuNames(run.menu, locale);

    return run.conversations.map((conversation) => ({
      conversation,
      // The goals are the run's own, in the order of its conversations.
      goal: toEvalGoalView(run.goals[conversation.index]!, names),
    }));
  }, [run, locale]);

  return {
    run,
    rows: onlyDiffering
      ? rows.filter((row) => row.conversation.cartGrade === 'fail')
      : rows,
    differingCount: rows.filter((row) => row.conversation.cartGrade === 'fail')
      .length,
    cartMatchRate: toEvalCartMatchRate(run?.conversations ?? []),
    onlyDiffering,
    setOnlyDiffering,
    isActive,
    isLoading,
    error,
    isCancelling,
    isRerunning,
    isStartingGrading,
    retry: load,
    openConversation,
    cancelRun,
    rerunRun,
    startGrading,
  };
}
