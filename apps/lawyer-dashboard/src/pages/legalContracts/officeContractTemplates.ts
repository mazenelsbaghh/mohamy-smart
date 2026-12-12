import { useEffect, useState } from 'react';
import { useOfficePreferences } from '../../hooks/useOfficePreferences';
import api from '../../APIs/api';

export type OfficeContractTemplate = {
  id: string;
  title: string;
  contractTypeCode: string;
  clauses: string;
};

export function useContractTemplates() {
  const { saved: favorites } = useOfficePreferences('templates');
  const [templates, setTemplates] = useState<OfficeContractTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    api.get<{ data: OfficeContractTemplate[] }>('/LegalContracts/templates', { signal: request.signal })
      .then(({ data }) => {
        setTemplates(data.data);
        setFailed(false);
      })
      .catch(() => { if (!request.signal.aborted) setFailed(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [reload]);

  return {
    templates: [...templates].sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id))),
    favorites, setTemplates, loading, failed,
    retry: () => { setLoading(true); setFailed(false); setReload(count => count + 1); },
  };
}

export function lastOpenedContractKey(userId: string) {
  return 'lawyer:last-contract:' + userId;
}
