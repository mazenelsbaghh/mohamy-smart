import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useOfficeData } from '../../hooks/useOfficeData';
import { dateLabel, numberLabel } from './officeQueue';
import { money } from './registerData';
import { Measures } from './Measures';

type Info = {total:number;paid:number;originals:number;last?:{summary:string;day:string};next?:{title:string;date:string}};
export default function ClientOverview({id,phone,name}:{id:string;phone?:string|null;name:string}){
  const info=useOfficeData<Info>('clients/'+id+'/summary',0)?.data;
  const [text,write]=useState('');
  if (!info || typeof info.total !== 'number')return null;
  const number=(phone||'').replace(/[^0-9]/g,'').replace(/^01/,'201');
  const appointment=info.next && info.next.title+' · '+new Date(info.next.date).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'});
  const templates=[
    ['تذكير بموعد',appointment ? 'نذكّركم بالموعد القادم '+appointment:'نذكّركم بموعدنا يوم '],
    ['نتيجة جلسة','نحيطكم علمًا بأن قرار الجلسة هو '],
    ['طلب مستند','برجاء موافاتنا بالمستند التالي لاستكمال الإجراءات '],
    ['تذكير بالسداد','المتبقي من الأتعاب '+money(info.total-info.paid)+'. برجاء التواصل لتنسيق السداد.'],
    ['تأكيد استلام','نؤكد استلام مبلغ '],
    ['تحديث القضية','نوافيكم بآخر تطورات القضية '],
  ];
  return <section className="office-panel reg-panel mb-4">
    <Measures items={[['إجمالي الأتعاب',money(info.total)],['المدفوع',money(info.paid)],['المتبقي',money(info.total-info.paid)],['الأصول في المكتب',numberLabel(info.originals)]]}/>
    {appointment && <p>الموعد القادم · {appointment}</p>}
    {info.last && <p>آخر تواصل · {dateLabel(info.last.day)} · {info.last.summary}</p>}
    <div className="ops-actions">
      {phone && <a className="office-link" href={'tel:'+phone}>اتصال</a>}
      <Link className="office-link" to={'/clients/'+id+'?tab=accounts'}>حساب الموكل</Link>
      <select aria-label="تجهيز رسالة" className="p-2 rounded-lg bg-transparent" value="" onChange={e=>write('أستاذ/ '+name+'، '+e.target.value)}>
        <option value="" disabled>تجهيز رسالة</option>
        {templates.map(([label,body])=><option key={label} value={body}>{label}</option>)}
      </select>
    </div>
    {text && <><label className="office-field">راجع الرسالة قبل فتح واتساب<textarea value={text} rows={3} onChange={e=>write(e.target.value)}/></label>
      <div className="ops-actions">{number && <a className="office-link" rel="noreferrer" target="_blank" href={'https://wa.me/'+number+'?text='+encodeURIComponent(text)}>فتح واتساب للمراجعة</a>}
      <button className="office-link" onClick={()=>write('')}>إلغاء</button></div></>}
  </section>;
}
