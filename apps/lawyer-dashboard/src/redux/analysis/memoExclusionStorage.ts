export function memoExclusionsKey(caseId: string, version = 'current') {
  return `mohamy.defense-memo.exclusions.${caseId}.${version}`;
}

export function clearCurrentMemoExclusions(caseId: string) {
  try {
    sessionStorage.removeItem(memoExclusionsKey(caseId));
  } catch {
    // Starting a new draft still works when browser storage is unavailable.
  }
}
