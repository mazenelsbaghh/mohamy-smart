import { useRef, useSyncExternalStore, type ComponentProps, type ReactNode, type Ref } from 'react';
import { ArrowRight, Search, X, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';

type HeaderProps = { title: string; trail?: ReactNode; action?: ReactNode };

export function OfficeHeader({ title, trail, action }: HeaderProps) {
  return (
    <header className="office-heading">
      <div>{trail && <p>{trail}</p>}<h1>{title}</h1></div>
      {action}
    </header>
  );
}

export function OfficeTextDivider() {
  return <span className="office-reference-divider office-text-divider" aria-hidden>{'　 /　'}</span>;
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

type ButtonProps = ComponentProps<'button'> & {
  icon?: LucideIcon;
  secondary?: boolean;
  danger?: boolean;
};

export function OfficeButton({ children, icon: Icon, secondary, danger, className, ...props }: ButtonProps) {
  const style = secondary ? 'office-secondary' : 'office-primary';
  return (
    <button type="button" data-tone={danger ? 'danger' : undefined} {...props} className={className ? style + ' ' + className : style}>
      {Icon && <Icon size={18} strokeWidth={1.65} aria-hidden/>}
      {children}
    </button>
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

type SearchProps = {
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  label: string;
  compactPlaceholder?: string;
  submitLabel?: string;
  inputDirection?: 'ltr';
};

const compactSearchQuery = '(max-width: 480px)';

function subscribeToCompactSearch(onChange: () => void) {
  const query = window.matchMedia(compactSearchQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function getCompactSearchSnapshot() {
  return window.matchMedia(compactSearchQuery).matches;
}

function getDesktopSearchSnapshot() {
  return false;
}

export function OfficeSearch({ value, onChange, onEnter, label, compactPlaceholder, submitLabel, inputDirection }: SearchProps) {
  const compact = useSyncExternalStore(subscribeToCompactSearch, getCompactSearchSnapshot, getDesktopSearchSnapshot);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchIcon = <Search size={20} strokeWidth={1.8} aria-hidden/>;
  return (
    <div className="office-search" onClick={event => {
      if (event.target === event.currentTarget) inputRef.current?.focus();
    }}>
      {submitLabel ? <button type="submit" className="office-search-submit" aria-label={submitLabel}>{searchIcon}</button> : searchIcon}
      <input ref={inputRef} type="search" dir={inputDirection} aria-label={label} placeholder={(compact && compactPlaceholder) || label} value={value}
        onChange={event => onChange(event.target.value)}
        onKeyDown={event => {
          if (!onEnter || event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onEnter();
        }}/>
      {value && (
        <button type="button" className="office-search-clear" aria-label="مسح البحث" onClick={() => {
          inputRef.current?.focus();
          onChange('');
        }}>
          <X size={17} strokeWidth={1.65} aria-hidden/>
        </button>
      )}
    </div>
  );
}

type TabsProps = { labels: readonly string[]; active: number; onChange: (index: number) => void };

export function OfficeTabs({ labels, active, onChange }: TabsProps) {
  return (
    <div className="office-tabs">
      {labels.map((label, index) => (
        <button key={label} type="button" aria-pressed={active === index} onClick={() => onChange(index)}>
          {label}
        </button>
      ))}
    </div>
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
