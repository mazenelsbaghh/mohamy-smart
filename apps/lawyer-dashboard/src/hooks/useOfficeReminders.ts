import { useOfficeAccess } from '../pages/office/useOfficeAccess';
import { useEffect, useReducer, useState } from 'react';
import { sileo } from 'sileo';
import api from '../APIs/api';
import { useOfficePreferences } from './useOfficePreferences';
import type { Kind } from '../components/office/followUpLabel';
import { useAppSelector } from './reduxHooks';

export type Reminder = { kind: Kind; id: string; date: string; title: string };

export function useOfficeReminders(kind: Kind) {
  const {canWrite} = useOfficeAccess();
  const local = useOfficePreferences(kind);
  const account = useAppSelector(s => s.auth.user?.userId);
  const [request, retry] = useReducer(n => n + 1, 0);
  const [response, setResponse] = useState<{ account?: string; request: number; dates?: Map<string, string> }>();
  const [pending, setPending] = useState(false);
  const current = response?.account === account && response?.request === request ? response : undefined;
  const dates = current?.dates;
  useEffect(() => {
    const controller = new AbortController();
    api.get('/office/reminders', { signal: controller.signal }).then(({ data }) => {
      const rows: Reminder[] = data.data;
      const dates = new Map(rows.filter(r => r.kind === kind).map(r => [r.id, r.date]));
      if (!controller.signal.aborted) setResponse({ account, dates, request });
    }).catch(() => {
      if (!controller.signal.aborted) setResponse({ account, request });
    });
    return () => controller.abort();
  }, [account, kind, request]);

  async function save(id: string, date?: string) {
    if (!canWrite || !dates || pending) return;
    setPending(true);
    try {
      await api.put('/office/reminders/' + kind + '/' + id, { previous: dates.get(id) ?? null, date: date || null });
      const updated = new Map(dates);
      if (date) updated.set(id, date);
      else updated.delete(id);
      setResponse({ account, request, dates: updated });
      if (local.saved.has(id)) local.save(id);
      sileo.success({ title: date ? 'تم حفظ التذكير على حسابك' : 'تم مسح التذكير' });
      return true;
    } catch {
      sileo.error({ title: 'تعذّر حفظ التذكير. راجع التاريخ المحفوظ وحاول تاني.' });
      retry();
    } finally { setPending(false); }
  }
  return { canWrite, saved: new Map([...local.saved, ...dates ?? []]), local, dates, save, pending, retry, failed: !!current && !dates };
}
