import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { OfficeButton, OfficeHeader, OfficeLibraryTrail, OfficeSearch } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import usePageTitle from '../../hooks/usePageTitle';
import { lawPath, markedParts } from './lawLibrary';
import './LawReader.css';
import './LibraryIndex.css';

const ROWS = 30;
const cassation = 'محكمة النقض';
const courts = [[cassation, 'النقض'], ['المحكمة الدستورية العليا', 'الدستورية العليا'], ['المحكمة الإدارية العليا', 'الإدارية العليا']];
const kinds = [['', 'الكل'], ['قانون', 'قوانين'], ['قرار', 'قرارات'], ['لائحة', 'لوائح']];
const branches = [['', 'كل الدوائر'], ['مدني', 'مدني'], ['جنائي', 'جنائي']];
const years = Array.from({ length: new Date().getFullYear() - 1927 }, (_, index) => String(new Date().getFullYear() - index));
const count = (value: number) => value.toLocaleString('ar-EG');

type Row = { id: string; title: string; kind?: string; size?: number; text?: string; marks?: string[]; basis?: string | null };
type Index = { total: number; start: number; groups: Record<string, number>; items: Row[] };

function Choices({ label, options, value, counts, onChange }: {
  label: string; options: string[][]; value: string; counts?: Record<string, number>; onChange: (value: string) => void;
}) {
  return <div className="index-choices" role="group" aria-label={label}>
    {options.map(([id, name]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
      {name}{counts && id && ' '}{counts && id && <span>{count(counts[id] ?? 0)}</span>}
    </button>)}
  </div>;
}

function SearchForm({ initial, label, onSearch }: { initial: string; label: string; onSearch: (value: string) => void }) {
  const [text, setText] = useState(initial);
  return <form role="search" className="index-search" onSubmit={event => { event.preventDefault(); onSearch(text.trim().slice(0, 120)); }}>
    <OfficeSearch label={label} value={text} onChange={value => { setText(value); if (!value && initial) onSearch(''); }} />
    <OfficeButton type="submit" secondary>بحث</OfficeButton>
  </form>;
}

/** Every law in force, or every ruling, page by page. The address keeps the search, so going back returns to the same place. */
export default function LibraryIndex({ rulings = false }: { rulings?: boolean }) {
  const title = rulings ? 'كل الأحكام' : 'كل القوانين';
  usePageTitle(title);
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const heading = useRef<HTMLDivElement>(null);
  const read = (name: string) => params.get(name) ?? '';
  const q = read('q');
  const start = Math.max(0, Number(read('start')) || 0);
  const court = read('court') || cassation;
  const query = new URLSearchParams({ start: String(start) });
  const filters = rulings ? { q, court, branch: court === cassation ? read('branch') : '', year: read('year') } : { q, kind: read('kind') };
  for (const [name, value] of Object.entries(filters)) if (value) query.set(name, value);
  const result = useOfficeData<Index>(`library/${rulings ? 'rulings' : 'laws'}?${query}`, revision);
  const index = result?.data;
  const turned = params.has('start');
  useEffect(() => { if (turned && index) heading.current?.scrollIntoView({ block: 'start' }); }, [turned, index]);

  const change = (values: Record<string, string>) => setParams(previous => {
    const next = new URLSearchParams(previous);
    next.delete('start');
    for (const [name, value] of Object.entries(values)) if (value) next.set(name, value); else next.delete(name);
    return next;
  });
  const turn = (to: number) => setParams(previous => { const next = new URLSearchParams(previous); next.set('start', String(Math.max(0, to))); return next; });

  return <section className="law-reader library-index office-reference-frame">
    <OfficeLibraryTrail />
    <OfficeHeader title={title} />
    <nav className="index-switch" aria-label="أقسام المكتبة">
      <Link to="/legal-library/laws" aria-current={rulings ? undefined : 'page'}>القوانين</Link>
      <Link to="/legal-library/rulings" aria-current={rulings ? 'page' : undefined}>الأحكام</Link>
    </nav>
    <SearchForm key={(rulings ? 'r' : 'l') + q} initial={q} onSearch={value => change({ q: value })}
      label={rulings ? 'كلمة من الحكم، أو رقم الطعن وسنته' : 'اسم القانون، أو رقمه وسنته'} />
    {rulings ? <div className="index-filters">
      <Choices label="المحكمة" options={courts} value={court} counts={index?.groups} onChange={value => change({ court: value, branch: '' })} />
      {court === cassation && <Choices label="الدائرة" options={branches} value={read('branch')} onChange={value => change({ branch: value })} />}
      <label className="office-field">سنة الجلسة
        <select value={read('year')} onChange={event => change({ year: event.target.value })}>
          <option value="">كل السنوات</option>
          {years.map(year => <option key={year}>{year}</option>)}
        </select>
      </label>
    </div> : <div className="index-filters">
      <Choices label="النوع" options={kinds} value={read('kind')} counts={index?.groups} onChange={value => change({ kind: value })} />
    </div>}
    <div ref={heading} className="law-articles">
      {!index ? result && !result.loading ? <div className="office-panel law-problem" role="alert">
        <p>تعذّر فتح المكتبة. تأكد من الاتصال وحاول مرة أخرى.</p>
        <OfficeButton secondary onClick={() => setRevision(value => value + 1)}>إعادة المحاولة</OfficeButton>
      </div> : <OfficePlaceholder variant="list" label="جارٍ التحميل…" /> : <>
        <p className="law-note" role="status">{index.total ? `${count(index.total)} ${rulings ? 'حكم' : 'نتيجة'}` : 'لا توجد نتائج. جرّب كلمة أقصر أو غيّر الاختيارات.'}</p>
        {index.items.length > 0 && <ul className="office-panel index-list">
          {index.items.map(row => <li key={row.id}>
            <Link to={rulings ? '/legal-library/rulings/' + encodeURIComponent(row.id) : lawPath(row.id)}>{row.title}</Link>
            {rulings ? row.basis && <span className="office-chip">{row.basis}</span> : <span className="index-size">{count(row.size ?? 0)} مادة</span>}
            {row.text && <p>{markedParts(row.text, row.marks ?? []).map(({ part, hit }, at) => hit ? <mark key={at}>{part}</mark> : part)}</p>}
          </li>)}
        </ul>}
      </>}
    </div>
    {index && index.total > ROWS && <nav className="law-pages" aria-label="صفحات القائمة">
      <OfficeButton secondary disabled={!index.start} onClick={() => turn(index.start - ROWS)}>السابق</OfficeButton>
      <span>{count(Math.min(index.start + 1, index.total))} إلى {count(index.start + index.items.length)} من {count(index.total)}</span>
      <OfficeButton secondary disabled={index.start + index.items.length >= index.total || !index.items.length} onClick={() => turn(index.start + ROWS)}>التالي</OfficeButton>
    </nav>}
  </section>;
}
