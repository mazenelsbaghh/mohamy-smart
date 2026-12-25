import { useEffect, useReducer, useState } from 'react';
import api from '../APIs/api';
import { API_ROUTES } from '../APIs/routes';
import { useDebouncedSearch } from './useDebouncedSearch';
import { normalizeCaseSearchQueryForApi } from '../pages/cases/caseSearch';
import { normalizeClientSearch } from '../pages/clients/clientSearch';
import type { TLoading } from '../types/types';

type OfficeRecordsResult<T> = {
  requestKey: string;
  filterKey: string;
  items: T[];
  pages: number;
  loading: TLoading;
};

export function useOfficeRecords<T>(resource: 'Case' | 'Client' | 'LegalContracts', query = '', page = 1, pageSize = 10, enabled = true, isActive?: boolean) {
  const normalize = resource === 'Case' ? normalizeCaseSearchQueryForApi : resource === 'Client' ? normalizeClientSearch : (text: string) => text.trim();
  const search = normalize(useDebouncedSearch(query));
  const searchPending = normalize(query.trim()) !== search;
  const [revision, retry] = useReducer(value => value + 1, 0);
  const filterKey = JSON.stringify([resource, search, pageSize, isActive]);
  const requestKey = JSON.stringify([filterKey, page, revision]);
  const [result, setResult] = useState<OfficeRecordsResult<T>>();

  useEffect(() => {
    if (!enabled || searchPending) return;
    const controller = new AbortController();
    setResult(current => ({
      requestKey, filterKey, items: [], loading: 'pending',
      pages: current?.filterKey === filterKey ? current.pages : 0,
    }));
    api.get(resource === 'LegalContracts' ? API_ROUTES.GET_LEGAL_CONTRACTS : '/' + resource, { signal: controller.signal, params: {
      pageNumber: page, isActive, pageSize, searchQuery: search,
    } }).then(({ data }) => {
      if (controller.signal.aborted) return;
      const body = data.data;
      const items = body.items ?? body.data ?? body;
      if (!Array.isArray(items)) throw new Error('Invalid records');
      setResult({ requestKey, filterKey, items, pages: body.totalPages ?? 1, loading: 'succeeded' });
    }).catch(() => {
      if (!controller.signal.aborted) {
        setResult(current => current?.requestKey === requestKey ? { ...current, loading: 'failed' } : current);
      }
    });
    return () => controller.abort();
  }, [resource, page, pageSize, search, requestKey, filterKey, searchPending, enabled, isActive]);

  const matchingFilter = enabled && !searchPending && result?.filterKey === filterKey;
  const current = matchingFilter && result.requestKey === requestKey ? result : undefined;
  return {
    items: current?.items ?? [],
    pages: matchingFilter ? result.pages : 0,
    loading: enabled ? current?.loading ?? 'pending' : 'idle',
    retry,
  };
}
