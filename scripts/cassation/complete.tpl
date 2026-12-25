<!doctype html>
<html dir="rtl" lang="ar">
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>نسخ أحكام النقض المصرية | مراجعة الاكتمال</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f7f6f1;color:#16332f;font:16px/1.75 Tahoma,Arial,sans-serif}main,header>div{max-width:1090px;margin:auto;padding:24px}header{background:#103934;color:#fff;border-bottom:4px solid #bba371}header>div{padding-block:34px}p,h1,h2{margin:0}h1{font-size:clamp(24px,4vw,36px)}header p{max-width:800px;color:#e8f0eb}a{color:#086051;text-underline-offset:.25em;overflow-wrap:anywhere}a:hover{color:#8d4209}b,small{display:block}small{color:#566760;font-size:14px}nav,.row,form,footer{display:flex;gap:12px;flex-wrap:wrap;align-items:center}nav{margin-block:14px 24px;gap:12px 22px}form{border-bottom:1px solid #d2d8cf;padding-bottom:20px;align-items:end}label{display:grid;gap:4px;max-width:100%;font-size:14px}label:first-child{flex:1 1 290px}select,input,button,.file{font:inherit;font-size:16px;padding:9px 13px;min-width:0;border-radius:7px;border:1px solid #c2cfc7;background:white;color:inherit;min-height:46px;max-width:100%}button,.file{cursor:pointer;font-weight:bold}button:disabled{opacity:.45;cursor:default}.file{display:inline-flex;align-items:center;background:#11594a;color:white;text-decoration:none;border:none}.file:hover{background:#123f35;color:white}article{background:white;border:1px solid #e1e5de;padding:21px;border-radius:12px;margin-bottom:12px;overflow-wrap:anywhere}h2{font-size:19px}article p{margin-block:6px 12px}article .row{justify-content:space-between}aside{padding:16px 0;color:#455952}footer{justify-content:center;padding:18px 0}details{margin-top:9px}summary{cursor:pointer}strong{color:#f2d597}a:focus-visible,input:focus-visible,button:focus-visible,select:focus-visible{outline:3px solid #bf792f;outline-offset:3px}@media(max-width:600px){main,header>div{padding:15px}article{padding:15px}form label{width:100%}button[type=reset]{width:100%}}
</style>
<header><div><h1>نسخ أحكام النقض المصرية</h1>
<p><strong>@pdfEntries@ قيدًا</strong> اجتاز فحص بنية الحكم في @uniquePDFs@ ملفًا. شمل الفحص بيانات الطعن والجلسة والوقائع والأسباب والمنطوق. راجع النسخة المنشورة قبل الاستشهاد بها.</p></div></header>
<main>
<details><summary>حدود الفحص ومصادر النسخ</summary><p>شملت المراجعة البصرية كل صفحات @visual@ من القيود. في باقي القيود روجعت بيانات الطعن والمنطوق بصريًا وفُحص المحتوى آليًا. قد يخطئ الفحص أو تسقط صفحة من النسخة المنشورة. وجود رقم الطعن وتاريخ الجلسة في مرجع آخر لا يثبت التطابق الحرفي. هذه نسخ منشورة للاطلاع، ولم نصدر اعتمادًا قانونيًا لها.</p></details>
<nav><a href="complete.csv">قائمة النسخ</a><a href="unresolved.csv">كشف النواقص (@excluded@)</a><a href="published.csv">نصوص للمقابلة (@otherPublished@)</a><a href="external.csv">سجل الروابط</a><a href="README.md">طريقة الحساب</a></nav>
<form id="filters">
<label>بحث بالرقم والسنة أو بعنوان النشر<input type="search" id="term" placeholder="مثلاً ٤٣٩٤ / ٨٧" autocomplete="off"></label>
<label>فرع الفهرس<select id="branch"><option value="">كل الفروع</option></select></label>
<label>طريقة الفحص<select id="method"><option value="">كل الطرق</option></select></label>
<button type="reset">مسح البحث</button>
</form>
<aside aria-live="polite" id="info"></aside>
<section id="list"></section>
<footer><button id="prev">السابق</button><span id="page"></span><button id="next">التالي</button></footer>
<script>
const rows=@rows@;
const el=id=>document.getElementById(id)
const ar=n=>n.toLocaleString("ar-EG")
const norm=x=>String(x).replace(/[٠-٩]/g,c=>c.charCodeAt(0)-1632).replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/[ً-ْـ]/g,"").toLowerCase().trim()
const limit=15
let offset=0
for(const [id,k] of [['branch',4],['method',8]]){
 for(const value of new Set(rows.map(x=>x[k]||'غير مبيّن'))){el(id).add(new Option(value,value))}
}
function add(p,tag,text,style=''){const x=document.createElement(tag);x.textContent=text;x.className=style;p.append(x);return x}
function link(p,url,text,style){const x=add(p,'a',text,style);x.href=url;x.target='_blank';x.rel='noopener noreferrer'}
function render(){
 const q=norm(el('term').value),branch=el('branch').value,method=el('method').value
 const docket=q.match(/^(?:الطعن\s*)?(\d+)\s*(?:\/|لسنة)\s*(\d+)\s*ق?$/)
 const data=rows.filter(r=>(!branch||(r[4]||'غير مبيّن')===branch)&&(!method||method===r[8])&&(docket?+docket[1]===r[1]&&+docket[2]===r[2]:/^\d+$/.test(q)?r[1]===+q:norm([r[3],r[9],r[10],r[14]].join(' ')).includes(q)))
 const list=el('list');list.replaceChildren()
 el('info').textContent=data.length?'نتائج البحث  '+ar(data.length)+' من '+ar(rows.length):'لا توجد نتيجة مطابقة ضمن النسخ المعروضة. راجع كشف النواقص.'
 for(const r of data.slice(offset,offset+limit)){
   const item=add(list,'article',''),top=add(item,'div','','row')
   add(top,'h2','الطعن '+r[1]+' لسنة '+r[2]+' ق')
   add(top,'small',(r[4]||'الفرع غير مبيّن')+' · جلسة '+r[3].split('-').reverse().join('/'))
   add(item,'p',r[10])
   if(r[18])add(item,'p',r[18])
   const actions=add(item,'div','','row')
   link(actions,r[6]+(r[0]===34508?'#page=5':''),'فتح النسخة المحلية · '+ar(r[7])+' ص','file')
   link(actions,r[11],r[9])
   add(actions,'small',r[8])
   const proof=add(item,'details','')
   add(proof,'summary','مرجع المطابقة')
   link(proof,r[15],r[14]+(r[16]?' · ص '+r[16]:''))
   add(proof,'small','رقم القيد '+r[0]+' · '+r[5])
 }
 el('next').disabled=offset+limit>=data.length;el('prev').disabled=offset===0
 el('page').textContent=data.length?ar(1+offset/limit)+' / '+ar(Math.ceil(data.length/limit)):''
}
const reset=()=>{offset=0;render()}
el('filters').oninput=reset;el('filters').onreset=()=>setTimeout(reset,0);el('filters').onsubmit=e=>e.preventDefault()
for(const [id,step] of [['next',1],['prev',-1]])el(id).onclick=()=>{offset+=step*limit;render();el('info').scrollIntoView()}
reset()
</script></main></html>
