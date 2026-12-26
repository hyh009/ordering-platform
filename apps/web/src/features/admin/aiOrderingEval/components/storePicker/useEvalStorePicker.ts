import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import { useAppTranslation } from '@/app/i18n';
import { createOrganizationDetailCommands } from '@/features/admin/organization/detail/commands';
import { createOrganizationDetailRuntime } from '@/features/admin/organization/detail/runtime';
import { createOrganizationListCommands } from '@/features/admin/organization/list/commands';
import { createOrganizationListRuntime } from '@/features/admin/organization/list/runtime';
import { createOrganizationStoreListCommands } from '@/features/admin/organization/stores/list/commands';
import { createOrganizationStoreListRuntime } from '@/features/admin/organization/stores/list/runtime';
import { getLocalizedText, languageToLocale } from '@/models/metadata';
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue';

const ORGANIZATION_PAGE = 20;
/** The most one list request returns. */
const MAX_LIMIT = 100;

function createOrganizationContext() {
  const list = createOrganizationListRuntime();
  const detail = createOrganizationDetailRuntime();

  return {
    listStore: list.store,
    detailStore: detail.store,
    loadOrganizations: createOrganizationListCommands(list.actions)
      .loadOrganizations,
    loadOrganization: createOrganizationDetailCommands(detail.actions)
      .loadOrganization,
  };
}

function createStoreContext() {
  const { actions, store } = createOrganizationStoreListRuntime();

  return {
    loadStores: createOrganizationStoreListCommands(actions).loadStores,
    store,
  };
}

/**
 * The options of an organization and then store choice: super admins have no
 * list of every store. The values stay with the page.
 */
export function useEvalStorePicker({
  organizationId,
  storeId,
}: {
  organizationId: string;
  storeId: string;
}) {
  const locale = languageToLocale(useAppTranslation().language);

  // Organizations: searched by the server, more on scroll.
  const [organizationContext] = useState(createOrganizationContext);
  const [organizationSearch, setOrganizationSearch] = useState('');
  const [organizationLimit, setOrganizationLimit] = useState(ORGANIZATION_PAGE);
  const keyword = useDebouncedValue(organizationSearch.trim(), 300);
  const organizations = useStore(
    organizationContext.listStore,
    (state) => state.organizations,
  );
  const organizationTotal = useStore(
    organizationContext.listStore,
    (state) => state.pagination.total,
  );
  const isLoadingOrganizations = useStore(
    organizationContext.listStore,
    (state) => state.isLoading,
  );
  const organizationsError = useStore(
    organizationContext.listStore,
    (state) => state.error,
  );
  const selectedOrganization = useStore(
    organizationContext.detailStore,
    (state) => state.organization,
  );

  useEffect(() => {
    void organizationContext.loadOrganizations({
      limit: organizationLimit,
      offset: 0,
      ...(keyword ? { keyword } : {}),
    });
  }, [keyword, organizationContext, organizationLimit]);

  // The chosen one may not be in the searched page, as when it was prefilled.
  useEffect(() => {
    if (organizationId) {
      void organizationContext.loadOrganization(organizationId);
    }
  }, [organizationContext, organizationId]);

  // Stores: a fresh list per organization, so a late answer for the last one
  // cannot land in this one's options.
  const storeContext = useMemo(
    () => ({ organizationId, ...createStoreContext() }),
    [organizationId],
  );
  const stores = useStore(storeContext.store, (state) => state.stores);
  const isLoadingStores = useStore(
    storeContext.store,
    (state) => state.isLoading,
  );
  const storesError = useStore(storeContext.store, (state) => state.error);
  const [storeSearch, setStoreSearch] = useState('');

  useEffect(() => {
    if (storeContext.organizationId) {
      void storeContext.loadStores(storeContext.organizationId, {
        limit: MAX_LIMIT,
        offset: 0,
      });
    }
  }, [storeContext]);

  const loadMoreOrganizations = useCallback(() => {
    setOrganizationLimit((limit) =>
      Math.min(limit + ORGANIZATION_PAGE, MAX_LIMIT),
    );
  }, []);

  const storeOptions = stores.map((store) => ({
    label: getLocalizedText(store.profile.displayName, locale) || store.id,
    value: store.id,
  }));
  const storeQuery = storeSearch.trim().toLowerCase();

  return {
    organizationOptions: organizations.map((organization) => ({
      label: organization.name,
      value: organization.id,
    })),
    selectedOrganizationOption:
      selectedOrganization?.id === organizationId
        ? { label: selectedOrganization.name, value: selectedOrganization.id }
        : null,
    organizationSearch,
    setOrganizationSearch,
    hasMoreOrganizations:
      organizations.length < organizationTotal && organizationLimit < MAX_LIMIT,
    loadMoreOrganizations,
    isLoadingOrganizations,
    storeOptions: storeOptions.filter((option) =>
      option.label.toLowerCase().includes(storeQuery),
    ),
    // A store of an organization not chosen here still shows by its id.
    selectedStoreOption:
      storeOptions.find((option) => option.value === storeId) ??
      (storeId ? { label: storeId, value: storeId } : null),
    storeSearch,
    setStoreSearch,
    isLoadingStores,
    error: organizationsError ?? storesError,
  };
}

export type EvalStorePickerState = ReturnType<typeof useEvalStorePicker>;
