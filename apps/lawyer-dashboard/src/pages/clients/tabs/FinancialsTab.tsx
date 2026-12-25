import { printOffice, statement } from '../../office/officePrint';
import { useAppSelector } from '../../../hooks/reduxHooks';
import { CashSummary, type Edit } from '../../office/LedgerTools';
import { Link } from 'react-router-dom';
import { Printer, Download } from 'lucide-react';
import { sileo } from 'sileo';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { Measures } from '../../office/Measures';
import { cairoDay, dateLabel } from '../../office/officeQueue';
import { categories, channels, money, remaining, totals, type Action, type Entry, type Fee } from '../../office/registerData';

const accounts = ['الإيرادات','المصروفات','صافي الحركة'];

function receipt(row: Entry, office:string) {
  printOffice(row.amount<0 ? 'إيصال رد دفعة' : row.income ? 'إيصال قبض' : 'إيصال صرف',
    office + ' · ' + (row.clientName || 'حركة مكتب'), money(Math.abs(row.amount)) + ' · ' + row.description,
    [{title:'رقم الحركة · ' + row.id,headers:['التاريخ','طريقة الدفع','التصنيف'],
      rows:[[dateLabel(row.day),channels[row.channel ?? 'Cash'],categories[row.category ?? 'General']]]}]);
}

async function exportRows(rows: Entry[], name: string) {
  try {
    const XLSX = await import('xlsx');
    const sheet = XLSX.utils.aoa_to_sheet([
      ['التاريخ','الموكل','البيان','النوع','المبلغ بالجنيه','رقم الحركة','طريقة الدفع','التصنيف','سبب الإلغاء'],
      ...rows.map(r => [r.day, r.clientName || 'المكتب', r.description, r.income ? 'إيراد' : 'مصروف', r.amount, r.id,channels[r.channel ?? 'Cash'],categories[r.category ?? 'General'],r.voidReason ?? '']),
      ...totals(rows).map((v,i) => ['', '', '', accounts[i], v]),
    ]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'كشف الحساب');
    XLSX.writeFile(book, 'كشف_' + name + '_' + cairoDay(new Date()) + '.xlsx');
  } catch { sileo.error({ title: 'تعذّر تصدير كشف الحساب' }); }
}

function FileLink({ id }: { id?: string }) {
  return id && <Link className="office-link" to={'/cases/' + id}>فتح القضية ←</Link>;
}

export default function Finance({ fees, ledger, create, name, edit, all, revision, readOnly }: { readOnly?:boolean; edit:(e:Edit)=>void; all:boolean; revision:number; fees: Fee[]; ledger: Entry[]; create: (a:Action) => void; name?: string }) {
  const office = useAppSelector(s => s.auth.user?.fullName) || 'محامي سمارت';
  const today = cairoDay(new Date());
  const agreed = fees.reduce((s, f) => s + Math.round(f.amount * 100), 0);
  const paid = fees.reduce((s, f) => s + Math.round(f.paid * 100), 0);
  const groups = new Map<string, Fee[]>();
  for (const fee of fees) {
    if (!groups.has(fee.agreementId)) groups.set(fee.agreementId, []);
    groups.get(fee.agreementId)!.push(fee);
  }
  return <>
    {name && (fees.length>0 || ledger.length>0) && <button type="button" className="office-link" onClick={()=>
      printOffice('كشف حساب · '+name,office,'إجمالي الأتعاب '+money(agreed/100)+' · المدفوع '+money(paid/100)+' · المتبقي '+money((agreed-paid)/100),statement(fees,ledger))}>
      <Printer size={17}/>طباعة كشف الحساب المعروض</button>}
    <Measures items={[[ 'المتفق عليه', money(agreed / 100)], ['المحصّل من الأتعاب', money(paid / 100)], ['المتبقي', money((agreed-paid)/100)]]}/>
    {!fees.length && <p>لا توجد اتفاقات مطابقة. تقدر تربط إيراد سابق بقسط عند التحصيل.</p>}
    {[...groups.values()].map(group => {
      const first = group[0];
      return <article className="reg-agreement" key={first.agreementId}>
        <header><h3>{first.title} · {first.clientName}</h3><FileLink id={first.caseId}/></header>
        {group.sort((a,b) => a.due.localeCompare(b.due)).map(f => {
          const left = remaining(f);
          return <div key={f.id} className="reg-part" id={'item-' + f.id}>
            <div><strong>{dateLabel(f.due)}</strong><p>قيمة القسط {money(f.amount)} · المدفوع {money(f.paid)}</p></div>
            {!readOnly && <button className="office-link" onClick={() => edit({fee:f})}>تعديل القسط</button>}
            {left > 0 ? <><strong className={f.due < today ? 'ops-warning' : ''}>{f.due < today ? 'متأخر' : 'متبقي'} · {money(left)}</strong>
              {!readOnly && <OfficeButton secondary onClick={() => create({ kind:'pay', fee:f })}>تحصيل</OfficeButton>}</> : <strong>تم السداد</strong>}
          </div>;
        })}
      </article>;
    })}
    <div className="reg-header"><h3>سجل الحركات</h3>
      {!!ledger.length && <button type="button" className="office-link" onClick={() => void exportRows(ledger, name || 'المكتب')}><Download size={17}/>تصدير Excel</button>}
    </div>
    <Measures items={totals(ledger).map((v,i) => [accounts[i], money(v)])}/>
    {!ledger.length && <p>لا توجد حركات مطابقة.</p>}
    <CashSummary rows={ledger} office={all} readOnly={readOnly} edit={edit} revision={revision}/>
    {ledger.map(row => <article className="reg-line" key={row.id}>
      <div><strong>{row.description}</strong><p>{dateLabel(row.day)} · {row.clientName || 'المكتب'}{row.feeId && ' · مرتبط بقسط'} · {channels[row.channel ?? 'Cash']} · {categories[row.category ?? 'General']}</p></div>
      <b>{row.amount<0 ? 'رد دفعة' : row.income ? 'قبض' : 'صرف'} · {money(Math.abs(row.amount))}</b>
      {row.voidReason ? <strong className="ops-warning">ملغاة · {row.voidReason}</strong> :
        <div className="ops-actions"><button type="button" className="office-link" onClick={() => receipt(row,office)}><Printer size={16}/>إيصال</button>
        {row.refundId ? <span>تم الرد</span> : !readOnly && row.amount > 0 && <button type="button" onClick={() => edit({row})} className="office-link">تصحيح الحركة</button>}</div>}
    </article>)}
  </>;
}
