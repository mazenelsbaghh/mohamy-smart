<!doctype html>
<html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>دفتر النقض | فهرس الاستشهادات</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f5f0;color:#143733;font:16px/1.75 Tahoma,Arial,sans-serif}
main,header>div{max-width:1130px;margin:auto;padding:22px}header{background:#103d37;color:white;border-bottom:4px solid #be9c5c}h1{font-size:30px;margin:2px 0}
header small{color:#eed6a6}p{margin:.4em 0}nav,.line,form,footer{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
nav button{flex:auto}button,input,select{padding:10px 14px;background:white;color:#134a42;border:1px solid #b8c7bf;font:inherit;border-radius:8px;cursor:pointer}
button:hover{border-color:#154e44}button[aria-pressed=true]{background:#125449;color:white}input{cursor:text;flex:auto;min-width:180px}
form{margin:16px 0}a{color:#006353;text-underline-offset:4px}summary{cursor:pointer;color:#006353}
.line{justify-content:space-between;margin:8px 0}section{display:grid;gap:14px}article{padding:18px 22px;background:white;border:1px solid #dddfd6;border-radius:11px;overflow-wrap:anywhere}
article strong{font-size:19px}small{font-size:14px;color:#546761}blockquote{font:20px/1.9 "Geeza Pro","Times New Roman",serif;border-right:3px solid #c5a56d;margin:12px 0;padding:1px 14px}
details{padding:9px 0 0;margin-top:14px;border-top:1px solid #e6e6dc}mark{background:#f6edcf;color:inherit}
footer{border-top:1px solid #c6cec8;margin:22px 0;padding-top:16px;gap:20px}#more{display:block;margin:20px auto}#more[hidden]{display:none}
#note{color:#6e4f23}#notice{font-size:14px}
@media(max-width:640px){main,header>div{padding:14px}h1{font-size:24px}nav button{flex:1 1 42%;padding:8px 4px;font-size:14px}input{flex-basis:100%}article{padding:14px}blockquote{font-size:18px}select{flex:1}}
</style>
<header><div><small>محامي سمارت　/　مكتبة محكمة النقض المصرية</small><h1>فهرس الاستشهادات</h1>
<p>راجع العبارة في سياقها قبل نقلها. تطابق النص مع المنشور لا يثبت سريانه أو ملاءمته للقضية.</p></div></header>
<main>
<nav aria-label="نوع الدليل"></nav>
<form><input aria-label="البحث" id="q" type="search" placeholder="اكتب عبارة من النص، أو رقم الطعن / السنة، أو تاريخ الجلسة">
<select aria-label="الفرع" id="branch"><option value="">كل الفروع</option></select><button type="reset">مسح البحث</button></form>
<p id="note"></p><div class="line"><strong id="count" aria-live="polite"></strong><small>بحث محلي بالكلمات والبيانات</small></div>
<section></section><button id="more">عرض المزيد</button>
<footer><a href="catalog.csv">الفهرس الكامل</a><a href="excerpts.csv">المقاطع ومراجعها</a><a href="parallel.csv">المقابلة بين المصادر</a><a href="review_queue.csv">قائمة المراجعة</a><a href="audit.csv">سجل الفحص</a><a href="README.md">دليل البحث الدلالي</a></footer>
</main>
<script>
const [entries,excerpts]=__DATA__;
const $=s=>document.querySelector(s),n=k=>Number(k).toLocaleString('ar-EG'),book=new Map(entries.map(r=>[r[0],r]));
function put(p,t,v){const e=document.createElement(t);e.textContent=v;p.append(e);return e}
function ref(p,name,url){if(!url.startsWith('https://'))return;let a=put(p,'a',name);a.href=url;a.rel='noopener noreferrer';a.target='_blank'}
function norm(s){return s.normalize('NFKC').replace(/[٠-٩]/g,x=>x.charCodeAt()-1632).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[ـ\u064b-\u065f\u200b-\u200f\u202a-\u202e]/g,'').replace(/\s*\/\s*/g,'/').trim()}
const groups=[
['أسباب منشورة',excerpts.filter(x=>x[1]==='quote'),'عبارات طابقت نصًا منشورًا في قسم الأسباب. افحص شروط القاعدة وصاحب القول.'],
['في مصدرين',excerpts.filter(x=>x[10].length),'جزء من الاقتباسات السابقة. ظهرت الكلمات نفسها بعد توحيد الكتابة في نشر على نطاق آخر. قد يكون أصل النشر واحدًا.'],
['نشر رسمي',excerpts.filter(x=>x[1]==='summary'),'قواعد وملخصات رسمية معروضة للبحث فقط. لا تُنسب عباراتها حرفيًا إلى أسباب الحكم.'],
['كل القيود',entries.map(r=>[r[0]]),'يشمل الفهرس القيود التي لا تتوفر لها عبارة صالحة للنقل. ابحث هنا بالبيانات والوسوم واسم المصدر.']];
for(const b of [...new Set(entries.map(r=>r[4]||'غير محدد'))].sort())put($('#branch'),'option',b);
let limit=10,mode=0;
function showCard(r){
 const [eid,type,id,text,tags,title,url,page,before,after,parallel]=r;
 const [,a,y,date,branch,kind,total,q,s,topics,filename,link,pg,,status]=book.get(eid);
 const box=put($('section'),'article',''),header=put(box,'div','');header.className='line';
 put(header,'strong','الطعن '+n(a)+' لسنة '+n(y)+' ق');
 put(header,'bdi',date);put(box,'small',[branch||'فرع غير محدد',text?(tags||'دون وسم'):(topics||'دون وسم'),text?'دليل '+n(id):status].join('　·　'));
 if(text){
  put(box,type==='quote'?'blockquote':'p',text);
  ref(box,title+(page?' · ص '+page:''),url);
  const details=put(box,'details','');put(details,'summary','السياق'+(parallel.length?' والمصدر المقارن':''));
  let p=put(details,'p',before);put(p,'mark',text);p.append(document.createTextNode(after));
  for(const other of parallel){ref(details,other.title+(other.page?' · ص '+other.page:''),other.url);put(details,'p',other.body)}
 }else{
  put(box,'p',kind+'　·　'+n(total)+' مادة　·　'+n(q)+' اقتباس　·　'+n(s)+' ملخص');
  ref(box,filename+(pg?' · ص '+pg:''),link);
  if(q||s){let btn=put(box,'button','عرض المقاطع');btn.style.display='block';btn.onclick=()=>{$('#q').value=a+'/'+y+' '+date;select(q?0:2)}}
 }
}
const cache=new Map();
function searchable(r){
 if(!cache.has(r)){const e=book.get(r[0]);cache.set(r,norm([e[1],e[2],e[3],e[4],r[3],r[4]??e[9],r[5]??e[10]].join(' ')))}return cache.get(r)
}
function show(){
 const [,list,note]=groups[mode],branch=$('#branch').value;
 const tokens=norm($('#q').value).split(/\s+/).filter(Boolean);
 const matches=list.filter(r=>{const e=book.get(r[0]);return (!branch||branch===(e[4]||'غير محدد'))&&tokens.every(t=>/^\d+\/\d+$/.test(t)?t===e[1]+'/'+e[2]:searchable(r).includes(t))});
 $('#count').textContent=matches.length?n(matches.length)+' نتيجة':'لا توجد نتيجة في هذا القسم';$('#note').textContent=note;
 $('section').replaceChildren();matches.slice(0,limit).forEach(showCard);$('#more').hidden=limit>=matches.length;
 document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',i===mode))
}
function select(i){mode=i;limit=10;show()}
groups.forEach(([name,rows],i)=>put($('nav'),'button',name+'　'+n(rows.length)).onclick=()=>select(i));
$('form').oninput=()=>select(mode);$('form').onreset=()=>setTimeout(()=>select(mode),0);$('form').onsubmit=e=>e.preventDefault();$('#more').onclick=()=>{limit+=25;show()};show()
</script></html>
