import { useEffect, useRef, useState, type RefObject } from 'react';
import { Minus, Plus, Printer, Undo2, Redo2, ListOrdered, BookMarked } from 'lucide-react';
import { sanitizeHtml } from '@mohamy/shared-utils';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetProfile from '../../redux/settings/thunk/thunkGetProfile';
import { readDraft, storeDraft, textLines } from './draftMemory';
import DraftComparison from './DraftComparison';
import './DraftTools.css';

type Template = { name: string; text: string };
type Library = { signature: string; items: Template[] };

function loadLibrary(key: string): Library {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}');
    if (typeof data.signature === 'string' && Array.isArray(data.items) &&
      data.items.every((item:Template) => typeof item?.name === 'string' && typeof item.text === 'string')) return data;
  } catch { /* storage unavailable */ }
  return {signature:'', items:[]};
}

function printDraft(editor: HTMLElement, html?:string, text?:string) {
  const frame = document.createElement('iframe');
  frame.title = 'معاينة الطباعة';
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.append(frame);
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (!doc || !view) { frame.remove(); return; }
  doc.documentElement.dir = 'rtl';
  doc.documentElement.lang = 'ar';
  const style = doc.createElement('style');
  style.textContent = '@page{size:A4;margin:22mm 20mm}body{font:14pt/1.9 serif;white-space:pre-wrap;overflow-wrap:anywhere}h1,h2,h3,h4,.paper-title{break-after:avoid;font-weight:bold}p{orphans:3;widows:3}table{width:100%;table-layout:fixed}';
  doc.head.append(style);
  if (text != null) doc.body.textContent = text;
  else doc.body.innerHTML = sanitizeHtml(html ?? editor.innerHTML);
  doc.body.querySelectorAll('[style]').forEach(el => el.removeAttribute('style'));
  view.addEventListener('afterprint', () => frame.remove(), {once:true});
  view.focus();
  view.print();
  window.setTimeout(() => frame.remove(), 120000);
}

export default function DraftTools({editor,memory,editable,rich = false,printLocked,printHtml,printText}: {
  editor:RefObject<HTMLDivElement|null>; memory:string; editable:boolean; rich?:boolean; printLocked?:boolean; printHtml?:string; printText?:string;
}) {
  const dispatch = useAppDispatch();
  const owner = useAppSelector(s => s.auth?.user);
  const profile = useAppSelector(s => s.settings?.profile);
  const libraryKey = 'office-library:' + owner?.userId;
  const [library,setLibrary] = useState(() => loadLibrary(libraryKey));
  const [signature,setSignature] = useState(library.signature);
  const [size,setSize] = useState(19);
  const [template,setTemplate] = useState<Template>({name:'',text:''});
  const [recovery,setRecovery] = useState<string|null>(null);
  const [previous,setPrevious] = useState<string|null>(null);
  const [compare,setCompare] = useState(false);
  const [message,setMessage] = useState('');
  const [online,setOnline] = useState(navigator.onLine);
  const dialog = useRef<HTMLDialogElement>(null);
  const cursor = useRef<Range | null>(null);
  const previousKey = memory && memory + ':previous';

  useEffect(() => {
    const el = editor.current;
    if (!el) return;
    el.style.fontSize = size + 'px';
  }, [editor,size]);

  useEffect(() => {
    const el = editor.current;
    if (!el || !editable || !memory) return;
    const original = el.innerHTML;
    const unsaved = readDraft(memory);
    const same = (value:string) => textLines(value).join('\n') === textLines(original).join('\n');
    if (unsaved !== null && !same(unsaved)) setRecovery(unsaved);
    setPrevious(readDraft(previousKey));
    let first = true;
    function backup() {
      if (!el) return;
      if (first && original) {
        storeDraft(previousKey, original);
        setPrevious(original);
        first = false;
      }
      if (!storeDraft(memory,el.innerHTML)) setMessage('التخزين المؤقت غير متاح. انسخ النص قبل الخروج.');
    }
    function connection() { setOnline(navigator.onLine); }
    el.addEventListener('input',backup);
    window.addEventListener('online',connection);
    window.addEventListener('offline',connection);
    return () => {
      el.removeEventListener('input',backup);
      window.removeEventListener('online',connection);
      window.removeEventListener('offline',connection);
    };
  },[editor, memory, previousKey, editable]);

  function apply(html:string) {
    const el = editor.current;
    if (!el || !editable) return;
    el.innerHTML = sanitizeHtml(html);
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.focus();
    setRecovery(null);
    setCompare(false);
  }

  function command(cmd:string,value?:string) {
    const el = editor.current;
    if (!el || !editable) return;
    el.focus();
    const selection = window.getSelection();
    if (cursor.current && selection && el.contains(cursor.current.commonAncestorContainer)) {
      selection.removeAllRanges();
      selection.addRange(cursor.current);
    }
    cursor.current = null;
    if (!document.execCommand(cmd,false,value)) setMessage('تعذّر تنفيذ الأمر في الموضع الحالي.');
    else setMessage('');
  }

  function saveLibrary(updated:Library) {
    if (!owner?.userId) return;
    try {
      localStorage.setItem(libraryKey, JSON.stringify(updated));
      setLibrary(updated);
      setMessage('تم حفظ التغييرات على هذا المتصفح.');
    } catch { setMessage('تعذّر الحفظ على هذا المتصفح.'); }
  }

  function openLibrary() {
    const selection = window.getSelection();
    if (selection?.rangeCount && editor.current?.contains(selection.anchorNode)) {
      cursor.current = selection.getRangeAt(0).cloneRange();
      if (selection.toString().trim()) setTemplate({name:'', text:selection.toString()});
    }
    setMessage('');
    dialog.current?.showModal();
    if (!profile || !signature) {
      const fill = (data:typeof profile) => setSignature(current => current ||
        [data?.officeName, data?.fullName || owner?.fullName, data?.address, data?.phoneNumber || owner?.phone].filter(Boolean).join('\n'));
      if (profile) fill(profile);
      else void dispatch(thunkGetProfile()).unwrap().then(fill).catch(() => fill(null));
    }
  }

  function insert(text:string) {
    dialog.current?.close();
    const filled = text.replaceAll('{{التوقيع}}',()=>signature || '{{التوقيع}}')
      .replaceAll('{{اسم المحامي}}',()=>profile?.fullName || owner?.fullName || '{{اسم المحامي}}')
      .replaceAll('{{اسم المكتب}}',()=>profile?.officeName || '{{اسم المكتب}}')
      .replaceAll('{{عنوان المكتب}}',()=>profile?.address || '{{عنوان المكتب}}');
    command('insertText',filled);
    if (/{{[^{}]+}}/.test(filled)) setMessage('فيه بيانات ناقصة بين الأقواس. كمّلها قبل اعتماد النص.');
  }

  return <>
    <div className="draft-tools" role="group" aria-label="أدوات تحرير المستند">
      {editable && <>
        <button type="button" onMouseDown={e => e.preventDefault()} title="تراجع" aria-label="تراجع" onClick={() => command('undo')}><Undo2 size={18}/></button>
        <button type="button" onMouseDown={e => e.preventDefault()} title="إعادة التعديل" aria-label="إعادة التعديل" onClick={() => command('redo')}><Redo2 size={18}/></button>
        {rich && <button type="button" title="ترقيم الفقرات" aria-label="ترقيم الفقرات" onMouseDown={e => e.preventDefault()} onClick={() => command('insertOrderedList')}><ListOrdered size={18}/></button>}
        <button type="button" onMouseDown={e => e.preventDefault()} onClick={openLibrary}><BookMarked size={17}/>قوالبي وتوقيعي</button>
      </>}
      <div className="draft-zoom">
      <button type="button" aria-label="تصغير خط المستند" disabled={size <= 15} onClick={() => setSize(size-2)}><Minus size={16}/></button>
      <span>{size.toLocaleString('ar-EG')}</span>
      <button type="button" aria-label="تكبير خط المستند" disabled={size >= 31} onClick={() => setSize(size+2)}><Plus size={16}/></button>
      </div>
      <button type="button" disabled={printLocked} onClick={() => editor.current && printDraft(editor.current,printHtml,printText)}><Printer size={17}/>معاينة الطباعة</button>
      {editable && previous && <button type="button" onClick={() => setCompare(!compare)}>{compare ? 'العودة للتحرير' : 'مقارنة بآخر نسخة'}</button>}
    </div>
    {editable && !online && <p role="status">الاتصال مقطوع. احتفظ بالتبويب مفتوحًا لحين تأكيد الحفظ.</p>}
    {message && !dialog.current?.open && <p role="status">{message}</p>}
    {editable && (recovery || (compare && previous)) && <div className="draft-recovery">
      <strong>{recovery ? 'فيه تعديلات في التبويب ده مختلفة عن النص المحفوظ.' : 'نسخة قبل التعديل'}</strong>
      <DraftComparison before={recovery || previous || ''} after={editor.current?.innerHTML ?? ''}/>
      <button type="button" className="office-link" onClick={() => apply(recovery || previous || '')}>استرجاع كمسودة</button>
      {recovery && <button type="button" className="office-link" onClick={() => {setRecovery(null);storeDraft(memory,editor.current?.innerHTML ?? '');}}>الاحتفاظ بالنص الحالي</button>}
    </div>}
    <dialog className="draft-library" dir="rtl" ref={dialog} aria-label="قوالبي وتوقيعي">
      <header><h2>قوالبي وتوقيعي</h2><button type="button" className="office-link" onClick={() => dialog.current?.close()}>إغلاق</button></header>
      <p>القوالب المحفوظة متاحة لحسابك على المتصفح ده. احذف بيانات الموكلين من أي صيغة هتستخدمها تاني.</p>
      <label>بيانات المكتب والتوقيع<textarea rows={4} value={signature} onChange={e => setSignature(e.target.value)}/></label>
      <div>
        <button type="button" className="office-secondary" onClick={() => saveLibrary({...library,signature})}>حفظ التوقيع</button>
        <button type="button" disabled={!signature.trim()} className="office-primary" onClick={() => insert(signature)}>إدراج التوقيع</button>
      </div>
      <h3>الصيغ المفضلة</h3>
      {library.items.map(item => <div key={item.name}>
        <button type="button" className="office-link" onClick={() => insert(item.text)}>إدراج {item.name}</button>
        <button type="button" className="office-link" onClick={() => setTemplate(item)}>تعديل</button>
        <button type="button" className="office-link" onClick={() => {setTemplate(item); saveLibrary({...library,items:library.items.filter(i=>i.name!==item.name)});}}>إزالة</button>
      </div>)}
      <label>اسم الصيغة<input value={template.name} maxLength={70} onChange={e => setTemplate({...template,name:e.target.value})}/></label>
      <p>للتعبئة التلقائية عند الإدراج، ضيف الحقول المطلوبة للصيغة.</p>
      <div>{['التوقيع','اسم المحامي','اسم المكتب','عنوان المكتب'].map(field=><button className="office-link" type="button" key={field}
        onClick={()=>setTemplate({...template,text:template.text+'{{'+field+'}}'})}>+ {field}</button>)}</div>
      <label>نص الصيغة<textarea rows={4} value={template.text} onChange={e => setTemplate({...template,text:e.target.value})}/></label>
      <button type="button" className="office-secondary" disabled={!template.name.trim() || !template.text.trim()} onClick={() => {
        const name = template.name.trim();
        saveLibrary({...library, items:[{name,text:template.text}, ...library.items.filter(i=>i.name!==name)]});
      }}>{library.items.some(item=>item.name===template.name.trim()) ? 'تحديث الصيغة' : 'حفظ صيغة جديدة'}</button>
      <p role="status">{message}</p>
    </dialog>
  </>;
}
