import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { useOfficeRecords } from '../../hooks/useOfficeRecords';
import type { TCase } from '../../redux/cases/casesSlice';
import type { TClient, TLegalContract } from '../../types/types';
import './OfficeFinder.css';

import { quickActions } from './quickActions';

function FinderResults({ query, close }: { query: string; close: () => void }) {
  const cases = useOfficeRecords<TCase>('Case', query, 1, 4);
  const clients = useOfficeRecords<TClient>('Client', query, 1, 4);
  const contracts = useOfficeRecords<TLegalContract>('LegalContracts', query, 1, 4);
  const groups = [
    { title: 'القضايا', base: '/cases', records: cases, rows: cases.items.map(c => ({
      id: c.id, name: c.title, detail: [c.number, c.court].filter(Boolean).join(' · '),
    })) },
    { title: 'الموكلون', base: '/clients', records: clients, rows: clients.items.map(c => ({
      id: c.id, name: c.clientName, detail: c.phoneNumber,
    })) },
    { title: 'العقود', base: '/legal-contracts', records: contracts, rows: contracts.items.map(c => ({
      id: c.contractId, name: c.contractType, detail: [c.clientName, c.createdAt?.slice(0, 10)].filter(Boolean).join(' · '),
    })) },
  ];

  return <div aria-live="polite">{groups.map(({ title, base, records, rows }) =>
    <section key={base}>
      <h3>{title}</h3>
      {records.loading === 'failed' ? <button type="button" onClick={records.retry}>تعذّر البحث · أعد المحاولة</button>
        : records.loading !== 'succeeded' ? <p>جارٍ البحث…</p>
        : !rows.length ? <p>لا توجد نتائج</p> : rows.map(row =>
          <Link key={row.id} to={base + '/' + encodeURIComponent(row.id)} onClick={close}>
            <strong>{row.name}</strong><bdi>{row.detail}</bdi>
          </Link>)}
      {records.pages > 1 && <Link to={base + '?q=' + encodeURIComponent(query.trim())} onClick={close}>عرض كل النتائج ←</Link>}
    </section>)}</div>;
}

export default function OfficeFinder({ compact = false }: { compact?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { key } = useLocation();
  const close = () => { dialog.current?.close(); setQuery(''); };
  useEffect(close, [key]);

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || !(event.ctrlKey || event.metaKey)
        || !trigger.current?.getClientRects().length || document.querySelector('[aria-modal="true"], dialog[open], .sidebar-box.open')) return;
      if (event.code === 'KeyK') {
        event.preventDefault();
        trigger.current.click();
      } else if (event.altKey && event.code === 'KeyA') {
        event.preventDefault();
        navigate('/agenda');
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [navigate]);

  return <>
    <button type="button" ref={trigger} className="office-find-trigger" data-compact={compact}
      aria-label="بحث في المكتب" aria-haspopup="dialog" aria-keyshortcuts="Control+k Meta+k"
      onClick={() => dialog.current?.showModal()}>
      <Search size={19} aria-hidden/>{!compact && <>بحث في المكتب <kbd dir="ltr">Ctrl K</kbd></>}
    </button>
    <dialog ref={dialog} className="office-finder" aria-label="بحث في المكتب" onClose={() => setQuery('')}>
      <div className="finder-input">
        <Search size={20} aria-hidden/>
        <input type="search" autoFocus value={query} onChange={e => setQuery(e.target.value)}
          aria-label="ابحث عن قضية أو موكل أو عقد" placeholder="ابحث عن قضية أو موكل أو عقد"/>
        <button type="button" aria-label="إغلاق البحث" onClick={close}><X size={20}/></button>
      </div>
      {query.trim() ? <FinderResults query={query} close={close}/> : <section>
        <h3>إجراءات سريعة</h3>
        {quickActions.map(action => <Link key={action.url} to={action.url} onClick={close}>{action.name} ←</Link>)}
        <Link to="/agenda" onClick={close}>الأجندة <kbd dir="ltr">Ctrl Alt A</kbd></Link>
      </section>}
    </dialog>
  </>;
}
