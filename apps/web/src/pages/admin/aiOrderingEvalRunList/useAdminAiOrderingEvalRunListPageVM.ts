import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useStore } from 'zustand';

import { PATHS } from '@/app/routing/paths';
import { createEvalRunListRuntime } from '@/features/admin/aiOrderingEval/runs/list/runtime';
import { getOffsetPageInfo } from '@/shared/utils/offsetPagination';

import { handleAdminFailure } from '../adminFailureFeedback';
import { createAiOrderingEvalRunListPageCommands } from './aiOrderingEvalRunListPage.commands';

const PAGE_PARAM = 'page';
const PAGE_SIZE = 20;

function parsePage(value: string | null): number {
  const parsed = value !== null ? Number.parseInt(value, 10) : Number.NaN;
  return Number.isNaN(parsed) || parsed < 1 ? 1 : parsed;
}

function createContext() {
  const { actions, store } = createEvalRunListRuntime();

  return {
    commands: createAiOrderingEvalRunListPageCommands(actions),
    store,
  };
}

export function useAdminAiOrderingEvalRunListPageVM() {
  const [{ commands, store }] = useState(createContext);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePage(searchParams.get(PAGE_PARAM));

  const runs = useStore(store, (state) => state.runs);
  const total = useStore(store, (state) => state.total);
  const isLoading = useStore(store, (state) => state.isLoading);
  const error = useStore(store, (state) => state.error);

  const setPage = useCallback(
    (nextPage: number) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set(PAGE_PARAM, String(nextPage));
          return params;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // With nothing on screen the page shows the store's error; over rows already
  // shown, a toast is the only place left for it.
  const load = useCallback(async () => {
    const result = await commands.loadRuns({ page, pageSize: PAGE_SIZE });

    if (result.status === 'failed' && store.getState().runs.length > 0) {
      handleAdminFailure(result);
    }
  }, [commands, page, store]);

  useEffect(() => {
    void load();
  }, [load]);

  const startRun = useCallback(() => {
    void navigate(PATHS.SUPER_ADMIN.AI_EVAL_RUN_NEW);
  }, [navigate]);

  const openRun = useCallback(
    (runId: string) => {
      void navigate(PATHS.SUPER_ADMIN.AI_EVAL_RUN_DETAIL_BUILD(runId));
    },
    [navigate],
  );

  return {
    openRun,
    runs,
    totalPages: getOffsetPageInfo({
      total,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    }).totalPages,
    page,
    isLoading,
    error,
    setPage,
    retry: load,
    startRun,
  };
}
