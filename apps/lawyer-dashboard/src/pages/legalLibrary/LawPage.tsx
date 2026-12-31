import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { OfficeButton, OfficeHeader, OfficeLibraryTrail } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import usePageTitle from '../../hooks/usePageTitle';
import './LawReader.css';

const PAGE = 40;
type Law = {
  title: string; note?: string | null; ends?: string | null; link?: string | null; total: number; start: number; missing: boolean;
  articles: { item: string; body: string; link?: string | null; repealed: boolean }[];
};

export default function LawPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [wanted, setWanted] = useState('');
  const [revision, setRevision] = useState(0);
  const heading = useRef<HTMLDivElement>(null);
  const item = params.get('item') ?? '';
  const start = Math.max(0, Number(params.get('start')) || 0);
  const query = new URLSearchParams({ start: String(start), ...(item && { item }) });
  const result = useOfficeData<Law>(`library/laws/${encodeURIComponent(id)}?${query}`, revision);
  const law = result?.data;
  usePageTitle(law?.title ?? 'المكتبة القانونية');
  const turned = params.has('start') && law?.start;
  useEffect(() => { if (turned !== false && turned !== undefined) heading.current?.scrollIntoView({ block: 'start' }); }, [turned]);

  return <section className="law-reader office-reference-frame">
    <OfficeLibraryTrail to="/legal-library/laws" label="كل القوانين" />
    <OfficeHeader title={law?.title ?? 'القانون'} />
    {!law ? result && !result.loading ? <div className="office-panel law-problem" role="alert">
      <p>تعذّر فتح القانون. قد يكون غير موجود في المكتبة أو انقطع الاتصال.</p>
      <OfficeButton secondary onClick={() => setRevision(value => value + 1)}>إعادة المحاولة</OfficeButton>
    </div> : <OfficePlaceholder variant="list" label="جارٍ فتح القانون…" /> : <>
      <form className="law-jump" onSubmit={event => { event.preventDefault(); if (wanted.trim()) setParams({ item: wanted.trim() }); }}>
        <label className="office-field">رقم المادة
          <input value={wanted} maxLength={40} inputMode="numeric" onChange={event => setWanted(event.target.value)} />
        </label>
        <OfficeButton type="submit" secondary disabled={!wanted.trim()}>اذهب للمادة</OfficeButton>
        {law.link && <a className="office-link" href={law.link} target="_blank" rel="noopener noreferrer">فتح المصدر</a>}
      </form>
      {law.missing && <p role="alert" className="law-problem">لا توجد مادة بالرقم «{item}» في هذه النسخة.</p>}
      {(law.note || law.ends) && <p className="law-note">{[law.note, law.ends && `يسري حتى ${law.ends}`].filter(Boolean).join('. ')}</p>}
      <div ref={heading} className="office-panel law-articles">
        {law.articles.map((article, index) => <article key={article.item + index} data-found={(!!item && !law.missing && index === 0) || undefined}>
          <h2>{/^\d/.test(article.item) ? 'المادة ' + article.item : article.item}{article.repealed && <span className="office-chip">ملغاة</span>}</h2>
          <p>{article.body}</p>
        </article>)}
      </div>
      <nav className="law-pages" aria-label="مواد القانون">
        <OfficeButton secondary disabled={!law.start} onClick={() => setParams({ start: String(Math.max(0, law.start - PAGE)) })}>المواد السابقة</OfficeButton>
        <span>{(law.start + 1).toLocaleString('ar-EG')} إلى {(law.start + law.articles.length).toLocaleString('ar-EG')} من {law.total.toLocaleString('ar-EG')}</span>
        <OfficeButton secondary disabled={law.start + law.articles.length >= law.total} onClick={() => setParams({ start: String(law.start + PAGE) })}>المواد التالية</OfficeButton>
      </nav>
      <p className="law-note">قابل النص بالجريدة الرسمية قبل الاستناد إليه.</p>
    </>}
  </section>;
}
