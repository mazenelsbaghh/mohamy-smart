<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>عينة أحكام النقض · المرحلة الأولى</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5f0;color:#143e3f;font:16px/1.8 Tahoma,Arial,sans-serif}header{background:#10393d;color:white}header>div,main{max-width:1120px;margin:auto;padding:22px 4%}header small{color:#f8dbac}h1,h2,p{margin:0 0 8px}h1{font-size:clamp(22px,4vw,32px)}h2{font-size:19px}small{font-size:14px;color:#4c6867}section,form,.line,footer{display:flex;gap:10px;flex-wrap:wrap;align-items:center}section{align-items:stretch}section>div,article{background:white;padding:14px 18px;border:1px solid #dce5de;border-radius:12px;overflow-wrap:anywhere}section>div{flex:1 1 145px}section b{display:block;font-size:26px}summary,button,select{cursor:pointer}summary,a{color:#00685d}details{margin-block:14px}details p{margin-top:7px}input,select,button{font:inherit;color:inherit;min-width:0;border:1px solid #afc5bf;border-radius:9px;background:white;padding:7px 12px}input{flex:3 1 250px}select{flex:1 1 185px}button{background:#0e625c;color:white}button:disabled{opacity:.45}form{margin:16px 0 6px}article{margin:12px 0}.line{justify-content:space-between}.flag{font-size:14px;padding:3px 10px;background:#fff2db;color:#854618;border-radius:6px}.tag{color:#07665a;background:#e2f3ee}a{text-underline-offset:4px}footer{justify-content:center;margin-top:16px}table{width:100%;text-align:right;border-collapse:collapse}td,th{border-bottom:1px solid #d8dedb;padding:6px 8px}p{max-width:95ch}article p{color:#223938}h2 bdi{white-space:nowrap}details bdi{word-break:break-all}
</style>
<header><div><small>محامي سمارت &nbsp; / &nbsp; المرحلة الأولى &nbsp; / &nbsp; ١٦ ديسمبر ٢٠٢٦</small><h1>عينة أحكام النقض المصرية</h1><p>ألف قيد للمراجعة الداخلية. افتح المصدر لمقارنة المقتطف بسياقه قبل الاستشهاد.</p></div></header>
<main>
<section id="totals"></section>
<details><summary>توزيع العينة وحدود التحقق</summary>
<table><thead><tr><th>التخصص</th><th>المستهدف</th><th>المتاح في العينة</th></tr></thead><tbody id="stats"></tbody></table>
<p>تُحسب كل جلسة برقم الطعن والسنة وتاريخ الجلسة. عيّنة المراجعة جزء من الفهرس. تصنيف الموضوع مستخرج من ألفاظ المصدر، واقتراح النموذج مستقل عنه ويحتاج مراجعة. النص المنشور الذي تظهر فيه الأسباب قد يكون منقوصًا. الملخص الرسمي لا يغني عن قراءة الحكم.</p></details>
<form><input id="term" aria-label="تصفية العينة" placeholder="رقم الطعن والسنة أو كلمة في المقتطف"><select hidden id="wave" aria-label="الدفعة"><option value="">كل الدفعات</option><option value="1">الجديد فقط</option></select><select id="topic" aria-label="الموضوع"></select><select id="kind" aria-label="نوع النص"></select><button type="reset">مسح</button></form>
<small id="count" aria-live="polite"></small><div id="list"></div>
<footer><button id="prev">السابق</button><span id="page"></span><button id="next">التالي</button></footer></main>
<script>
const [info,rows,kinds,bodies]=___DATA___
const el=id=>document.getElementById(id), n=v=>v.toLocaleString('ar-EG',{useGrouping:false})
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const norm=s=>String(s).normalize('NFKC').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\u064b-\u065fـ]/g,'').trim()
el('totals').innerHTML=[[info.LibraryEntry,'قيود الفهرس'],[info.withReasons,'قيود فيها أسباب منشورة'],[info.LegalPrinciple,'مقاطع مرشحة للمراجعة'],[rows.length,'قيود العينة']].map(([a,b])=>'<div><b>'+n(a)+'</b><small>'+b+'</small></div>').join('')
el('stats').innerHTML=Object.entries(info.topics).map(([t,v])=>'<tr><td>'+esc(t)+'</td><td>'+n(info.targets[t]||0)+'</td><td>'+n(v)+'</td></tr>').join('')
el('topic').add(new Option('كل الموضوعات',''));el('kind').add(new Option('كل أنواع النصوص',''))
for(const t of Object.keys(info.topics))el('topic').add(new Option(t,t))
for(const [k,v] of Object.entries(info.pilotSources))el('kind').add(new Option(kinds[k]+' ('+n(v)+')',k))
if(info.expanded){
 document.title=document.querySelector('h1').textContent='أحكام النقض المصرية · مراجعة المصادر'
 document.querySelector('header p').textContent='ابحث برقم الطعن والسنة أو بكلمة من المقتطف. قد تظهر عدة مواد لنفس الجلسة. راجع الأصل قبل الاستشهاد.'
 document.querySelector('main>details').remove()
 el('wave').hidden=false
 el('term').setAttribute('aria-label','بحث في المقتطفات')
 el('totals').lastElementChild.innerHTML='<b>'+n(info.withPublishedText)+'</b><small>قيود لها مادة منشورة</small>'
}
const terms=rows.map(r=>norm([r[2],r[3],r[4],r[6],r[7],r[11]].join(' ')))
let result=rows,page=0
function card([a,b,d,br,t,k,q,title,pg,url,sha,issues,ai,weight,total,id,isNew]){
 const saved=info.expanded?'<details data-doc="'+id+'"><summary>قراءة النص المحفوظ</summary><p style="white-space:pre-line"></p></details>':''
 const label=esc(title)+(pg?' · ص '+esc(pg):'')
 const link=/^https?:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+label+' ↗</a>':label
 return '<article><div class="line"><span class="tag flag">'+esc(t)+'</span><small>'+esc(kinds[k])+(isNew?' · جديد':'')+'</small></div><h2>الطعن '+n(a)+' لسنة '+n(b)+' ق &nbsp; · &nbsp; <bdi>'+d+'</bdi></h2><p>'+esc(q)+'</p>'+(issues?'<small>'+esc(issues)+'</small><br>':'')+link+saved+'<details><summary>مراجعة التصنيف والمصدر</summary><small>'+n(total)+' مقاطع مرشحة من هذا النص'+(ai?' · اقتراح النموذج المحلي «'+esc(ai)+'»':'')+'</small><br><small>بصمة النص <bdi>'+esc(sha)+'</bdi></small></details></article>'
}
el('list').addEventListener('toggle',async event=>{
 const section=event.target,id=section.dataset.doc
 if(!section.open||!id)return
 const area=section.querySelector('p')
 if(area.textContent)return
 area.textContent='جارٍ فتح المادة…'
 try{
  const bytes=Uint8Array.from(atob(bodies[id]),ch=>ch.charCodeAt(0))
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  area.textContent=await new Response(stream).text()
 }catch{
  area.textContent='تعذّر فتح النسخة المحفوظة. يمكنك الرجوع لرابط النشر أعلاه.'
 }
},true)
function render(){
 el('count').textContent=n(result.length)+(info.expanded?' مادة منشورة · '+n(new Set(result.map(r=>r.slice(0,3).join('/'))).size)+' قيد':' نتيجة في العينة')
 el('list').innerHTML=result.slice(page*10,page*10+10).map(card).join('')
 el('page').textContent=result.length?n(page+1)+' / '+n(Math.ceil(result.length/10)):''
 el('prev').disabled=!page;el('next').disabled=(page+1)*10>=result.length
}
function filter(){
 const q=norm(el('term').value),m=q.match(/^(\d+)(?:\s*(?:لسنة|\/)\s*|\s+)(\d+)$/)
 page=0
 result=rows.filter((r,i)=>(!el("wave").value||r[16]===1)&&(!el('topic').value||el('topic').value===r[4])&&(!el('kind').value||el('kind').value===r[5])&&(!q||(m?r[0]===+m[1]&&r[1]===+m[2]:/^\d+$/.test(q)?r[0]===+q:terms[i].includes(q))))
 render()
}
el('wave').onchange=el('term').oninput=el('topic').onchange=el('kind').onchange=filter
document.querySelector('form').onreset=()=>setTimeout(filter,0)
document.querySelector('form').onsubmit=e=>{e.preventDefault();filter()}
el('next').onclick=()=>{page++;render();el('count').scrollIntoView()}
el('prev').onclick=()=>{page--;render();el('count').scrollIntoView()}
render()
</script></html>
