import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../APIs/api';

type Run = {
 id: string; title: string; lawyerId: string; startedAt: string; state: string;
 seconds: number | null; attemptsFailed: number; points: number; defenseCount: number;
 step: number; usage?: { cost: number; tokens: number };
};
const states: Record<string,string> = {
 Running: 'جارٍ التشغيل', Completed: 'مكتمل', Review: 'مراجعة المحامي', Paused: 'متوقف مؤقتًا',
 Failed: 'تعثّر', Cancelled: 'ملغي', WaitingForPoints: 'يحتاج شحن',
};
const money = (n: number) => '$' + n.toFixed(4);
const number = (n: number) => n.toLocaleString('ar-EG');
const minutes = (s: number) => (s / 60).toLocaleString('ar-EG', {maximumFractionDigits: 1}) + ' د';

export default function WorkflowAnalytics({refresh}:{refresh: number}) {
 const [rows,setRows] = useState<Run[]>();
 const [days,setDays] = useState(30);
 const [error,setError] = useState(false);
 const [filter,setFilter] = useState('');
 const [limit,setLimit] = useState(15);
 const [retry,setRetry] = useState(0);
 useEffect(() => {
   const controller = new AbortController();
   setRows(undefined);
   setError(false);
   void api.get<{data:Run[]}>('/workflow-executions/analytics', {params:{days},signal:controller.signal})
     .then(({data}) => { if (!controller.signal.aborted) setRows(data.data); })
     .catch(() => { if (!controller.signal.aborted) setError(true); });
   return () => controller.abort();
 },[days,refresh,retry]);
 const list = rows ?? [];
 const complete = list.filter(row => row.seconds != null && ['Completed','Review'].includes(row.state));
 const metrics: [string,string,string,Run[]][] = [
   ['all','مرات التشغيل',number(list.length),list],
   ['time','متوسط زمن التوليد', complete.length ? minutes(complete.reduce((n,r)=>n+(r.seconds??0),0)/complete.length) : '—',complete],
   ['fail','تعثر أو إعادة محاولة', number(list.filter(r=>r.attemptsFailed || r.state==='Failed').length),list.filter(r=>r.attemptsFailed || r.state==='Failed')],
   ['waiting','بانتظار شحن الرصيد',number(list.filter(r=>r.state==='WaitingForPoints').length),list.filter(r=>r.state==='WaitingForPoints')],
   ['cost','تكلفة التوليد المقدرة',list.some(r=>r.usage) ? money(list.reduce((n,r)=>n+(r.usage?.cost??0),0)) : '—',list.filter(r=>r.usage)],
 ];
 const selected = metrics.find(m=>m[0]===filter) ?? metrics[0];
 return <section className="ai-usage-panel my-6 p-4" aria-label="تحليل تشغيل المسارات">
   <div className="flex justify-between items-center flex-wrap gap-3">
     <h2 className="font-bold text-lg">تشغيل المسارات على الخادم</h2>
     <select className="border rounded-lg p-2" aria-label="مدة تحليل المسارات" value={days} onChange={e=>setDays(+e.target.value)}>
       {[1,7,30,90].map(n=><option key={n} value={n}>آخر {number(n)} يوم</option>)}
     </select>
   </div>
   {error ? <button onClick={()=>setRetry(n=>n+1)}>تعذّر تحميل المسارات. أعد المحاولة</button> : !rows ? <OfficePlaceholder label="جارٍ التحميل…" /> :
   <>
     <div className="grid gap-3 my-4 sm:grid-cols-2 xl:grid-cols-5">
       {metrics.map(([key,label,value])=><button type="button" key={key} aria-pressed={selected[0]===key}
         className="text-start border p-3 rounded-xl aria-pressed:border-current aria-pressed:bg-[var(--office-soft)]"
         onClick={()=>{setLimit(15);setFilter(key);}}>{label}<strong className="block text-xl mt-2">{value}</strong></button>)}
     </div>
     <p className="text-sm">الزمن من بدء التشغيل حتى انتهاء المراجعة، ويشمل الانتظار. التكلفة من استخدام النماذج المسجّل أثناء التشغيل، وتستثني مراجعة الوقائع السابقة للبدء. غياب سجل الاستخدام يظهر بشرطة.</p>
     <div className="overflow-x-auto mt-4">
       <table className="w-full text-start whitespace-nowrap text-sm">
         <caption className="text-start mb-3 font-bold">{selected[1]} · {number(selected[3].length)} تشغيل</caption>
         <thead><tr>{['المسار والحساب','البدء','الحالة','الزمن','محاولات فاشلة','النقاط','الرموز','التكلفة'].map(t=><th className="text-start p-2" key={t}>{t}</th>)}</tr></thead>
         <tbody>{selected[3].slice(0,limit).map(r=><tr key={r.id} className="border-t">
           <td className="p-2"><Link className="underline" to={'/ai-usage/'+r.lawyerId}>{r.title} · {r.id.slice(0,6)}</Link></td>
           <td className="p-2">{new Date(r.startedAt.replace(/([^Z])$/,'$1Z')).toLocaleString('ar-EG',{dateStyle:'short',timeStyle:'short'})}</td>
           <td className="p-2">{states[r.state]??r.state} · {r.step===99?'المراجعة':number(r.step)}</td>
           <td className="p-2">{r.seconds==null?'—':minutes(r.seconds)}</td><td className="p-2">{number(r.attemptsFailed)}</td>
           <td className="p-2">{number(r.points)}</td><td className="p-2">{r.usage ? number(r.usage.tokens):'—'}</td>
           <td className="p-2">{r.usage?money(r.usage.cost):'—'}</td>
         </tr>)}</tbody>
       </table>
     </div>
     {selected[3].length>limit && <button onClick={()=>setLimit(n=>n+15)}>عرض المزيد</button>}
   </>}
 </section>;
}
