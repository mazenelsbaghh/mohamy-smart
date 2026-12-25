<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>دفتر أحكام النقض المصرية</title>
<style>
*{box-sizing:border-box}body{font:16px/1.7 Tahoma,Arial,sans-serif;background:#f6f5f0;color:#19332f;margin:0}
main,header>div{width:min(98%,1070px);margin:auto;padding:22px}header{background:#123c35;color:white;border-bottom:4px solid #bea36b}header small{color:#e7d8ae}h1{font:700 clamp(25px,4vw,38px)/1.5 Georgia,serif;margin:5px 0}
p{margin:6px 0}nav,form,.links,footer,.bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center}nav button{flex:auto;padding:11px}button,input,select,.file{font:inherit;border:1px solid #becac3;background:white;color:#17483f;border-radius:7px;padding:8px 14px;cursor:pointer}
button[aria-pressed=true],.file{color:white;background:#155447;border-color:#155447;text-decoration:none}
button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #b38127;outline-offset:2px}
input{flex:1;min-width:170px;cursor:text}form{margin:20px 0 12px}a{color:#156658;text-underline-offset:4px}
.bar{justify-content:space-between;margin:16px 0}section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}article{padding:18px;background:white;border:1px solid #dfdfd4;border-radius:10px;overflow-wrap:anywhere;display:flex;flex-direction:column}article p,small{color:#4b6058}article div:first-child{display:flex;justify-content:space-between;gap:8px}h2{font-size:20px;margin:8px 0 0}article .links{margin-top:auto;padding-top:14px;font-size:15px;gap:16px}summary{cursor:pointer}details{border-top:1px solid #e9e9e2;margin-top:13px;padding-top:8px;font-size:14px}
footer{margin-top:25px;border-top:1px solid #ccc;padding-top:18px}#more{margin:18px auto;display:block}#more[hidden]{display:none}#note{padding:8px 0;color:#664b21}bdi{white-space:nowrap}
@media(max-width:730px){main,header>div{padding:14px}section{grid-template-columns:1fr}nav button{flex:1 1 43%;padding:7px 3px}form input{flex-basis:100%}select{flex:1}article{padding:14px}}
</style>
<header><div><small>مكتبة محامي سمارت　 /　 نسخة محلية للمراجعة</small><h1>دفتر أحكام النقض المصرية</h1>
<p>افتح صفحات الطعن أو راجعها في موضعها بالكتاب. النسخ المنشورة قد تخفي أسماء أو بيانات، ولا تُعد صورًا رسمية مصدّقة.</p></div></header>
<main><nav aria-label="فئات النشر"></nav><p id="note"></p>
<form><input id="q" type="search" placeholder="رقم الطعن / السنة أو تاريخ الجلسة أو عنوان النشر" aria-label="بحث">
<select id="branch" aria-label="الفرع"><option value="">كل الفروع</option><option>جنائي</option><option>مدني</option><option>إيجارات</option></select><button type="reset">مسح البحث</button></form>
<div class="bar"><strong id="total" aria-live="polite"></strong><a id="csv">فتح الجدول</a></div>
<section></section><button id="more">عرض المزيد</button>
<footer><a href="unresolved.csv">أسباب تعذّر الاستكمال لكل قيد (__LEFT__)</a><a href="sources.csv">كل مواضع النشر</a><a href="README.md">منهج الفحص</a></footer></main>
<script>
const rows=__ROWS__, $=s=>document.querySelector(s),n=v=>v.toLocaleString('ar-EG');
const tabs=[
 ['مطابق للفهرس',['ملف منفرد','كتاب مطابق'],'اجتازت هذه القيود فحص الهوية ووجود الوقائع والأسباب والمنطوق. راجع صورة النص قبل النقل.','matched'],
 ['إضافي',['خارج الفهرس'],'جلسات من الكتابين المصوّرين لم تطابق الفهرس الأصلي. لم تُدمج فيه. قد يشترك طعنان في ملف واحد.','additional'],
 ['للمراجعة',['مراجعة'],'هذه النتائج خارج عدّ النسخ المطابقة. افتح تفاصيل الفحص لمعرفة السبب.','review'],
 ['نشر النقابة',['نشر إلكتروني'],'روابط مرشحة بتاريخ جلسة ظاهر. لم تُعتمد كنسخ كاملة. يضم الجدول سجل البحث بما فيه المستبعد.','articles']
];
let view=0,limit=12;
const el=(tag,txt,parent)=>{let a=document.createElement(tag);a.textContent=txt;parent.append(a);return a}
function link(to,title,parent){if(!to||!(/^(https?:\/\/|books\/|pdf\/|pages\/)/.test(to)))return;const a=el('a',title,parent);a.href=to;a.target='_blank';a.rel='noopener noreferrer';return a}
const norm=s=>s.toLowerCase().replace(/[٠-٩]/g,x=>x.charCodeAt(0)-1632).replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/[\u064b-\u065fـ]/g,'').replace(/\s*\/\s*/g,'/').trim();
function card(r){
 const [id,a,y,d,b,t,why,file,title,url,start,end,volume,method,pair,alt,topic]=r;
 const box=el('article','',$('section')),head=el('div','',box);
 el('small',[b,t].filter(Boolean).join(' · '),head);el('bdi',d,head);
 el('h2','الطعن '+n(a)+' لسنة '+n(y)+' ق',box);
 if(topic)el('strong',topic,box);
 el('p',title,box);if(volume)el('small','صفحات الملف الأصلي من '+n(start)+' إلى '+n(end),box);
 if(t==='مراجعة')el('p',why,box);
 if(pair)el('p','طعن مضموم　'+pair,box);
 const links=el('div','',box);links.className='links';
 if(file)link(file,'فتح الصفحات',links).className='file';
 if(volume)link(volume,'الكتاب',links);
 link(url,'المصدر',links);
 const details=el('details','',box);el('summary','تفاصيل الفحص',details);
 el('p',(id?'القيد '+n(id):'بلا تطابق في الفهرس')+' · '+method,details);
 if(t!=='مراجعة')el('p',why,details);
 if(alt)link(alt,volume?'موضع آخر في الكتاب':'رابط الناشر المباشر',details)
}
function show(){
 const [name,types,note,csv]=tabs[view],q=norm($('#q').value).split(/\s+/);
 const results=rows.filter(r=>types.includes(r[5])&&r[4].includes($('#branch').value)&&q.every(x=>{
 if(/^\d+\/\d+$/.test(x))return x===r[1]+'/'+r[2];
 return norm([r[0],r[1],r[2],r[3],r[4],r[5],r[8],r[16]].join(' ')).includes(x)
 }));
 $('#note').textContent=note;$('#csv').href=csv+'.csv';$('#total').textContent=results.length?'عدد القيود　'+n(results.length):'لا توجد نتائج في هذا القسم';
 $('section').replaceChildren();results.slice(0,limit).forEach(card);
 $('#more').hidden=results.length<=limit;
 document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',i===view))
}
tabs.forEach(([name,types],i)=>{el('button',name+' · '+n(rows.filter(r=>types.includes(r[5])).length),$('nav')).onclick=()=>{view=i;limit=12;$('#branch').value='';$('#branch').hidden=i===3;show()}});
$('form').oninput=()=>{limit=12;show()};$('form').onsubmit=e=>e.preventDefault();$('form').onreset=()=>{limit=12;setTimeout(show,0)};$('#more').onclick=()=>{limit+=24;show()};show()
</script></html>
