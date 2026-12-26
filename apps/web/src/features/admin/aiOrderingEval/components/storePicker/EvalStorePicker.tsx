import { useAppTranslation } from '@/app/i18n';
import { Field } from '@/shared/components/form/Field';
import { SearchableSelect } from '@/shared/components/form/SearchableSelect';

import type { EvalStorePickerState } from './useEvalStorePicker';

export function EvalStorePicker({
  picker,
  organizationId,
  storeId,
  storeError,
  onOrganizationChange,
  onStoreChange,
}: {
  picker: EvalStorePickerState;
  organizationId: string;
  storeId: string;
  storeError?: string;
  onOrganizationChange: (organizationId: string) => void;
  onStoreChange: (storeId: string) => void;
}) {
  const { tDefault } = useAppTranslation();
  const loadingMessage = tDefault('common.loading', 'Loading…');
  const emptyMessage = tDefault(
    'admin.aiOrderingEval.form.noResults',
    'No results found.',
  );

  return (
    <>
      {picker.error ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {picker.error}
        </p>
      ) : null}

      <Field
        label={tDefault('admin.organizations.singular', 'Organization')}
        renderControl={(id) => (
          <SearchableSelect
            id={id}
            emptyMessage={emptyMessage}
            hasMore={picker.hasMoreOrganizations}
            isLoading={picker.isLoadingOrganizations}
            loadingMessage={loadingMessage}
            options={picker.organizationOptions}
            searchValue={picker.organizationSearch}
            selectedOption={picker.selectedOrganizationOption}
            value={organizationId}
            onLoadMore={picker.loadMoreOrganizations}
            onSearchChange={picker.setOrganizationSearch}
            onValueChange={onOrganizationChange}
          />
        )}
      />

      <Field
        label={tDefault('admin.stores.store', 'Store')}
        error={storeError}
        renderControl={(id) => (
          <SearchableSelect
            id={id}
            aria-invalid={Boolean(storeError)}
            disabled={!organizationId}
            emptyMessage={emptyMessage}
            isLoading={picker.isLoadingStores}
            loadingMessage={loadingMessage}
            options={picker.storeOptions}
            searchValue={picker.storeSearch}
            selectedOption={picker.selectedStoreOption}
            value={storeId}
            onSearchChange={picker.setStoreSearch}
            onValueChange={onStoreChange}
          />
        )}
      />
    </>
  );
}
