<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>مراجعة مقاطع أحكام النقض</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5ef;color:#153338;font:16px/1.85 Tahoma,Arial,sans-serif}
header{background:#10393d;color:white}header>div,main{width:min(1040px,92%);margin:auto;padding:24px 0}
header small{color:#ebcf98}h1,h2,h3,p{margin:0 0 8px}h1{font-size:clamp(23px,4vw,33px)}h2{font-size:20px}
nav,form,footer,.bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center}nav{gap:16px}header a{color:#fff}
a,summary{color:#006359;text-underline-offset:4px}summary,button,select{cursor:pointer}
small{font-size:14px;color:#476369}button,input,select{font:inherit;padding:7px 13px;border:1px solid #9ab2b0;border-radius:8px;background:white;color:#143e3f;min-width:0;max-width:100%}
input{flex:2 1 300px}select{flex:1 1 210px}button{background:#145955;color:white}button:disabled{opacity:.5}
article,main>details{background:white;border:1px solid #dce5de;border-radius:13px;margin:14px 0;padding:17px 21px;overflow-wrap:anywhere}
.bar{justify-content:space-between}b{font-size:14px;color:#0f5548;background:#dcf3eb;border-radius:5px;padding:2px 9px}
aside{margin:12px 0;background:#fff4db;padding:8px 14px;color:#734b15}article p{white-space:pre-line}article details{border-top:1px solid #e0eae7;margin-top:14px;padding-top:10px}
mark{background:#fff0ab}blockquote{margin:10px 0;border-inline-start:3px solid #90b6a5;padding-inline-start:10px}footer{justify-content:center}
</style>
<header><div><small>محامي سمارت &nbsp; / &nbsp; مكتبة النقض &nbsp; / &nbsp; مراجعة المقاطع</small>
<h1>المقاطع الأقرب لصياغة مبدأ</h1>
<p>اقرأ المقطع وافتح موضع المقارنة. الفرز لغوي، وتحتاج نسبة المبدأ للمحكمة وتحديد نطاقه إلى مراجعة قانونية.</p>
<nav><a href="priority.csv">قائمة الأولوية</a><a href="all.csv">كل المقاطع وقراراتها</a><a href="duplicates.csv">التكرار</a><a href="examples.csv">عينة القراءة الفردية</a></nav></div></header>
<main><form><input type="search" placeholder="رقم الطعن والسنة مثل ٨٦٧ / ٥٢ أو عبارة" aria-label="بحث في القائمة" id="term">
<select id="group" aria-label="عرض الفئة"></select><button type="reset">مسح البحث</button></form>
<details><summary>كيف اتفرزت المقاطع؟</summary><p id="explain"></p><div id="summary"></div>
<p>تطابق الأسباب يعني وجود نفس الصياغة بعد عنوان المحكمة في النص المنشور، مع توحيد الكتابة والمسافات. قد يكون التكرار داخل المنشور نفسه. في فئة الملخصات تمت المقارنة بالمادة الرسمية المحفوظة. تكرار نفس الصياغة في طعنين مختلفين يظل ظاهرًا.</p></details>
<div id="count" aria-live="polite"></div><section id="list"></section>
<footer><button id="prev">السابق</button><span id="number"></span><button id="next">التالي</button></footer></main>
<script>
const [stats,short,rows]=___REVIEW___
const el=id=>document.getElementById(id),ar=x=>x.toLocaleString('ar-EG'),esc=t=>String(t??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const norm=s=>s.normalize('NFKC').replace(/[٠-٩]/g,x=>'٠١٢٣٤٥٦٧٨٩'.indexOf(x)).replace(/[۰-۹]/g,x=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(x)).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[ـ\u064b-\u065f\u200b-\u200f\u202a-\u202e]/g,'').replace(/\s+/g,' ').trim()
const link=(url,title,pg)=>/^https:\/\//.test(url)?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+esc(title)+(pg?' · ص '+esc(pg):'')+' ↗</a>':''
for(const [key,label] of Object.entries({all:'قائمة الأولوية كلها',other:'تطابق مع منشور آخر',same:'تطابق في نفس المنشور',official:'في ملخص رسمي',sample:'عينة القراءة الفردية'}))el('group').add(new Option(label,key))
el('explain').textContent='راجعنا آليًا '+ar(stats.total)+' مقطعًا. تشمل قائمة الأولوية '+ar(stats.priority)+' مقطعًا في '+ar(stats.sessionsPriority)+' قيدًا. اختر «عينة القراءة الفردية» للاطلاع على حالات من خارج القائمة أيضًا.'
el('summary').innerHTML=Object.entries(stats.categories).map(([k,n])=>'<div class="bar"><span>'+esc(k)+'</span><bdi>'+ar(n)+'</bdi></div>').join('')
function card(r){
 const [id,a,y,date,branch,category,why,quote,title,pg,url,trust,kind,proof,leader,copies,total,match,name,otherPg,otherUrl,exact,before,after]=r
 return '<article><div class="bar"><b>'+esc(category)+'</b><small>المقطع '+ar(id)+' · '+esc(branch)+'</small></div>'+
 '<h2>الطعن '+ar(a)+' لسنة '+ar(y)+' ق · <bdi>'+esc(date)+'</bdi></h2>'+
 (r[31]?'<aside>'+esc(r[31])+'</aside>':'')+'<p>'+esc(quote)+'</p>'+
 '<small>'+esc(kind)+' · '+esc(trust)+'</small><br>'+link(url,title,pg)+
 (match?'<details><summary>موضع المقارنة في الأسباب · '+esc(match)+'</summary><blockquote>'+esc(before)+'<mark>'+esc(exact)+'</mark>'+esc(after)+'</blockquote>'+link(otherUrl,name,otherPg)+'</details>':'')+
 '<details><summary>سبب الفرز ومراجع القيد</summary><p>'+esc(why)+'</p>'+link(proof,'مرجع تأييد بيانات الطعن')+
 '<p>مرات ظهور الصياغة داخل الجلسة '+ar(copies)+' · في كل الجلسات '+ar(total)+' · المقطع الممثل '+ar(leader)+'</p></details></article>'
}
const terms=rows.map(r=>norm([r[7],r[8],r[4],r[3]].join(' ')))
let found=[],page=0
function show(){
 el('count').textContent=ar(found.length)+' مقطعًا · '+ar(new Set(found.map(r=>r.slice(1,4).join('/'))).size)+' قيدًا'
 el('list').innerHTML=found.slice(page*10,page*10+10).map(card).join('')||'<p>لا توجد نتائج في الفئة المحددة.</p>'
 el('number').textContent=found.length?ar(page+1)+' / '+ar(Math.ceil(found.length/10)):''
 el('prev').disabled=page===0
 el('next').disabled=(page+1)*10>=found.length
}
function filter(){
 const q=norm(el('term').value),key=el('group').value
 const num=q.match(/^(?:الطعن\s*(?:رقم\s*)?)?(\d+)(?:\s*(?:لسنة|\/)\s*(\d+)\s*ق?)?$/)
 found=rows.filter((r,i)=>({all:short.includes(r[5]),other:r[17]==='منشور آخر',same:r[17]==='نفس المنشور',official:r[5]===short[1],sample:!!r[31]})[key]&&(num?r[1]===+num[1]&&(!num[2]||r[2]===+num[2]):terms[i].includes(q)))
 page=0
 show()
}
const form=document.querySelector('form')
form.oninput=filter
form.onreset=()=>setTimeout(filter,0)
form.onsubmit=e=>{e.preventDefault();filter()}
el('prev').onclick=()=>{page--;show();el('count').scrollIntoView()}
el('next').onclick=()=>{page++;show();el('count').scrollIntoView()}
filter()
</script></html>
