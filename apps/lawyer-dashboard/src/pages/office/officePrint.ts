import { dateLabel, cairoDay } from './officeQueue';
import { money, remaining, categories, type Entry, type Fee } from './registerData';
import { sileo } from 'sileo';

export type PrintTable = { title:string; headers:string[]; rows:string[][] };
export function statement(fees:Fee[], ledger:Entry[]):PrintTable[] {
  return [
    {title:'الأتعاب والأقساط',headers:['الاتفاق','الاستحقاق','القيمة','المدفوع','المتبقي'],
      rows:fees.map(f=>[f.title,dateLabel(f.due),money(f.amount),money(f.paid),money(remaining(f))])},
    {title:'الحركات غير الملغاة',headers:['التاريخ','البيان','التصنيف','نوع الحركة','القيمة'],
      rows:ledger.filter(e=>!e.voidReason).map(e=>[dateLabel(e.day),e.description,categories[e.category || 'General'],
        e.amount<0?'رد دفعة':e.income?'قبض':'صرف',money(Math.abs(e.amount))])}
  ];
}

// Build text nodes only. Client names and ledger descriptions are user-supplied.
export function printOffice(title:string,subtitle:string,summary:string,tables:PrintTable[]) {
  const frame=document.createElement('iframe');
  frame.title=title;
  frame.style.cssText='position:fixed;inset:0;width:0;height:0;border:0';
  document.body.append(frame);
  const doc=frame.contentDocument;
  const view=frame.contentWindow;
  if(!doc || !view) { frame.remove(); sileo.error({title:'تعذّر تجهيز الطباعة'}); return; }
  doc.documentElement.dir='rtl';
  doc.documentElement.lang='ar';
  function append(parent:HTMLElement,tag:string,value='') {
    const element=doc!.createElement(tag);
    element.textContent=value;
    parent.append(element);
    return element;
  }
  append(doc.head,'style','@page{size:A4;margin:16mm}body{font:11pt/1.7 Arial,sans-serif;overflow-wrap:anywhere}h1,h2,p{margin:4mm 0;break-after:avoid}h2{font-size:14pt}table{border-collapse:collapse;width:100%}th,td{padding:6pt;border-bottom:1px solid #bbb;text-align:start}tr{break-inside:avoid}th{border-bottom:2px solid}footer{margin-top:24pt}');
  append(doc.body,'small',dateLabel(cairoDay(new Date())));
  append(doc.body,'h1',title);
  append(doc.body,'h2',subtitle);
  append(doc.body,'p',summary);
  for(const section of tables){
    if(!section.rows.length) continue;
    append(doc.body,'h2',section.title);
    const table=append(doc.body,'table');
    const header=append(append(table,'thead'),'tr');
    section.headers.forEach(label=>append(header,'th',label));
    const body=append(table,'tbody');
    for(const row of section.rows){
      const tr=append(body,'tr');
      row.forEach(value=>append(tr,'td',value));
    }
  }
  append(doc.body,'footer','التوقيع ................................................');
  view.addEventListener('afterprint',()=>frame.remove(),{once:true});
  window.setTimeout(()=>frame.remove(),120000);
  view.print();
}
