import { useEffect, useState } from 'react';
import { OfficeButton, OfficePlaceholder } from '@mohamy/shared-ui/office';
import api from '../../APIs/api';
import { showErrorToast, showSuccessToast } from '../../utils/toastHelpers';
import type { TSubscription } from '../../redux/plans/thunk/fetchPlans';

export function OfficeActivation({id, refresh}:{id:string;refresh:()=>void}) {
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [plans, list] = useState<TSubscription[]>([]);
  const [selected, choose] = useState('');
  const [busy,wait] = useState(false);
  const [status, setStatus] = useState<{included:boolean;officeUntil?:string}>();
  useEffect(()=>{
    const abort = new AbortController();
    Promise.all([api.get('/Subscription',{signal:abort.signal}),api.get('/Subscription/office-access/'+id,{signal:abort.signal})])
      .then(([offers,access])=>{
        if (abort.signal.aborted) return;
        if (!access.data.data) throw new Error('Missing office status');
        list(offers.data.data.filter((p:TSubscription)=>p.product==='Office' && p.isActive));
        setStatus(access.data.data);
      }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return ()=>abort.abort();
  },[id, attempt]);
  if (failed) return <OfficeButton secondary onClick={() => { setFailed(false); retry(n => n + 1); }}>
    تعذّر تحميل حالة اشتراك المكتب · إعادة المحاولة
  </OfficeButton>;
  if (!status) return <OfficePlaceholder variant="line" label="تحميل حالة اشتراك المكتب" />;
  const [planId,billingCycle] = selected.split('/');
  async function activate(){
    if(!planId || busy || !window.confirm('تأكيد التفعيل الإداري للمكتب لهذا المحامي؟ هذا الإجراء لا يخصم مبلغًا من البطاقة.'))return;
    wait(true);
    try{
      await api.post('/Subscription',null,{params:{lawyerId:id,subscriptionId:Number(planId),billingCycle}});
      showSuccessToast('تم تفعيل اشتراك المكتب');
      refresh();
      choose('');
      const {data}=await api.get('/Subscription/office-access/'+id);
      setStatus(data.data);
    } catch{showErrorToast('راجع سجل الاشتراك قبل تكرار التفعيل.');}
    finally{wait(false);}
  }
  return <section className="py-4">
    <strong>إدارة المكتب</strong>
    {status.officeUntil && <p>اشتراك مستقل حتى {new Date(status.officeUntil).toLocaleDateString('ar-EG')}</p>}
    {status.included ? <p>مشمولة تلقائيًا مع الذكاء الاصطناعي</p> : plans.length ?
      <div className="flex flex-wrap items-center gap-3 mt-2">
        <select className="bg-default-100 p-2 rounded-lg max-w-full" aria-label="باقة المكتب" value={selected} onChange={e=>choose(e.target.value)}>
          <option value="">اختر باقة المكتب</option>
          {plans.flatMap(p=>[<option key={p.id} value={p.id+'/monthly'}>{p.name} · {p.price} ج.م · {p.durationDays} يوم</option>,
            p.hasYearlyOption && <option key={p.id+'y'} value={p.id+'/yearly'}>{p.name} · {p.yearlyPrice} ج.م · {p.yearlyDurationDays ?? 365} يوم</option>])}
        </select>
        <OfficeButton aria-busy={busy} disabled={busy || !selected} onClick={activate}>{status.officeUntil?'تمديد المدة':'تفعيل يدوي'}</OfficeButton>
      </div> : <p>لا توجد باقة مكتب نشطة للبيع.</p>}
  </section>;
}
