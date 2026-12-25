import { useOfficeAccess } from './useOfficeAccess';
import { useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import { OfficeButton } from '../../components/office/OfficeUI';
import type { Task } from './officeQueue';
import './OfficeBoard.css';

export default function TaskActions({ task, refresh }: { task: Task; refresh: () => void }) {
  const [date, setDate] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const { canWrite } = useOfficeAccess();
  if (!canWrite) return null;
  async function update(completed: boolean, nextDate?: string) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      await api.put('/office/tasks/' + task.id, { completed, version: task.version, date: nextDate });
      setDate(undefined);
      sileo.success({ title: completed ? 'تم إنجاز المهمة' : nextDate ? 'تم تغيير الموعد' : 'تمت إعادة فتح المهمة' });
      refresh();
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  return <div className="ops-actions">
    {date !== undefined ? <>
      <input type="date" aria-label="الموعد الجديد" value={date} onChange={event => setDate(event.target.value)}/>
      <button className="office-link" disabled={busy || !date} onClick={() => update(false, date)}>حفظ</button>
      <button className="office-link" disabled={busy} onClick={() => setDate(undefined)}>إلغاء</button>
    </> : task.completedAt ? <button className="office-link" disabled={busy} onClick={() => update(false)}>
      <RotateCcw size={16} aria-hidden/>إعادة فتح</button> : <>
      <button className="office-link" disabled={busy} onClick={() => setDate(task.date.slice(0, 10))}>تغيير الموعد</button>
      <OfficeButton secondary icon={Check} disabled={busy} onClick={() => update(true)}>تم الإنجاز</OfficeButton>
    </>}
    {error && <span role="alert">تعذّر الحفظ. <button className="office-link" onClick={() => { setDate(undefined); setError(false); refresh(); }}>تحديث البيانات</button></span>}
  </div>;
}
