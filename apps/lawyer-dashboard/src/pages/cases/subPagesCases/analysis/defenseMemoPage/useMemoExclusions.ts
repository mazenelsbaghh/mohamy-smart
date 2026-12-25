import { useState } from 'react';
import { memoExclusionsKey } from '../../../../../redux/analysis/memoExclusionStorage';

type Exclusions = { defenses: string[]; requests: string[] };

const emptyExclusions: Exclusions = { defenses: [], requests: [] };

function readExclusions(key: string): Exclusions {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    const ids = (value: unknown) => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string')
      : [];
    return { defenses: ids(saved?.defenses), requests: ids(saved?.requests) };
  } catch {
    return emptyExclusions;
  }
}

export function useMemoExclusions(caseId: string, version: string) {
  const key = memoExclusionsKey(caseId, version);
  const [exclusions, setExclusions] = useState(() => readExclusions(key));

  function toggleExclusion(group: keyof Exclusions, id: string) {
    const current = exclusions[group];
    const next = {
      ...exclusions,
      [group]: current.includes(id) ? current.filter(value => value !== id) : [...current, id],
    };
    setExclusions(next);
    try {
      sessionStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Keep the current selection usable when storage is unavailable.
    }
  }

  return { exclusions, toggleExclusion, restoreExclusions: (value: Exclusions) => {
    setExclusions(value);
    try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* server copy retained */ }
  } };
}
