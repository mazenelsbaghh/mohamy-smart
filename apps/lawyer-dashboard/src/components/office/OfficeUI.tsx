import type { TabsProps } from "@mohamy/shared-ui/office";
import { type ReactNode, type Ref } from 'react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

export { OfficeHeading as OfficeHeader, OfficeButton, OfficeSearch, OfficeTabs } from '@mohamy/shared-ui/office';

export function OfficeTextDivider() {
  return <span className="office-reference-divider office-text-divider" aria-hidden>{'　 /　'}</span>;
}

/** For the pages that open from the legal library. */
export function OfficeLibraryTrail({ to = '/legal-library', label = 'المكتبة القانونية' }: { to?: string; label?: string }) {
  return <Link to={to} className="office-trail-back"><ArrowRight size={16} aria-hidden /> {label}</Link>;
}

export function OfficeHomeTrail({ page }: { page: string }) {
  return (
    <>
      <Link to="/" className="hover:underline underline-offset-4">المكتب</Link>
      <OfficeTextDivider />
      <span aria-current="page">{page}</span>
    </>
  );
}

export function OfficeBackToList({ children, onClick, ref }: { children: string; onClick: () => void; ref: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" ref={ref} className="office-link office-section-back" onClick={onClick}>
      <ArrowRight size={16} aria-hidden />
      {children}
    </button>
  );
}

type ContextProps = {
  title: string;
  icon: LucideIcon;
  rows?: Array<[string, ReactNode]>;
  children?: ReactNode;
};

export function OfficeContext({ title, icon: Icon, rows, children }: ContextProps) {
  return (
    <section className="office-context" aria-label={title}>
      <div className="context-icon"><Icon size={25} strokeWidth={1.65} aria-hidden/></div>
      <h2>{title}</h2>
      {rows && (
        <dl>
          {rows.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value === '' ? '—' : value ?? '—'}</dd></div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

export function OfficeSteps({ labels, active, onChange }: TabsProps) {
  return (
    <ol className="office-numbered-steps">
      {labels.map((label, index) => (
        <li key={label}>
          <button type="button" aria-current={active === index ? 'step' : undefined} onClick={() => onChange(index)}>
            <span aria-hidden>{(index + 1).toLocaleString('ar-EG')}</span>{label}
          </button>
        </li>
      ))}
    </ol>
  );
}
