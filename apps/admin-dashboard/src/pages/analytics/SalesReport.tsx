import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { OfficePlaceholder, OfficeButton } from '@mohamy/shared-ui/office';
import api from '../../APIs/api';
import { margins, type PlanSales } from './margins';
import './SalesReport.css';

type Sales = {
  today: string; from: string; registeredToday: number; firstDocumentToday: number;
  firstDraftToday: number; buyersToday: number; officeOnly: number; registered: number; converted: number;
  trialUsers: number; paidTrials: number; aiCostUsd: number; plans: PlanSales[];
  stalled?: {workflow:string;step:number;cases:number};
};
const title: Record<string,string> = {
  'defense-memo':'مذكرة الدفاع','preparing-statement-of-claims':'صحيفة الدعوى','appeal-brief':'الاستئناف',
  'admin-complaint':'الشكوى الإدارية','ruling-analysis':'تحليل الحكم','exec-request':'الطلب التنفيذي','legal-warning':'الإنذار'
};
const num = (n:number) => n.toLocaleString('ar-EG',{maximumFractionDigits:2});
const egp = (n:number | null) => n == null ? '—' : num(n) + ' ج.م';
const rate = (paid:number, total:number) => total ? num(paid) + ' من ' + num(total) + ' · ' + num(100 * paid / total) + '٪' : 'لا توجد تسجيلات';
export default function SalesReport({compact=false, revision=0}:{compact?:boolean;revision?:number}) {
  const [attempt,retry] = useState(0);
  const [sales,setSales] = useState<Sales>();
  const [error,fail] = useState(false);
  const [fx,change] = useState('');
  useEffect(() => {
    const request = new AbortController();
    fail(false);
    api.get('/analytics/sales',{signal:request.signal}).then(({data:{data}})=>{
      if (!Array.isArray(data?.plans) || !Number.isFinite(data.registeredToday)) throw Error();
      if (!request.signal.aborted) setSales(data);
    }).catch(()=>{ if (!request.signal.aborted) fail(true); });
    return ()=>request.abort();
  },[attempt,revision]);
  if(error) return <p role="alert">تعذّر تحميل مؤشرات الاشتراك. <OfficeButton secondary onClick={()=>retry(n=>n+1)}>إعادة المحاولة</OfficeButton></p>;
  if(!sales) return <OfficePlaceholder variant="cards" label="مؤشرات الاشتراك"/>;
  const stats = [
    ['سجّلوا اليوم',sales.registeredToday,'/lawyers'],['أول مستند',sales.firstDocumentToday,'/analytics'],
    ['أول مسودة',sales.firstDraftToday,'/analytics'],['دفعوا اليوم',sales.buyersToday,'/subscriptions/subscription-reports'],
    ['المكتب فقط حاليًا',sales.officeOnly,'/plans-and-review']
  ] as const;
  const report = margins(sales.plans,sales.aiCostUsd,fx);
  return <section className="sales-report office-panel" aria-label="التحويل والربحية">
    <header><h2>{compact ? 'اليوم بتوقيت القاهرة' : 'من أول استخدام إلى الاشتراك'}</h2>
      {compact ? <Link className="admin-link" to="/analytics">التحويل والربحية ←</Link> :
        <Link className="admin-link" to="/plans-and-review">إدارة الباقات ←</Link>}</header>
    <div className="sales-line">{stats.map(([label,value,url])=>compact ?
      <Link to={url} key={label}>{label}<strong>{num(value)}</strong></Link> :
      <div key={label}>{label}<strong>{num(value)}</strong></div>)}</div>
    {!compact && <>
      <p>أرقام اليوم تخص محامين مختلفين في كل مؤشر. أول مستند وأول مسودة حسب أول سجل محفوظ لكل محامٍ.</p>
      <h3>آخر ٣٠ يومًا حتى اليوم · <bdi>{sales.from}</bdi> — <bdi>{sales.today}</bdi></h3>
      <div className="sales-line">
        <div>دفعوا بعد التسجيل<strong>{rate(sales.converted,sales.registered)}</strong></div>
        <div>دفعوا بعد بدء التجربة<strong>{rate(sales.paidTrials,sales.trialUsers)}</strong></div>
      </div>
      <p>نحسب من سجّل أو بدأ التجربة خلال الفترة ودفع بعدها حتى الآن، بما فيهم أصحاب التجارب المستمرة.</p>
      {sales.stalled && <p>الأكثر توقفًا لأكثر من ٢٤ ساعة · {title[sales.stalled.workflow] || 'مسار قانوني'} · {sales.stalled.step===99 ? 'المراجعة النهائية' : 'خطوة التشغيل '+num(sales.stalled.step)} · {num(sales.stalled.cases)} مسار معلّق أو متعثر.</p>}
      <h3>التحصيل وتكلفة الذكاء الاصطناعي</h3>
      <div className="sales-line">
        <div>تحصيل ناجح<strong>{egp(report.total)}</strong></div>
        <div>التكلفة المسجّلة<strong>{sales.aiCostUsd.toLocaleString('ar-EG',{maximumFractionDigits:5})} دولار</strong></div>
        <div>المتبقي قبل المصروفات الأخرى<strong aria-live="polite">{egp(report.margin)}</strong></div>
      </div>
      <label className="office-field">سعر الدولار بالجنيه للحساب التقديري
        <input inputMode="decimal" value={fx} onChange={e=>change(e.target.value)} placeholder="أدخل سعر التحويل" aria-invalid={!!fx && report.margin===null}/>
      </label>
      {fx && report.margin===null && <p role="alert">أدخل سعر تحويل موجبًا.</p>}
      <p>التحصيل حسب تاريخ إنشاء طلب الدفع الناجح بالجنيه، باستبعاد المسترد. نوزّع تكلفة الذكاء الاصطناعي تقديريًا حسب حصة كل باقة من النقاط المخصومة. لا يشمل الحساب رسوم الدفع أو التشغيل.</p>
      {!report.rows.length && <p>لا توجد مبيعات أو نقاط مخصومة في الفترة.</p>}
      {report.rows.map(plan=><article key={plan.id} className="sales-line">
        <div><b>{plan.name}</b><br/>{plan.product==='Office'?'المكتب فقط':'ذكاء اصطناعي'} · {num(plan.buyers)} دفعوا</div>
        <div>التحصيل<b>{egp(plan.revenue)}</b></div>
        <div>تكلفة مقدّرة<b>{egp(plan.allocated)}</b></div>
        <div>المتبقي<b>{egp(plan.margin)}</b></div>
      </article>)}
      {report.unallocated && <p>لا توجد نقاط مخصومة لتوزيع التكلفة عليها. تظهر التكلفة في إجمالي الفترة فقط.</p>}
    </>}
  </section>;
}
