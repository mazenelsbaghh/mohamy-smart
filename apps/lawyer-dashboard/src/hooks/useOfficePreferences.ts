import { useSyncExternalStore } from 'react';
import { sileo } from 'sileo';
import { useAppSelector } from './reduxHooks';

type Group = 'cases' | 'templates' | 'paperFollowUp' | 'poaEnd';
const change = 'office-preferences-changed';

function subscribe(listener: () => void) {
  window.addEventListener(change, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(change, listener);
    window.removeEventListener('storage', listener);
  };
}

function read(key: string) {
  try { return localStorage.getItem(key); }
  catch { return null; }
}

function entries(raw: string | null): Map<string, string> {
  if (!raw) return new Map();
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Map(parsed.filter(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === 'string')));
  } catch { /* Invalid browser data is replaced on the next deliberate edit. */ }
  return new Map();
}

export function useOfficePreferences(group: Group) {
  const userId = useAppSelector(state => state.auth.user?.userId);
  const key = 'lawyer:' + group + ':' + userId;
  const raw = useSyncExternalStore(subscribe, () => userId ? read(key) : null);
  function save(id: string, label?: string) {
    if (!userId) return;
    try {
      const current = entries(localStorage.getItem(key));
      if (label) current.set(id, label);
      else current.delete(id);
      localStorage.setItem(key, JSON.stringify([...current]));
      window.dispatchEvent(new Event(change));
    } catch {
      sileo.error({ title: 'تعذّر حفظ الاختيار على هذا الجهاز. راجع إعدادات التخزين.' });
    }
  }
  return { saved: entries(raw), save };
}
