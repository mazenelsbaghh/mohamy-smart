<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>أحكام النقض | نصوص للمذكرة</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5f0;color:#1c383b;font:16px/1.8 Tahoma,Arial,sans-serif}header{background:#10393d;color:white}main,header>div{width:min(94%,1060px);margin:auto;padding:24px 0}header small{color:#ebce97}h1,h2,p{margin:0 0 9px}h1{font-size:clamp(25px,4vw,33px)}h2{font-size:20px}small{font-size:14px;color:#4e6968}
article{background:white;border:1px solid #d6e0da;border-radius:14px;padding:18px;margin:16px 0;overflow-wrap:anywhere}
form,.line,footer{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.line{justify-content:space-between}form{margin-bottom:12px}input,select,button{min-width:0;max-width:100%;background:white;color:inherit;font:inherit;padding:7px 12px;border:1px solid #abc2be;border-radius:9px}input{flex:2 1 300px}select{flex:1 1 165px}button{color:white;background:#116150}button,select,summary{cursor:pointer}button:disabled{opacity:.46}summary,a{color:#006057;text-underline-offset:4px}section{border-top:1px solid #d6e0da;padding:13px 0}aside{color:#7b4900;background:#fff1cf;padding:9px}blockquote{margin:6px 0 12px;border-inline-start:3px solid #d5b47a;padding:3px 14px;font-size:18px}mark{background:#fff0a2}details,.line{margin:9px 0}details p{white-space:pre-line}textarea{display:block;width:100%;height:130px;font:inherit}footer{justify-content:center}.source{background:#eff4ef;padding:12px;max-height:470px;overflow:auto}
</style>
<header><div><small>محامي سمارت &nbsp; / &nbsp; مكتبة النقض المصرية</small>
<h1>نصوص من أسباب أحكام النقض</h1><p>اقرأ السياق قبل نسخ النص والإحالة. تحقق من ملاءمة الحكم لدفاعك ومن النص القانوني المنطبق وقت الواقعة.</p></div></header>
<main><form><input id="term" aria-label="البحث" type="search" placeholder="رقم الطعن وسنته مثل ٨٦٧ / ٥٢ أو عبارة من النص">
<select id="cohort" aria-label="المجموعة"><option value="">كل النصوص</option><option value="focus">من الـ٢٠٬٠٦٢ مقطع</option></select>
<select id="branch" aria-label="الفرع"><option value="">كل الفروع</option></select>
<button type="reset">مسح</button></form>
<small id="count" aria-live="polite"></small>
<details><summary>ما الذي تثبته المطابقة؟</summary><p>النص منقول من الموضع المعروض في نشر قانوني يؤيده مرجع آخر في بيانات القيد. اعتمد الفرز على مطابقة لغوية، وقد ينقل الحكم أقوال خصم أو حكمًا سابقًا. لا تضمن المطابقة اكتمال النص أو سريان القاعدة. كل بطاقة لجلسة محددة، وقد يجتمع فيها أكثر من نص. تظل الملخصات الرسمية منفصلة.</p></details>
<div id="list"></div><footer><button id="prev">السابق</button><span id="page"></span><button id="next">التالي</button></footer></main>
<script>
const [cards,bodies,focus]=___CARDS___
const el=id=>document.getElementById(id),ar=n=>n.toLocaleString('ar-EG')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const link=(url,name)=>/^https:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(name)+' ↗</a>':''
const norm=s=>s.normalize('NFKC').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/[۰-۹]/g,x=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(x)).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[ـ\u064b-\u065f\u200b-\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim()
const citations=new Map(cards.flatMap(c=>c[7].map(r=>[r[14],r])))
const byText=new Map([...citations].map(([pid,r])=>[pid,norm([r[5],r[7],r[3]].join(' '))]))
for(const branch of [...new Set(cards.map(c=>c[4]||'غير محدد'))].sort())el('branch').add(new Option(branch,branch))
function passage(r){
 return '<section><blockquote>«'+esc(r[5])+'»</blockquote><p>'+esc(r[6])+'</p>'+
 '<div class="line"><small>مقطع '+r[14]+' · '+esc(r[15])+'</small><button data-id="'+r[14]+'">نسخ النص والإحالة</button></div>'+
 '<details><summary>راجع السياق والمصدر</summary><p>'+esc(r[16])+'<mark>'+esc(r[5])+'</mark>'+esc(r[17])+'</p>'+
 link(r[9],r[7])+'<br>'+link(r[10],'مرجع تأييد بيانات الطعن')+'</details>'+
 '<details data-doc="'+r[11]+'"><summary>اقرأ النص المحفوظ من النشر</summary><p class="source"></p></details></section>'
}
function card(c){
 return '<article><h2>الطعن '+ar(+c[1])+' لسنة '+ar(+c[2])+' ق · <bdi>'+c[3]+'</bdi> · '+esc(c[4]||'فرع غير محدد')+'</h2>'+
 (c[6]?'<aside>رقم الطعن والسنة واردان في أكثر من جلسة. راجع التاريخ والفرع عند النقل.</aside>':'')+c[7].map(passage).join('')+'</article>'
}
let shown=[],page=0
function show(){
 el('count').textContent=ar(shown.length)+' قيد طعن وجلسة · '+ar(shown.reduce((total,c)=>total+c[7].length,0))+' نص من الأسباب'
 el('list').innerHTML=shown.slice(page*6,page*6+6).map(card).join('')||'<p>مفيش نتائج مطابقة في النصوص المختارة.</p>'
 el('prev').disabled=page===0
 el('next').disabled=(page+1)*6>=shown.length
 el('page').textContent=shown.length?ar(page+1)+' / '+ar(Math.ceil(shown.length/6)):''
}
function filter(){
 const q=norm(el('term').value),branch=el('branch').value
 const m=q.match(/^(?:الطعن\s*(?:رقم\s*)?)?(\d+)(?:\s*(?:لسنة|\/)\s*(\d+)\s*ق?)?$/)
 shown=[]
 for(const c of cards){
   if(branch&&(c[4]||'غير محدد')!==branch)continue
   if(m&&(+c[1]!==+m[1]||m[2]&&+c[2]!==+m[2]))continue
   const rows=c[7].filter(r=>(!el('cohort').value||r[15]===focus)&&(m||byText.get(r[14]).includes(q)))
   if(rows.length)shown.push([...c.slice(0,7),rows])
 }
 page=0;show()
}
el('list').onclick=async e=>{
 const b=e.target.closest('button[data-id]')
 if(!b)return
 const r=citations.get(b.dataset.id),text='«'+r[5]+'»\n('+r[6]+')'
 try{await navigator.clipboard.writeText(text);b.textContent='تم النسخ'}
 catch{
   const area=b.parentElement.querySelector('textarea')||document.createElement('textarea')
   area.readOnly=true;area.value=text;b.parentElement.append(area);area.select();b.textContent='انسخ النص المحدد'
 }
}
el('list').addEventListener('toggle',async e=>{
 const panel=e.target,doc=panel.dataset.doc
 if(!doc||!panel.open)return
 const p=panel.querySelector('p')
 if(p.textContent)return
 try{
  const bytes=Uint8Array.from(atob(bodies[doc]),x=>x.charCodeAt(0))
  p.textContent=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
 }catch{p.textContent='تعذّر عرض النص هنا. افتح رابط المصدر.'}
},true)
const form=document.querySelector('form')
form.oninput=filter
form.onreset=()=>setTimeout(filter,0)
form.onsubmit=e=>{e.preventDefault();filter()}
el('prev').onclick=()=>{page--;show();el('count').scrollIntoView()}
el('next').onclick=()=>{page++;show();el('count').scrollIntoView()}
filter()
</script></html>
