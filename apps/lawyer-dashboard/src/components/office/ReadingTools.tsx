import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import './ReadingTools.css';

const fold = (value: string) => value.toLowerCase().replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي');

function matches(root: Element, term: string) {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = fold(node.textContent || '');
    if (!text.includes(term) || !el || !el.getClientRects().length ||
        el.closest('[hidden], [aria-hidden=true], .sr-only, dialog, select, button:not(.review-row), .reading-tools')) continue;
    for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + term.length)) {
      const range = new Range();
      range.setStart(node, i);
      range.setEnd(node, i + term.length);
      ranges.push(range);
    }
  }
  return ranges;
}

export default function ReadingTools({ description, target, storageKey, cost, label = 'البحث في المرحلة' }: {
  cost?: string; description: string; target: string; storageKey?: string; label?: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const [term, setTerm] = useState('');
  const [result, setResult] = useState('');
  const [sections, setSections] = useState<HTMLElement[]>([]);
  const [rail,setRail] = useState<HTMLElement|null>(null);
  const [current, setCurrent] = useState(0);
  const [resume, setResume] = useState(0);
  const position = useRef(-1);
  const [action, setAction] = useState<HTMLButtonElement | null>(null);
  useEffect(() => {
    const root = bar.current?.parentElement?.querySelector<HTMLElement>(target);
    if (!root) return;
    let frame = 0;
    let saveTimer = 0;
    let last = 0;
    try { if (storageKey) setResume(Number(sessionStorage.getItem(storageKey)) || 0); } catch { /* optional */ }
    const save = () => {
      if (!storageKey) return;
      try { sessionStorage.setItem(storageKey, String(last)); } catch { /* optional */ }
    };
    let headings: HTMLElement[] = [];
    let next: HTMLButtonElement | null = null;
    const track = () => {
      frame = 0;
      const atEnd = window.scrollY > 0 && window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const index = atEnd ? headings.length - 1 : headings.filter(h => h.getBoundingClientRect().top <= 125).length - 1;
      setCurrent(Math.max(0, index));
      const mobile = window.innerWidth <= 700 && window.innerHeight > 490;
      const box = next?.getBoundingClientRect();
      setAction(mobile && next && !next.disabled && box?.height && (box.bottom < 0 || box.top > innerHeight) &&
        root.getBoundingClientRect().top < innerHeight / 2 && root.getBoundingClientRect().bottom > 96 ? next : null);
    };
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(track);
      last = Math.max(0, Math.round(-root.getBoundingClientRect().top));
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(save, 250);
    };
    const scan = () => {
      setRail(root.querySelector<HTMLElement>('.office-memo-actions,.office-draft-actions,.office-analysis-stage-summary'));
      headings = root.clientHeight > 810 && !root.querySelector('.office-defense-reading, .office-clause-body')
        ? Array.from(root.querySelectorAll<HTMLElement>('h2,h3,h4,.paper-title')).filter(h => h.offsetHeight && h.innerText.trim() && !h.closest('.reading-rail,dialog, .office-analysis-stage-summary,.office-memo-actions, .draft-library, .draft-comparison'))
        : [];
      setSections(old => {
        const updated = headings.length >= 2 ? headings : [];
        return old.length === updated.length && old.every((node,i)=>node===updated[i]) ? old : updated;
      });
      next = root.querySelector<HTMLButtonElement>('.office-analysis-stage-summary .office-primary, .office-memo-choice-actions .office-primary, .memo-analysis-actions .office-primary, .office-fact-check .office-primary, .office-before-next .office-stage-action.office-primary, .office-memo-approve .office-primary, .office-memo-stage-footer .office-primary, .office-draft-actions .office-stage-action.office-primary');
      track();
    };
    scan();
    const observer = new ResizeObserver(scan);
    observer.observe(root);
    const changes = new MutationObserver(scan);
    changes.observe(root, {childList:true, subtree:true, attributes:true, attributeFilter:['disabled','hidden']});
    window.addEventListener('scroll', scroll, { passive: true });
    return () => {
      observer.disconnect();
      changes.disconnect();
      if (saveTimer) save();
      clearTimeout(saveTimer);
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', scroll);
      window.CSS?.highlights?.delete('office-match');
    };
  }, [storageKey, target]);

  function find(direction: number) {
    const root = bar.current?.parentElement?.querySelector(target);
    const query = fold(term.trim());
    if (!root || !query) return;
    const ranges = matches(root, query);
    if (!ranges.length) {
      const field = Array.from(root.querySelectorAll('textarea')).find(el => el.offsetHeight && fold(el.value).includes(query));
      if (field) {
        const start = fold(field.value).indexOf(query);
        field.focus();
        field.setSelectionRange(start,start + query.length);
        setResult('داخل النص');
      } else setResult('لا توجد نتائج');
      return;
    }
    const i = (position.current + direction + ranges.length) % ranges.length;
    position.current = i;
    const range = ranges[i];
    if (window.CSS?.highlights && typeof Highlight !== 'undefined') {
      CSS.highlights.set('office-match', new Highlight(range));
    } else {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    window.scrollBy(0, range.getBoundingClientRect().top - window.innerHeight * .45);
    setResult((i + 1).toLocaleString('ar-EG') + ' من ' + ranges.length.toLocaleString('ar-EG'));
  }

  return <div className="reading-tools" ref={bar}>
    <p>{description}{cost && <small className="stage-cost">{cost}</small>}</p>
    {resume > 160 && <button type="button" className="office-link" onClick={() => {
      const root = bar.current?.parentElement?.querySelector(target);
      if (root) window.scrollBy(0, root.getBoundingClientRect().top + resume);
      setResume(0);
    }}>كمّل من آخر موضع قراءة</button>}
    {sections.length > 0 && rail && createPortal(<nav aria-label="عناوين المرحلة" className="reading-rail">
      {sections.map((heading,i)=><button type="button" key={i} aria-current={i===current ? 'location' : undefined}
        onClick={()=>heading.scrollIntoView({block:'center'})}>{heading.innerText}</button>)}
    </nav>,rail)}
    {sections.length > 0 && <select aria-label="فهرس المرحلة" value={current} onChange={e => {
      sections[Number(e.target.value)]?.scrollIntoView({block:'center'});
    }}>{sections.map((h,i) => <option value={i} key={i}>{h.innerText}</option>)}</select>}
    <form role="search" aria-label={label} onSubmit={e => {e.preventDefault(); if (innerWidth <= 700) e.currentTarget.querySelector("input")?.blur(); find(1);}}>
      <input type="search" aria-label={label} placeholder={sections.length ? 'بحث في النص' : label} value={term} onChange={e => {
        setTerm(e.target.value); setResult(''); position.current = -1;
        window.CSS?.highlights?.delete('office-match');
      }}/>
      <span role="status">{result}</span>
      {result && <button type="button" aria-label="النتيجة السابقة" onClick={() => find(-1)}><ChevronUp size={18}/></button>}
      <button type="submit" aria-label={result ? 'النتيجة التالية' : label}>{result ? <ChevronDown size={18}/> : <Search size={17}/>}</button>
    </form>
    {action && <button type="button" className="office-primary reading-next" onClick={() => {
      if (action.isConnected && !action.disabled) action.click();
    }}>{action.innerText}</button>}
  </div>;
}
