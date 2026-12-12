import type { Kind } from './followUpLabel';
import { useOfficePreferences } from '../../hooks/useOfficePreferences';

export function FollowUpDate({ kind, id }: { kind: Kind; id: string }) {
  const { saved, save } = useOfficePreferences(kind);
  const date = saved.get(id);
  return <div className="office-date-reminder">
    <label className="office-field">
      {kind === 'poaEnd' ? 'تاريخ الانتهاء إن وُجد' : 'موعد المتابعة'}
      <input type="date" value={date ?? ''} onChange={event => save(id, event.target.value)}/>
    </label>
    <small>تذكير داخل المكتب على هذا الجهاز فقط</small>
    {date && <button type="button" className="office-link" onClick={() => save(id)}>مسح التذكير</button>}
  </div>;
}
