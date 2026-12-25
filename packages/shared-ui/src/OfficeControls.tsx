import { useRef, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { Search, X, type LucideIcon } from 'lucide-react';
import './OfficeControls.css';
import LoadingState from './components/LoadingState';

type HeaderProps = { title: string; trail?: ReactNode; action?: ReactNode };

export function OfficeHeading({ title, trail, action }: HeaderProps) {
  return (
    <header className="office-heading">
      <div>{trail && <p>{trail}</p>}<h1>{title}</h1></div>
      {action}
    </header>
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
  if (!window.matchMedia) return () => {};
  const query = window.matchMedia(compactSearchQuery);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

function getCompactSearchSnapshot() {
  return window.matchMedia?.(compactSearchQuery).matches ?? false;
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

export type TabsProps = { labels: readonly string[]; active: number; onChange: (index: number) => void };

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

export { OfficeAccount } from './OfficeAccount';

export function OfficePlaceholder({ label = 'تحميل البيانات', variant = 'list' }: {
  label?: string;
  variant?: 'list' | 'line' | 'table' | 'text' | 'cards';
}) {
  if (variant === 'line') {
    return <span role="status" className="office-placeholder office-loading-line"><span className="sr-only">{label}</span></span>;
  }
  return <LoadingState variant={variant} message={label} />;
}

export { AccountDocument, type AccountDocumentProps } from './AccountDocument';
