import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { useState } from 'react';
import { isAxiosError } from 'axios';
import { sileo } from 'sileo';
import api from '../../APIs/api';
import FormModal from '../../components/ui/form/FormModal';
import { OfficeButton } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import { dateLabel, cairoDay } from './officeQueue';
import { channels, money, piastres, type Entry, type Fee } from './registerData';
import { Measures } from './Measures';

export type Edit = { row: Entry } | { fee: Fee } | { count: number };
type Count = {day:string; expected:number; actual:number; notes:string};

export function LedgerForm({edit, close, saved}:{edit:Edit; close:()=>void; saved:()=>void}) {
  const { canWrite } = useOfficeAccess();
  const [refund, setRefund] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const fee = 'fee' in edit ? edit.fee : undefined;
  const row = 'row' in edit ? edit.row : undefined;
  const title = fee ? 'تعديل القسط والاتفاق' : row ? 'تصحيح حركة' : 'جرد النقدية اليوم';
  return <FormModal isOpen appearance="office" isDismissable={false} title={title} onClose={() => !busy && close()}>
    <form className="office-task-form reg-form" onSubmit={async event => {
      event.preventDefault();
        if (!canWrite) return;
      if (busy) return;
      const data = new FormData(event.currentTarget);
      const notes = String(data.get('notes') ?? '').trim();
      const raw = String(data.get('amount') ?? '').trim();
      const amount = piastres(raw)/100;
      if (!row && !amount && (fee || !/^[٠0]+$/.test(raw))) return fail('راجع المبلغ بالجنيه.');
      setBusy(true);
      try {
        if (row) await api.put('/office/ledger/'+row.id+'/void', {reason:notes, refund});
        if (fee) await api.put('/office/fees/'+fee.id,{amount,due:data.get('due'),expectedAmount:fee.amount,expectedPaid:fee.paid,expectedDue:fee.due});
        if ('count' in edit) await api.post('/office/counts',{actual:amount,expected:edit.count,notes});
        sileo.success({title:'تم الحفظ وتحديث السجل'});
        saved();
      } catch (e) { fail(isAxiosError(e) && e.response?.data?.message || 'تعذّر الحفظ. راجع آخر حركة.'); }
      finally {setBusy(false);}
    }}>
      {row && <><strong>{row.clientName || 'المكتب'} · {row.description} · {money(row.amount)}</strong>
        {row.clientId && row.income && (row.category ?? 'General') === 'General' && <label className="office-field">نوع التصحيح<select value={refund?'refund':'void'} onChange={e=>setRefund(e.target.value==='refund')}>
          <option value="void">إلغاء تسجيل خاطئ</option><option value="refund">رد كامل الدفعة للموكل اليوم</option>
        </select></label>}
        <p>{refund ? 'سنسجّل الرد اليوم بنفس وسيلة الدفع بعد تسليم المبلغ فعليًا. لن يتم تحويل أي أموال.' : 'ستظل الحركة ظاهرة مع سبب الإلغاء وتُستبعد من الحسابات.'} {row.feeId && 'سيعود المبلغ إلى المتبقي على القسط.'}</p></>}
      {fee && <><strong>{fee.title} · {fee.clientName}</strong><p>المدفوع {money(fee.paid)}. تغيير المبلغ يغيّر إجمالي الاتفاق.</p>
        <label className="office-field">موعد الاستحقاق<input type="date" name="due" defaultValue={fee.due} required/></label></>}
      {'count' in edit && <p>النقدية المسجّلة حتى اليوم {money(edit.count)} بما فيها الأمانات. يُحفظ جرد واحد في اليوم دون تعديل الحركات.</p>}
      {!row && <label className="office-field">{fee ? 'قيمة القسط' : 'النقدية الفعلية'} بالجنيه<input inputMode="decimal" name="amount" required defaultValue={fee?.amount}/></label>}
      {!fee && <label className="office-field">{row ? (refund ? 'سبب الرد' : 'سبب الإلغاء') : 'سبب الفرق إن وُجد'}<input name="notes" required={!!row} maxLength={240}/></label>}
      {error && <p role="alert">{error}</p>}
      <AccessNotice/>
        <OfficeButton type="submit" disabled={!canWrite || busy}>{row ? (refund ? 'تسجيل رد المبلغ' : 'تأكيد إلغاء الحركة') : 'حفظ'}</OfficeButton>
      <OfficeButton secondary disabled={busy} onClick={close}>رجوع</OfficeButton>
    </form>
  </FormModal>;
}

export function CashSummary({rows, office, edit, revision, readOnly}:{readOnly?:boolean;rows:Entry[];office:boolean;edit:(e:Edit)=>void;revision:number}) {
  const valid = rows.filter(r => !r.voidReason);
  const sum = (list:Entry[]) => list.reduce((n,r) => n+(r.income ? 1 : -1)*Math.round(r.amount*100),0)/100;
  const trust = sum(valid.filter(r => r.category === 'Trust'));
  const advance = -sum(valid.filter(r => r.category === 'Advance'));
  const cash = sum(valid.filter(r => (r.channel ?? 'Cash') === 'Cash' && r.day <= cairoDay(new Date())));
  return <>
    {(!!trust || !!advance) && <p>أمانات الموكلين {money(trust)} · مصروفات مستحقة على الموكلين {money(advance)}</p>}
    {office && <>
      <h3>أرصدة وسائل الدفع شاملة الأمانات</h3>
      <Measures items={Object.entries(channels).map(([k,v]) => [v,money(sum(valid.filter(r => (r.channel ?? 'Cash') === k)))])}/>
      {!readOnly && <Counts revision={revision} start={() => edit({count:cash})}/>}
    </>}
  </>;
}

function Counts({revision,start}:{revision:number;start:()=>void}) {
  const last = useOfficeData<Count[]>('counts',revision)?.data?.[0];
  return <div className="reg-header">
    {last && <p>آخر جرد {dateLabel(last.day)} · الفعلي {money(last.actual)} · الفرق {money(last.actual-last.expected)} {last.notes}</p>}
    {last?.day !== cairoDay(new Date()) && <button className="office-link" onClick={start}>جرد النقدية</button>}
  </div>;
}
