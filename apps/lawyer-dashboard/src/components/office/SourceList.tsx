import { Link } from 'react-router-dom';
import { numberLabel } from '../../pages/office/officeQueue';
import './SourceList.css';

export type Source = { label: string; link: string; text?: string | null; basis?: string | null; place?: string | null; note?: string | null };

/** Numbered sources that open their stored text in place. `name` keeps one open at a time and names each entry for links. */
export function SourceList({ sources, name }: { sources: Source[]; name: string }) {
  return <ol className="source-list">
    {sources.map(({ link, label, text, basis, place, note }, index) => {
      const href = /^https:\/\//i.test(link) ? link : '';
      return <li key={index}>
        {text ? <details name={name} id={`${name}-${index + 1}`}>
          <summary><span className="source-number">{numberLabel(index + 1)}</span><strong>{label}</strong>
            {basis && <span className="source-basis" data-summary={basis === 'ملخص' || undefined}>{basis}</span>}</summary>
          <blockquote>{text}</blockquote>
          {note && <p className="source-note">{note}</p>}
          {place && <div className="source-links">
            <Link className="office-link" to={'/legal-library/' + place}>افتحه في المكتبة</Link>
          </div>}
        </details> : <a className="underline underline-offset-4" href={href} target="_blank" rel="noopener noreferrer">{label}</a>}
        {text && href && <a className="office-link source-link" href={href} target="_blank" rel="noopener noreferrer"
          aria-label={'فتح المصدر: ' + label}>فتح المصدر</a>}
      </li>;
    })}
  </ol>;
}
