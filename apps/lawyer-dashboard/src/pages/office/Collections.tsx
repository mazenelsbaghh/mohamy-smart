import { Link } from 'react-router-dom';
import { useState } from 'react';
import { cairoDay, dateLabel, numberLabel } from './officeQueue';
import { money, remaining, type Fee } from './registerData';
import { OfficeButton, OfficeTabs } from '../../components/office/OfficeUI';
import { useOfficeAccess } from './useOfficeAccess';
import { printOffice } from './officePrint';

export function Collections({fees,pay}:{fees:Fee[];pay:(f:Fee)=>void}) {
  const [filter,select]=useState(0);
  const {canWrite}=useOfficeAccess();
  const today=cairoDay(new Date());
  const due=fees.filter(f=>remaining(f)>0 && f.due<=today && (filter===0 || (filter===1 ? f.due<today : f.due===today)))
    .sort((a,b)=>a.due.localeCompare(b.due));
  const balance=money(due.reduce((total,f)=>total+Math.round(remaining(f)*100),0)/100);
  const labels=['حتى اليوم','متأخر','اليوم'];
  return <>
    <OfficeTabs labels={labels} active={filter} onChange={select}/>
    <div className="reg-header"><h3>مطلوب تحصيله · {balance}</h3>
      {!!due.length && <button type="button" className="office-link" onClick={()=>printOffice('متابعة التحصيل',labels[filter],balance,
        [{title:'الأقساط المستحقة',headers:['الموكل','البيان','الاستحقاق','المتبقي'],rows:due.map(f=>[f.clientName,f.title,dateLabel(f.due),money(remaining(f))])}])}>طباعة القائمة</button>}</div>
    {!due.length && <p role="status">لا توجد أقساط مستحقة في هذه القائمة.</p>}
    {due.map(f=><article key={f.id} className="reg-line">
      <div><Link className="office-link" to={'/clients/'+f.clientId+'?tab=accounts'}>{f.clientName} ←</Link>
        <p>{f.title} · {dateLabel(f.due)}</p>
        {f.due<today && <strong className="ops-warning">متأخر {numberLabel((Date.parse(today)-Date.parse(f.due))/86400000)} يوم</strong>}
      </div>
      <strong>{money(remaining(f))}</strong>
      {canWrite && <OfficeButton secondary onClick={()=>pay(f)}>تحصيل القسط</OfficeButton>}
    </article>)}
  </>;
}
