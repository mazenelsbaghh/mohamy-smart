import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { Link } from 'react-router-dom';
import { addMonths, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { useReducer, useState } from 'react';
import { OfficeTabs } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import { dateLabel, numberLabel, cairoDay } from './officeQueue';
import { periods, periodStart, money, remaining, type Register } from './registerData';
import { Measures } from './Measures';

type Report = { income: number; expense: number; collected: number; outstanding: number; overdue: number;
  finishedTasks: number; appointments: number; contacts: number; received: number; returned: number };

export default function OfficeReport() {
  const [index, setIndex] = useState(2);
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const today = cairoDay(new Date());
  const from = periodStart(index, today);
  const response = useOfficeData<Report>('summary?from=' + from + '&to=' + today, revision);
  const d = response?.data;
  const register=useOfficeData<Register>('register/money',revision);
  const records=register?.data;
  const nextMonth=format(addMonths(parseISO(today),1),'yyyy-MM');
  const open=(records?.fees || []).filter(f=>remaining(f)>0).sort((a,b)=>a.due.localeCompare(b.due));
  const upcoming=open.filter(f=>f.due.startsWith(nextMonth));
  const cash=(records?.ledger || []).filter(e=>!e.voidReason && e.day>=from && e.day<=today && (!e.category || e.category==='General'));
  const titles = new Map(records?.fees.map(f=>[f.caseId,f.title]));
  const byCase = new Map<string,{name:string;income:number;expense:number}>();
  for(const e of cash) if (e.caseId) {
    const value=byCase.get(e.caseId) || {name:e.clientName || 'قضية',income:0,expense:0};
    value[e.income?'income':'expense']+=Math.round(e.amount*100);
    byCase.set(e.caseId,value);
  }
  return <section className="reg-panel office-panel">
    <div className="reg-header"><h2>تقرير المكتب</h2><span>{dateLabel(from)}{from !== today && ' – ' + dateLabel(today)}</span></div>
    <OfficeTabs labels={periods} active={index} onChange={setIndex}/>
    {!response ? <OfficePlaceholder variant="cards" label="جارٍ إعداد التقرير…" /> : !d ? <button className="office-link" onClick={refresh}>تعذّر تحميل التقرير · إعادة المحاولة</button> : <>
      <h3>حركة الخزينة خلال الفترة</h3>
      <Measures items={[[ 'الإيرادات', money(d.income)], ['المصروفات', money(d.expense)], ['صافي الحركة', money(d.income - d.expense)]]}/>
      <p>من إجمالي الإيرادات، {money(d.collected)} تحصيل أقساط.</p>
      <h3>الشغل المنجز خلال الفترة</h3>
      <Measures items={[[ 'مهام منجزة', numberLabel(d.finishedTasks)], ['مواعيد مكتملة', numberLabel(d.appointments)], ['مرات التواصل', numberLabel(d.contacts)],
        ['أصول مستلمة', numberLabel(d.received)], ['أصول مردودة', numberLabel(d.returned)]]}/>
      <h3>الأتعاب القائمة حاليًا لكل الفترات</h3>
      <Measures items={[[ 'إجمالي المتبقي', money(d.outstanding)], ['منه متأخر', money(d.overdue)]]}/>
      {register && !records && <button className="office-link" onClick={refresh}>تعذّر تحميل تفاصيل التحصيل والقضايا · إعادة المحاولة</button>}
      {records?.fees && <>
        <h3>تحصيلات الشهر القادم · {money(upcoming.reduce((n,f)=>n+Math.round(remaining(f)*100),0)/100)}</h3>
        {open.filter(f=>f.due<today || f.due.startsWith(nextMonth)).map(f=>
          <Link className="reg-line" key={f.id} to={'/office?view=money&focus='+f.id}>
            <span>{f.clientName} · {f.title} · {dateLabel(f.due)}</span>
            <strong>{f.due<today && 'متأخر '+numberLabel(differenceInCalendarDays(parseISO(today),parseISO(f.due)))+' يوم · '}{money(remaining(f))} ←</strong>
          </Link>)}
        {!!byCase.size && <h3>صافي الحركة حسب القضية خلال الفترة</h3>}
        {Array.from(byCase,([id,row])=><Link className="reg-line" key={id} to={'/cases/'+id}>
          <span>{row.name} · {titles.get(id) || 'فتح القضية'}<br/>إيراد {money(row.income/100)} · مصروف {money(row.expense/100)}</span>
          <b className={row.income<row.expense?'ops-warning':''}>الصافي {money((row.income-row.expense)/100)} ←</b>
        </Link>)}
        <h3>تفاصيل الحركة خلال الفترة</h3>
        {cash.map(e=><Link className="reg-line" key={e.id} to={'/office?view=money&record='+e.id}>
          <span>{dateLabel(e.day)} · {e.clientName || 'المكتب'} · {e.description}</span>
          <strong>{e.income?'إيراد':'مصروف'} · {money(e.amount)} ←</strong>
        </Link>)}
      </>}
      <div className="ops-actions">
        <Link className="office-link" to="/office">متابعة المهام والجلسات ←</Link>
        <Link className="office-link" to="/office?view=contacts">طلبات الموكلين ←</Link>
        <Link className="office-link" to="/office?view=originals">حركة الأصول ←</Link>
      </div>
    </>}
  </section>;
}
