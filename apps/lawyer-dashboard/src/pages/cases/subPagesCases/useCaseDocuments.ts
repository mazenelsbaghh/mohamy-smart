import { useEffect, useState } from 'react';
import api from '../../../APIs/api';

export type CaseDocument = {
  documentId: string;
  title: string;
  fileType: string;
  sourceType: string;
  hasFile: boolean;
  extractedTextSnippet: string;
  pageNumber?: number;
  totalPages?: number;
};

type DocumentPage = { data: CaseDocument[]; totalPages: number };
type DocumentRead = { caseId: string; page: number; reload: number; documents?: CaseDocument[]; totalPages: number };

export function useCaseDocuments(caseId: string | undefined, page: number) {
  const [read, setRead] = useState<DocumentRead>();
  const [reload, setReload] = useState(0);
  const current = read?.caseId === caseId && read?.page === page && read.reload === reload ? read : undefined;

  useEffect(() => {
    if (!caseId) return;
    const request = new AbortController();
    const attempt = { caseId, page, reload };
    api.get<{ data: DocumentPage }>('/Documents', {
      params: { caseId, pageNumber: page, pageSize: 12 },
      signal: request.signal,
    }).then(({ data: { data: documentPage } }) => {
      if (!request.signal.aborted) {
        setRead({ ...attempt, documents: documentPage.data, totalPages: documentPage.totalPages });
      }
    }).catch(() => {
      if (!request.signal.aborted) {
        setRead(previous => ({ ...attempt, totalPages: previous?.caseId === caseId ? previous.totalPages : 0 }));
      }
    });
    return () => request.abort();
  }, [caseId, page, reload]);

  return {
    documents: current?.documents ?? [],
    loading: Boolean(caseId && !current),
    failure: Boolean(current && !current.documents),
    page,
    totalPages: read && read.caseId === caseId ? read.totalPages ?? 0 : 0,
    refresh: () => setReload(value => value + 1),
  };
}

