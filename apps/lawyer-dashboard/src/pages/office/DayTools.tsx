import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { sileo } from 'sileo';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import api from '../../APIs/api';
import { OfficeButton } from '../../components/office/OfficeUI';
import FormModal from '../../components/ui/form/FormModal';
import { useOfficeData } from '../../hooks/useOfficeData';
import { cairoDay, type QueueItem } from './officeQueue';

type Directory = {
  clients:{id:string;clientName:string;phoneNumber:string}[];
  files:{clientId?:string;title:string;number:string;court:string;type:string;apponentName:string}[];
  types:string[];
};
const columns = ['الموكل','الهاتف','عنوان القضية','رقم القضية والسنة','المحكمة','نوع القضية','الخصم'];

async function workbook(data:Directory,template:boolean) {
  const x = await import('xlsx');
  const book=x.utils.book_new();
  const rows=[columns];
  const byClient=new Map(data.clients.map(c=>[c.id,c]));
  if(!template) {
    const linked=new Set(data.files.map(f=>f.clientId));
    for(const f of data.files){
      const c=byClient.get(f.clientId||'');
      rows.push([c?.clientName??'',c?.phoneNumber??'',f.title,f.number,f.court,f.type,f.apponentName]);
    }
    for(const c of data.clients) if(!linked.has(c.id)) rows.push([c.clientName,c.phoneNumber]);
  }
  const sheet=x.utils.aoa_to_sheet(rows);
  sheet['!cols']=columns.map(()=>({wch:24}));
  x.utils.book_append_sheet(book,sheet,'الموكلون والقضايا');
  x.utils.book_append_sheet(book,x.utils.aoa_to_sheet(data.types.map(t=>[t])),'أنواع القضايا');
  x.writeFile(book,template?'نموذج_المكتب.xlsx':'دليل_المكتب.xlsx');
}

function Transfer({close,refresh}:{close:()=>void;refresh:()=>void}){
  const { canWrite } = useOfficeAccess();
  const [revision,retry]=useState(0);
  const directory=useOfficeData<Directory>('directory',revision);
  const data=directory?.data;
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const [preview,show]=useState('');
  const [rows,setRows]=useState<object[]>([]);
  async function request(action:()=>Promise<void>) {
    if(busy)return;
    wait(true);fail('');
    try{await action();}
    catch(e){fail(isAxiosError(e) && e.response?.data?.message || 'راجع النموذج وعناوين الأعمدة وحاول تاني.');}
    finally{wait(false);}
  }
  async function parse(file:File) {
    setRows([]);show('');
    if(file.size>4*1024*1024) return fail('الحد الأقصى ٤ ميجابايت.');
    const x=await import('xlsx');
    const book=x.read(await file.arrayBuffer(),{sheetRows:2002});
    const [head,...values]=x.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:'',blankrows:false});
    if(!head || columns.some((v,i)=>head[i]!==v) || !values.length || values.length>2000) return fail('استخدم النموذج وأدخل من ١ إلى ٢٠٠٠ صف.');
    const parsed=values.map(([name,phone,title,number,court,type,opponent])=>({name,phone:phone.trim().replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))),title,number,court,type,opponent}));
    const response=await api.post('/office/import',{rows:parsed,preview:true});
    show(response.data.data);setRows(parsed);
  }
  return <FormModal isOpen appearance="office" title="نقل الموكلين والقضايا" isDismissable={false} onClose={()=>!busy&&close()}>
    <div className="office-task-form reg-form">
      <AccessNotice/>
      {canWrite && <p>ابدأ بالنموذج، واكتب الهاتف كنص مع الصفر. اترك بيانات القضية فارغة لإضافة موكل فقط. أنواع القضايا في الورقة الثانية.</p>}
      <div className="ops-actions">{[true,false].map(t=><OfficeButton key={String(t)} secondary disabled={!data?.clients||busy} onClick={()=>data&&request(()=>workbook(data,t))}>{t?'تنزيل النموذج':'تصدير الدليل Excel'}</OfficeButton>)}</div>
      {directory && !data?.clients && <button className="office-link" onClick={()=>retry(n=>n+1)}>تعذّر تحميل الدليل · إعادة المحاولة</button>}
      <p>نسخة سجلات المكتب تشمل الدليل والمهام والأجندة والأقساط والخزينة والجرد والأصول والتواصل والتذكيرات وسجل النشاط. لا تشمل ملفات المستندات ومحتوى المسودات. احفظها في مكان آمن.</p>
      <OfficeButton secondary disabled={busy} onClick={()=>request(async()=>{
        const result=(await api.get('/office/export')).data.data;
        if(result?.version!==1 || !Array.isArray(result.tasks) || !Array.isArray(result.ledger)) {
          fail('تعذّر تجهيز نسخة المكتب. أعد المحاولة.');return;
        }
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
        a.download='office-'+cairoDay(new Date())+'.json';
        a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
      })}>تنزيل سجلات المكتب JSON</OfficeButton>
      {canWrite && <label className="office-field">معاينة ملف Excel
        <input type="file" accept=".xlsx" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void request(()=>parse(f));}}/>
      </label>}
      {busy && <p role="status">جارٍ التنفيذ…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && <strong>{preview}</strong>}
      {canWrite && !!rows.length && <OfficeButton disabled={busy} onClick={()=>request(async()=>{
        const result=await api.post('/office/import',{rows,preview:false});
        show('تم الاستيراد · '+result.data.data);setRows([]);refresh();
      })}>تأكيد الاستيراد وتخطي المكرر</OfficeButton>}
      <OfficeButton secondary disabled={busy} onClick={close}>إغلاق</OfficeButton>
    </div>
  </FormModal>;
}

function calendar(rows:QueueItem[]) {
  const events=rows.filter(r=>r.day>=cairoDay(new Date())&&!r.task?.completedAt).map(r=>{
    const day=r.day.replaceAll('-','');
    const start=r.time?'DTSTART;TZID=Africa/Cairo:'+day+'T'+r.time.replace(':','')+'00':'DTSTART;VALUE=DATE:'+day;
    const title=r.title.replaceAll('\\','\\\\').replace(/\r?\n/g,'\\n').replace(/[,;]/g,m=>'\\'+m);
    return ['BEGIN:VEVENT','UID:'+r.key+'@mohamysmart','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').split('.')[0]+'Z',start,
      'SUMMARY:'+title,'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-P1D','DESCRIPTION:موعد المكتب غدًا','END:VALARM',
      ...(r.time?['BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:-PT1H','DESCRIPTION:موعد المكتب خلال ساعة','END:VALARM']:[]),'END:VEVENT'];
  });
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Mohamy Smart//Office//AR',...events.flat(),'END:VCALENDAR',''].join('\r\n');
}

export function DayTools({rows,refresh}:{rows:QueueItem[];refresh:()=>void}){
  const { canWrite } = useOfficeAccess();
  const [params, setParams] = useSearchParams();
  const [open,set]=useState(false);
  function closeTransfer() {
    set(false);
    if (params.has('import')) {
      const next = new URLSearchParams(params);
      next.delete('import');
      setParams(next, {replace:true});
    }
  }
  const [revision,reload]=useState(0);
  const enabled=useOfficeData<boolean>('digest',revision)?.data;
  const [saving,wait]=useState(false);
  async function toggleEmail(){
    if(saving || (!enabled && !window.confirm('إرسال ملخص بالمواعيد والمستحقات إلى بريدك المؤكد الساعة ٧ صباحًا بتوقيت القاهرة حتى لو التطبيق مقفول؟')))return;
    wait(true);
    try{
      await api.put('/office/digest',JSON.stringify(!enabled),{headers:{'Content-Type':'application/json'}});
      reload(n=>n+1);
      sileo.success({title:enabled?'تم إيقاف التذكير':'تم تفعيل التذكير الصباحي'});
    }catch(e){sileo.error({title:isAxiosError(e)&&e.response?.data?.message || 'تعذّر تغيير إعداد التذكير'});}
    finally{wait(false);}
  }
  return <div className="ops-actions ops-tools">
    {(canWrite || enabled) && typeof enabled==='boolean' && <button className="office-link" disabled={saving} onClick={toggleEmail}>{enabled?'إيقاف التذكير بالبريد':'تفعيل التذكير بالبريد'}</button>}
    {canWrite && <Link className="office-link" to="/agenda?add=1">إضافة موعد</Link>}
    <button className="office-link" onClick={()=>set(true)}>{canWrite ? 'استيراد وتصدير' : 'تصدير السجلات'}</button>
    {rows.some(r=>r.day>=cairoDay(new Date())&&!r.task?.completedAt) && <button className="office-link" onClick={()=>{
      if(!window.confirm('تنزيل نسخة من المواعيد الظاهرة والقادمة بعناوينها؟ استورد الملف في تقويمك الخاص لتنبيهات اليوم السابق وقبل الموعد بساعة. لا تتزامن التغييرات تلقائيًا.'))return;
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([calendar(rows)],{type:'text/calendar;charset=utf-8'}));
      a.download='office.ics';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
    }}>نقل المواعيد للتقويم</button>}
    {(open || (canWrite && params.get("import")==="1")) && <Transfer close={closeTransfer} refresh={refresh}/>}
  </div>;
}
