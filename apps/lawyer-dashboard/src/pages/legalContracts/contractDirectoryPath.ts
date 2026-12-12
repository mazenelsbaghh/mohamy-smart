export function contractDirectoryPath(state: unknown) {
  const search = (state as { contractDirectorySearch?: unknown } | null)?.contractDirectorySearch;
  return '/legal-contracts' + (typeof search === 'string' && search.startsWith('?') ? search : '');
}
