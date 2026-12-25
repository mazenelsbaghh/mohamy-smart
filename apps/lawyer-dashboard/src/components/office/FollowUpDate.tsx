import { AccessNotice } from '../../pages/office/OfficeAccessProvider';
import { useState } from 'react';
import type { Kind } from './followUpLabel';
import type { useOfficeReminders } from '../../hooks/useOfficeReminders';
import { OfficeButton } from './OfficeUI';

export function FollowUpDate({ kind, id, reminders }: {
  kind: Kind; id: string; reminders: ReturnType<typeof useOfficeReminders>;
}) {
  const { saved, dates, local, save, pending, retry, failed } = reminders;
  const [draft, setDraft] = useState<string>();
  const date = draft ?? saved.get(id) ?? '';
  const legacy = local.saved.get(id);
  const server = dates?.get(id);
  async function change(value?: string) {
    if (await save(id, value)) setDraft(undefined);
  }
  return <div className="office-date-reminder">
    <label className="office-field">
      {kind === 'poaEnd' ? 'تاريخ الانتهاء إن وُجد' : 'موعد المتابعة'}
      <input type="date" value={date} disabled={!reminders.canWrite || !dates || pending} onChange={event => setDraft(event.target.value)}/>
    </label>
    {failed ? <button className="office-link" type="button" onClick={retry}>تعذّر تحميل التذكيرات · إعادة المحاولة</button>
      : !dates ? <small>جارٍ مراجعة التذكيرات…</small> : <>
        {legacy && <small className="block">على الجهاز فقط · {legacy}</small>}
        {server && <small className="block">المحفوظ على حسابك · {server}</small>}
        {!reminders.canWrite ? <AccessNotice/> : <div className="flex flex-wrap gap-3 mt-2">
          {date && date !== server && <OfficeButton secondary disabled={pending} onClick={() => change(date)}>حفظ التذكير على الحساب</OfficeButton>}
          {(server || legacy) && <button type="button" className="office-link" disabled={pending} onClick={() => change()}>مسح التذكير</button>}
        </div>}
      </>}
  </div>;
}
