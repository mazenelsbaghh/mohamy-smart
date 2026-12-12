export const caseTabs = [
  { key: 'details', label: 'نظرة عامة' },
  { key: 'facts', label: 'الوقائع' },
  { key: 'documents', label: 'المستندات' },
  { key: 'history', label: 'النسخ السابقة' },
] as const;

const caseFileTabs = [...caseTabs.map(tab => tab.key), 'analysis', 'summary'] as const;
export type CaseFileTab = typeof caseFileTabs[number];

export function readCaseFileTab(value: unknown): CaseFileTab {
  return caseFileTabs.find(tab => tab === value) ?? 'details';
}

export function caseFilePath(caseId: string, tab: CaseFileTab) {
  return `/cases/${caseId}${tab === 'details' ? '' : '?tab=' + tab}`;
}

function readSearch(value: unknown) {
  return typeof value === 'string' && (value === '' || value.startsWith('?')) ? value : undefined;
}

export type CaseClientOrigin =
  | { kind: 'directory'; clientId: string; directorySearch: string }
  | { kind: 'file'; clientId: string; fileSearch: string; directorySearch?: string };

function readCaseClientOrigin(value: unknown): CaseClientOrigin | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, clientId, directorySearch, fileSearch } = value as Record<string, unknown>;
  if (typeof clientId !== 'string' || !clientId) return;

  const directory = readSearch(directorySearch);
  const file = readSearch(fileSearch);
  if (kind === 'directory' && directory !== undefined) return { kind, clientId, directorySearch: directory };
  if (kind === 'file' && file !== undefined) return { kind, clientId, fileSearch: file, directorySearch: directory };
}

export function readCaseFileOrigin(state: unknown) {
  const origin = state && typeof state === 'object' ? state as Record<string, unknown> : {};
  return {
    caseFileSearch: readSearch(origin.caseFileSearch),
    caseDirectorySearch: readSearch(origin.caseDirectorySearch),
    caseClientOrigin: readCaseClientOrigin(origin.caseClientOrigin),
  };
}

export type CaseWorkflowState = ReturnType<typeof readCaseFileOrigin> & { facts: string };

export function caseFileDestination(caseId: string, state: unknown) {
  const { caseFileSearch, ...caseState } = readCaseFileOrigin(state);
  return {
    to: caseFilePath(caseId, 'details') + (caseFileSearch ?? ''),
    state: caseState,
  };
}

export function caseHistoryDestination(caseId: string, state: unknown) {
  const origin = readCaseFileOrigin(state);
  const search = new URLSearchParams(origin.caseFileSearch);
  search.set('tab', 'history');
  return caseFileDestination(caseId, { ...origin, caseFileSearch: '?' + search });
}

export function caseOriginDestination(caseId: string | undefined, origin: ReturnType<typeof readCaseFileOrigin>) {
  const { caseClientOrigin, caseDirectorySearch } = origin;
  if (caseClientOrigin?.kind === 'file') return {
    label: 'ملف الموكل',
    to: { pathname: '/clients/' + encodeURIComponent(caseClientOrigin.clientId), search: caseClientOrigin.fileSearch },
    state: { clientDirectorySearch: caseClientOrigin.directorySearch, returnCaseId: caseId },
  };
  if (caseClientOrigin?.kind === 'directory') return {
    label: 'الموكلون',
    to: { pathname: '/clients', search: caseClientOrigin.directorySearch },
    state: { returnClientId: caseClientOrigin.clientId, returnClientAction: 'case' },
  };
  return {
    label: 'القضايا',
    to: { pathname: '/cases', search: caseDirectorySearch ?? '' },
    state: caseDirectorySearch !== undefined && caseId ? { returnCaseId: caseId } : undefined,
  };
}
