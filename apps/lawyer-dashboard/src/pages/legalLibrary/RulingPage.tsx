import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { OfficeButton, OfficeHeader, OfficeLibraryTrail } from '../../components/office/OfficeUI';
import { useOfficeData } from '../../hooks/useOfficeData';
import usePageTitle from '../../hooks/usePageTitle';
import './LawReader.css';

type Ruling = { title: string; passages: { basis: string; body: string; source?: string | null; link?: string | null }[] };

export default function RulingPage() {
  const { id = '' } = useParams();
  const [revision, setRevision] = useState(0);
  const result = useOfficeData<Ruling>('library/rulings/' + encodeURIComponent(id), revision);
  const ruling = result?.data;
  usePageTitle(ruling?.title ?? 'المكتبة القانونية');
  return <section className="law-reader office-reference-frame">
    <OfficeLibraryTrail to="/legal-library/rulings" label="كل الأحكام" />
    <OfficeHeader title={ruling?.title ?? 'الحكم'} />
    {!ruling ? result && !result.loading ? <div className="office-panel law-problem" role="alert">
      <p>تعذّر فتح الحكم. قد يكون غير موجود في المكتبة أو انقطع الاتصال.</p>
      <OfficeButton secondary onClick={() => setRevision(value => value + 1)}>إعادة المحاولة</OfficeButton>
    </div> : <OfficePlaceholder variant="list" label="جارٍ فتح الحكم…" /> : <>
      <div className="office-panel law-articles">
        {ruling.passages.map((passage, index) => <article key={index}>
          <h2><span className="office-chip">{passage.basis}</span></h2>
          <p>{passage.body}</p>
          {(passage.source || passage.link) && <footer>{passage.source}{' '}
            {passage.link && /^https:/.test(passage.link) && <a className="office-link" href={passage.link} target="_blank" rel="noopener noreferrer">فتح المصدر</a>}
          </footer>}
        </article>)}
      </div>
      <p className="law-note">راجع أصل الحكم قبل الاقتباس. الملخص ليس نص المحكمة.</p>
    </>}
  </section>;
}
