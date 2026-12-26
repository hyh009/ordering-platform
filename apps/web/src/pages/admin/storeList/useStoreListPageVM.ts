import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from 'zustand';
import { PATHS } from '@/app/routing/paths';
import { createOrganizationStoreListRuntime } from '@/features/admin/organization/stores/list/runtime';
import {
  useOffsetPaginationControls,
  type OffsetPaginationLoadPageInput,
} from '@/shared/hooks/useOffsetPaginationControls';
import { createStoreListPageCommands } from './storeListPage.commands';

function createStoreListPageContext() {
  const { actions, store } = createOrganizationStoreListRuntime();
  const commands = createStoreListPageCommands(actions);

  return { commands, store };
}

export function useStoreListPageVM(organizationId: string) {
  const navigate = useNavigate();
  const [{ commands, store }] = useState(createStoreListPageContext);

  const stores = useStore(store, (state) => state.stores);
  const isLoading = useStore(store, (state) => state.isLoading);
  const error = useStore(store, (state) => state.error);
  const pagination = useStore(store, (state) => state.pagination);

  const loadPage = useCallback(
    async function loadPage({ limit, offset }: OffsetPaginationLoadPageInput) {
      await commands.loadStores(organizationId, { limit, offset });
    },
    [commands, organizationId],
  );

  const { changeLimit, goToPage, page, totalPages } =
    useOffsetPaginationControls({ loadPage, pagination });

  // Initial load (and reload when the organization changes). Page-size and
  // page-number changes go through changeLimit / goToPage, so they are not
  // dependencies here.
  useEffect(() => {
    void loadPage({ limit: pagination.limit, offset: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadPage]);

  const retry = useCallback(() => {
    void loadPage({ limit: pagination.limit, offset: pagination.offset });
  }, [loadPage, pagination.limit, pagination.offset]);

  const goToCreate = useCallback(() => {
    void navigate(PATHS.SUPER_ADMIN.STORE_CREATE_BUILD(organizationId));
  }, [navigate, organizationId]);

  const goToAiConversations = useCallback(
    (storeId: string) => {
      void navigate(PATHS.SUPER_ADMIN.AI_CONVERSATIONS_BUILD(storeId));
    },
    [navigate],
  );

  const goToRunEval = useCallback(
    (storeId: string) => {
      void navigate(
        PATHS.SUPER_ADMIN.AI_EVAL_RUN_NEW_BUILD(organizationId, storeId),
      );
    },
    [navigate, organizationId],
  );

  return {
    changeLimit,
    error,
    goToAiConversations,
    goToCreate,
    goToRunEval,
    goToPage,
    isLoading,
    page,
    pagination,
    retry,
    stores,
    totalPages,
  };
}
