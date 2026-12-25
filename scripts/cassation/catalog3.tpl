<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>مكتبة أحكام النقض | محامي سمارت</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5f0;color:#143e3f;font:16px/1.8 Tahoma,Arial,sans-serif}
header{color:white;background:#10393d}header div,main{max-width:1110px;margin:auto;padding:22px 4%}
header small{color:#f8dbac}h1,h2,p{margin:0 0 8px}h1{font-size:clamp(23px,4vw,34px)}h2{font-size:19px}
small{font-size:14px;color:#4c6867}section,form,.line,footer{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
section{align-items:stretch}section>div,article{background:white;padding:14px 18px;border:1px solid #dce5de;border-radius:12px;overflow-wrap:anywhere}
section>div{flex:1 1 145px}section b{display:block;font-size:26px}summary,button,select{cursor:pointer}
summary,a{color:#00685d}details{margin-block:14px}details p{margin-top:7px}
input,select,button{font:inherit;color:inherit;min-width:0;max-width:100%;border:1px solid #afc5bf;border-radius:9px;background:white;padding:7px 12px}
input{flex:2 1 340px}select{flex:1 1 190px}button{background:#0e625c;color:white}button:disabled{opacity:.45}
form{margin:15px 0}article{margin:12px 0}.line{justify-content:space-between}.flag{font-size:14px;padding:3px 10px;background:#fff2db;color:#854618;border-radius:6px}
.tag{color:#07665a;background:#e2f3ee}a{text-underline-offset:4px}footer{justify-content:center;margin-top:16px}
article p{color:#223938}h2 bdi{white-space:nowrap}details bdi{word-break:break-all}
.read{white-space:pre-line;border-inline-start:3px solid #85b2a7;padding-inline-start:14px}
</style>
<header><div><small>محامي سمارت &nbsp; / &nbsp; مكتبة المراجعة &nbsp; / &nbsp; الدفعة الثالثة</small>
<h1>أحكام محكمة النقض المصرية</h1><p>ابحث برقم الطعن والسنة أو بكلمة في المقتطفات. للبحث داخل المواد المحفوظة اكتب عبارة واضغط «بحث في النصوص». افتح مرجع النشر لمراجعة السياق قبل الاستشهاد.</p></div></header>
<main><section id="metrics"></section>
<details><summary>إزاي تقرأ درجات المصدر؟</summary>
<p>رسمي يعني أن المادة منشورة في أرشيف المحكمة. موثوق يعني كتابًا محددًا له نسخة محفوظة ورقم صفحة. شبه موثوق يعني أن بيانات الطعن تطابقت مع مرجع آخر. المطابقة لا تضمن اتفاق النصوص أو استقلال أصل النشر. استبعدنا المصادر المنفردة غير المؤيدة من نتائج البحث.</p>
<p>كل جلسة تتحدد برقم الطعن والسنة وتاريخ الجلسة. قد تكون لها عدة مواد. وجود أسباب منشورة لا يضمن اكتمال النص. الموضوعات تصنيفات أولية، وكل المواد تنتظر الاعتماد القانوني.</p></details>
<form><input id="term" aria-label="البحث" placeholder="مثلاً ٢١٩١٠ / ٧١ أو بطلان التفتيش">
<select id="trust" aria-label="درجة المصدر"><option value="">كل درجات المصدر</option></select>
<select id="kind" aria-label="نوع المادة"><option value="">كل أنواع النصوص</option></select>
<select id="origin" aria-label="الناشر"><option value="">كل المصادر</option></select>
<select id="branch" aria-label="الفرع"><option value="">كل الفروع</option></select>
<select id="topic" aria-label="التصنيف"><option value="">كل الموضوعات</option></select>
<select id="added" aria-label="الدفعة"><option value="">كل الدفعات</option><option value="1">الإضافات فقط</option></select>
<button id="deep" type="button" disabled>بحث في النصوص</button><button type="reset">مسح الفلاتر</button></form>
<div id="scan" role="status"></div><small id="count" aria-live="polite"></small><div id="list"></div>
<footer><button id="prev">السابق</button><span id="number"></span><button id="next">التالي</button></footer></main>
<script>
'use strict'
const [stats,labels,publications,rows,bodies]=___DATA___
const el=id=>document.getElementById(id),ar=n=>n.toLocaleString('ar-EG')
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const norm=t=>String(t).normalize('NFKC').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/[۰-۹]/g,x=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(x)).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\u064b-\u065fـ\u200b-\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim().toLowerCase()
const link=(pid,page='')=>{
 const [name,url]=publications[pid]
 const title=esc(name)+(page?' · ص '+esc(page):'')
 return /^https?:\/\//.test(url)?'<a href="'+esc(url)+'" target="_blank" rel="noreferrer noopener">'+title+' ↗</a>':title
}
el('metrics').innerHTML=Object.entries(stats).map(([k,v])=>'<div><b>'+ar(v)+'</b><small>'+esc(k)+'</small></div>').join('')
const options=(id,values)=>{for(const [k,v] of Object.entries(values))el(id).add(new Option(v,k))}
for(const key of ['trust','kind','origin'])options(key,labels[key])
for(const [id,i]of [['branch',4],['topic',10]]){
 const choices=[...new Set(rows.flatMap(r=>[r[i]].flat()))].filter(Boolean).sort((a,b)=>a.localeCompare(b,'ar'))
 for(const v of choices)el(id).add(new Option(v,v))
}
const terms=rows.map(r=>norm([r[3],r[4],r[9],r[10].join(' '),publications[r[7]][0]].join(' ')))
let result=rows,page=0,version=0,scanning=false,phrase=""
const contexts=new Map()
const size=8
function card(r){
 const [eid,a,y,date,branch,trust,kind,pub,pg,quote,topics,doc,proof,info,newly,hash]=r
 return '<article><div class="line"><span class="flag '+(trust==='supported'?'':'tag')+'">'+esc(labels.trust[trust])+'</span><small>'+esc(labels.kind[kind])+(newly?' · جديد':'')+'</small></div>'+
 '<h2>الطعن '+ar(a)+' لسنة '+ar(y)+' ق · <bdi>'+date+'</bdi></h2><small>'+esc([branch,...topics].filter(Boolean).join(' · '))+'</small>'+
 '<p>'+esc(contexts.get(doc)||quote)+'</p>'+link(pub,pg)+
 '<details data-doc="'+doc+'"><summary>قراءة النص المحفوظ</summary><p class="read"></p></details>'+
 '<details><summary>سبب التصنيف ومرجع المطابقة</summary><p>'+esc(info)+'</p>'+(proof?link(...proof)+'<br>':'')+
 '<small>بصمة النص <bdi>'+esc(hash)+'</bdi></small></details></article>'
}
function show(){
 el('count').textContent=ar(result.length)+' مادة منشورة · '+ar(new Set(result.map(r=>r[0])).size)+' قيد'
 el('list').innerHTML=result.length?result.slice(page*size,page*size+size).map(card).join(''):scanning?'':'<p>مفيش نتيجة مطابقة في المواد المؤهلة. جرّب رقم الطعن أو امسح الفلاتر.</p>'
 el('number').textContent=result.length?ar(page+1)+' / '+ar(Math.ceil(result.length/size)):''
 el('prev').disabled=!page;el('next').disabled=(page+1)*size>=result.length
}
function filter(full=false){
 contexts.clear()
 version++
 scanning=full===true
 phrase=scanning?norm(el("term").value):""
 el("scan").textContent=""
 el("deep").disabled=!norm(el("term").value)
 el("deep").textContent=scanning?"وقف البحث":"بحث في النصوص"

 const q=norm(el('term').value),m=q.match(/^(?:الطعن\s*(?:رقم\s*)?)?(\d+)\s*(?:لسنة|\/|\s)\s*(\d+)\s*ق?$/)
 const [trust,kind,origin,branch,topic,added]=['trust','kind','origin','branch','topic','added'].map(x=>el(x).value)
 page=0
 result=rows.filter((r,i)=>(!trust||r[5]===trust)&&(!kind||r[6]===kind)&&(!origin||publications[r[7]][2]===origin)&&(!branch||r[4]===branch)&&(!topic||r[10].includes(topic))&&(!added||r[14])&&(scanning||!q||(m?r[1]===+m[1]&&r[2]===+m[2]:/^\d+$/.test(q)?r[1]===+q:terms[i].includes(q))))
 if(scanning){
   const pool=result
   result=[]
   searchBodies(pool,version)
 }
 show()
}
async function readBody(id){
 const bytes=Uint8Array.from(atob(bodies[id]),ch=>ch.charCodeAt(0))
 return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}
async function searchBodies(pool,token){
 const q=phrase
 let failed=0
 for(let start=0;start<pool.length;start+=48){
   const batch=pool.slice(start,start+48)
   const hits=await Promise.all(batch.map(async r=>{
     try{
       const original=await readBody(r[11])
       if(token!==version||!norm(original).includes(q))return false
       const width=330+q.length
       for(let offset=0;offset<original.length;offset+=180){
         const piece=original.slice(offset,offset+width)
         if(norm(piece).includes(q)){
           contexts.set(r[11],(offset?'… ':'')+piece+(offset+width<original.length?' …':''))
           break
         }
       }
       return true
     }
     catch{failed++;return false}
   }))
   if(token!==version)return
   result.push(...batch.filter((r,i)=>hits[i]))
   el('scan').textContent='جارٍ البحث داخل النصوص · '+ar(start+batch.length)+' من '+ar(pool.length)
   el('count').textContent=ar(result.length)+' مادة مطابقة حتى الآن'
 }
 scanning=false
 el('deep').textContent='بحث في النصوص'
 el('scan').textContent='بحث داخل النصوص عن «'+q+'» · تم فحص '+ar(pool.length-failed)+' مادة'+(failed?' · تعذّر فتح '+ar(failed):'')
 show()
}
el('deep').onclick=()=>filter(!scanning)
el('list').addEventListener('toggle',async event=>{
 const panel=event.target,id=panel.dataset.doc
 if(!id||!panel.open)return
 const p=panel.querySelector('p')
 if(p.textContent)return
 p.textContent='جارٍ فتح النص…'
 try{
  p.textContent=await readBody(id)
 }catch{p.textContent='تعذّر فتح النص، استخدم رابط المصدر.'}
},true)
const form=document.querySelector('form')
form.oninput=()=>filter()
form.onreset=()=>setTimeout(filter,0)
form.onsubmit=e=>{e.preventDefault();filter()}
el('prev').onclick=()=>{page--;show();el('count').scrollIntoView()}
el('next').onclick=()=>{page++;show();el('count').scrollIntoView()}
show()
</script></html>
