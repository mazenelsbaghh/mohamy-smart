import { useEffect } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import './AccountDocument.css';

type LegalSection = {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
};

export type AccountDocumentProps = {
  title: string;
  eyebrow: string;
  summary: string;
  lastUpdated: string;
  backTo: string;
  sections: LegalSection[];
};

type DocumentNavigation = {
  hash: string;
  support: string;
  Link: ComponentType<{to: string; className?: string; children: ReactNode; 'aria-current'?: 'location'}>;
};

export function AccountDocument({ title, eyebrow, summary, lastUpdated, backTo, sections, hash, Link, support }: AccountDocumentProps & DocumentNavigation) {
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1));
    target?.focus({ preventScroll: true });
    target?.scrollIntoView();
  }, [hash]);

  return (
    <main className="account-document" dir="rtl" id="start" tabIndex={-1}>
      <div className="account-document-shell">
        <div className="account-document-top">
          <Link to="/" className="account-document-brand">
            <img src="/images/logo.png" width="36" height="36" alt="" />محامي سمارت
          </Link>
          <Link to={backTo}><ArrowRight size={17} aria-hidden />العودة</Link>
        </div>
        <header>
          <small>{eyebrow}</small>
          <h1>{title}</h1>
          <p>{summary}</p>
          <div className="account-document-meta">
            <span>آخر تحديث · {lastUpdated}</span>
            <a href={`https://wa.me/${support}`} target="_blank" rel="noreferrer">
              الدعم الفني <bdi dir="ltr">{support}</bdi>
            </a>
          </div>
        </header>
        <div className="account-document-body">
          <nav aria-label="فهرس الصفحة">
            <h2>محتويات الصفحة</h2>
            <ol>{sections.map((section, index) => {
              const target = '#section-' + (index + 1);
              return <li key={section.title}>
                <Link to={target} aria-current={hash === target ? 'location' : undefined}>{section.title}</Link>
              </li>;
            })}</ol>
          </nav>
          <article aria-label={title}>
            {sections.map((section, index) => (
              <section key={section.title} id={'section-' + (index + 1)} tabIndex={-1}>
                <h2>{section.title}</h2>
                {section.paragraphs?.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
                {section.bullets && <ul>{section.bullets.map(bullet => <li key={bullet}>{bullet}</li>)}</ul>}
              </section>
            ))}
            <Link to="#start">العودة لأعلى الصفحة ↑</Link>
          </article>
        </div>
      </div>
    </main>
  );
}
