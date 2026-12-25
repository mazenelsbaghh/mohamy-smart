import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { LuSearch as Search, LuX as X } from 'react-icons/lu';
import './OfficeFinder.css';

function navigateResults(event: ReactKeyboardEvent<HTMLDialogElement>) {
  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const { currentTarget, target, key } = event;
  const input = currentTarget.querySelector('input');
  if (key === 'Enter' && target === input) {
    if (!currentTarget.querySelector('[data-complete="true"]')) return;
    const matches = currentTarget.querySelectorAll<HTMLAnchorElement>('section a');
    if (matches.length === 1) {
      event.preventDefault();
      matches[0].click();
    }
    return;
  }
  if (!input || (key !== 'ArrowDown' && key !== 'ArrowUp')) return;
  const options = [input, ...currentTarget.querySelectorAll<HTMLElement>('section a, section button')];
  const index = options.findIndex(option => option === target);
  if (index < 0 || options.length === 1) return;
  event.preventDefault();
  options[(index + (key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
}

type FinderProps = {
  compact?: boolean;
  locationKey: string;
  title: string;
  placeholder: string;
  onAgenda?: () => void;
  children: (query: string, close: () => void) => ReactNode;
};

export function OfficeFinder({ compact = false, locationKey, title, placeholder, onAgenda, children }: FinderProps) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const close = () => { dialog.current?.close(); setQuery(''); };
  useEffect(close, [locationKey]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !(event.ctrlKey || event.metaKey)
        || !trigger.current?.getClientRects().length || document.querySelector('[aria-modal="true"], dialog[open], .sidebar-box.open')) return;
      if (event.code === 'KeyK') {
        event.preventDefault();
        trigger.current.click();
      } else if (onAgenda && event.altKey && event.code === 'KeyA') {
        event.preventDefault();
        onAgenda();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [onAgenda]);

  return <>
    <button type="button" ref={trigger} className="office-find-trigger" data-compact={compact}
      aria-label={title} aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
      onClick={() => dialog.current?.showModal()}>
      <Search size={19} aria-hidden/>{!compact && <>{title} <kbd dir="ltr">Ctrl K</kbd></>}
    </button>
    <dialog ref={dialog} className="office-finder" onKeyDown={navigateResults} aria-label={title} onClose={() => setQuery('')}>
      <div className="finder-input">
        <Search size={20} aria-hidden/>
        <input type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)}
          aria-label={placeholder} placeholder={placeholder}/>
        <button type="button" aria-label="إغلاق البحث" onClick={close}><X size={20}/></button>
      </div>
      {children(query.trim(), close)}
    </dialog>
  </>;
}
