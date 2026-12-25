import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { useState } from 'react';
import { isAxiosError } from 'axios';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import FormModal from '../../components/ui/form/FormModal';
import { OfficeButton } from '../../components/office/OfficeUI';
import type { QueueItem } from './officeQueue';

export function SessionOutcome({row,saved}:{row:QueueItem;saved:()=>void}) {
  const { canWrite } = useOfficeAccess();
  const [open,toggle] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,fail] = useState('');
  const [message,compose] = useState('');
  function close() { if (!busy) {toggle(false); if(message) saved();} }
  return <>
    {canWrite && <OfficeButton secondary onClick={() => toggle(true)}>تسجيل النتيجة</OfficeButton>}
    {open && <FormModal appearance="office" isOpen isDismissable={false} onClose={close} title={message ? 'تم تسجيل النتيجة والمتابعة' : 'نتيجة الجلسة'}>
      {message ? <div className="office-task-form">
        <label className="office-field">رسالة مقترحة للموكل · لم تُرسل<textarea readOnly rows={5} value={message}/></label>
        <OfficeButton secondary onClick={async () => {try {await navigator.clipboard.writeText(message); sileo.success({title:'تم النسخ'});} catch {fail('حدّد النص وانسخه يدويًا.');}}}>نسخ الرسالة</OfficeButton>
        {error && <p>{error}</p>}
        <OfficeButton onClick={close}>العودة ليومي</OfficeButton>
      </div> : <form className="office-task-form reg-form" onSubmit={async event => {
        event.preventDefault();
        if (!canWrite) return;
        if (busy) return;
        const values = new FormData(event.currentTarget);
        const get = (key:string) => String(values.get(key) || '').trim();
        const outcome=get('outcome'), decision=get('decision'), next=get('next'), time=get('time'),work=get('work');
        if (outcome === 'قرار آخر' && !decision) return fail('اكتب القرار كما ورد في الجلسة.');
        if (!!next !== !!time) return fail('أكمل تاريخ الجلسة التالية ووقتها، أو اترك الخانتين فارغتين.');
        if (next && (next < row.day || (next === row.day && row.time && time <= row.time))) return fail('حدّد موعدًا بعد الجلسة الحالية.');
        setBusy(true);fail('');
        try {
          await api.post('/office/sessions/'+row.sessionId+'/result',{outcome,decision,next:next||null,time:time ? time+':00' : null,work});
          compose(['بخصوص '+(row.caseName || row.title),'نتيجة جلسة '+row.day+' · '+outcome,decision,next && 'الجلسة القادمة '+next+' الساعة '+time].filter(Boolean).join('\n'));
        } catch(e){fail(isAxiosError(e) && e.response?.data?.message || 'تعذّر التسجيل. راجع حالة الجلسة.');}
        finally {setBusy(false);}
      }}>
        <strong>{row.caseName} · {row.title}</strong>
        <label className="office-field">النتيجة<select name="outcome" required defaultValue=""><option disabled value="">اختر النتيجة</option>
          {['تأجيل','حجز للحكم','صدور حكم','شطب','إحالة','قرار آخر'].map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="office-field">القرار أو سبب التأجيل<textarea rows={2} name="decision" maxLength={900}/></label>
        <p>لو اتحدد موعد، اكتب التاريخ والوقت معًا بتوقيت القاهرة.</p>
        <div className="reg-pair">
          <label className="office-field">الجلسة التالية إن تحددت<input type="date" name="next" min={row.day}/></label>
          <label className="office-field">الوقت بالقاهرة<input type="time" name="time"/></label>
        </div>
        <label className="office-field">المطلوب من المكتب<input name="work" maxLength={800}/></label>
        <p>هنضيف الموعد للأجندة لو محدد، ومهمة متابعة قبله بيوم أو اليوم لو الموعد لسه مش معروف.</p>
        {error && <p role="alert">{error}</p>}
        <AccessNotice/>
        <OfficeButton type="submit" disabled={!canWrite || busy}>حفظ النتيجة والمتابعة</OfficeButton>
        <OfficeButton secondary disabled={busy} onClick={close}>رجوع</OfficeButton>
      </form>}
    </FormModal>}
  </>;
}
