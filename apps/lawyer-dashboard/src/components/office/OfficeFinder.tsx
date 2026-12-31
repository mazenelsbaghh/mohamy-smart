import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { OfficeFinder as Finder } from '@mohamy/shared-ui/navigation';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useOfficeRecords } from '../../hooks/useOfficeRecords';
import type { TCase } from '../../redux/cases/casesSlice';
import type { TClient, TLegalContract } from '../../types/types';

import { useOfficeData } from '../../hooks/useOfficeData';
import { LibraryHits } from './LibraryHits';
import { quickActions } from './quickActions';

function FinderResults({ query, close }: { query: string; close: () => void }) {
  const extra = useOfficeData<{name:string;detail:string;path:string}[]>('search?q='+encodeURIComponent(query.trim()),0)?.data;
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

  const searching = groups.some(group => group.records.loading === 'pending');
  const complete = groups.every(group => group.records.loading === 'succeeded');
  const visible = groups.filter(group => group.rows.length || group.records.loading === 'failed');

  return <div aria-live="polite" data-complete={complete}>
    {searching && <OfficePlaceholder variant="list" label="جارٍ البحث…" />}
    {complete && !visible.length && !extra?.length && <div className="finder-message">
      <strong>لا توجد نتائج في ملفات المكتب</strong>
      <p>جرّب جزءًا من اسم الموكل أو رقم القضية أو نوع العقد.</p>
    </div>}
    {!!extra?.length && <section><h2>ملفات المكتب</h2>
      {extra.map(hit => <Link key={hit.path} to={hit.path} onClick={close}><strong>{hit.name}</strong><bdi>{hit.detail}</bdi></Link>)}
    </section>}
    {visible.map(({ title, base, records, rows }) =>
    <section key={base}>
      <h2>{title}</h2>
      {records.loading === 'failed' ? <button type="button" onClick={records.retry}>تعذّر البحث · أعد المحاولة</button>
        : rows.map(row =>
          <Link key={row.id} to={base + '/' + encodeURIComponent(row.id)} onClick={close}>
            <strong>{row.name}</strong><bdi>{row.detail}</bdi>
          </Link>)}
      {records.pages > 1 && <Link to={base + '?q=' + encodeURIComponent(query.trim())} onClick={close}>عرض كل النتائج ←</Link>}
    </section>)}
    <LibraryHits query={query} close={close} /></div>;
}

export default function OfficeFinder({ compact = false }: { compact?: boolean }) {
  const { key } = useLocation();
  const navigate = useNavigate();
  return (
    <Finder compact={compact} locationKey={key} title="بحث في المكتب" placeholder="ابحث عن قضية أو موكل أو عقد"
      onAgenda={() => navigate('/agenda')}>
      {(query, close) => query ? <FinderResults query={query} close={close}/> : (
        <section>
          <h2>إجراءات سريعة</h2>
          {quickActions.map(action => <Link key={action.url} to={action.url} onClick={close}><action.icon size={18} aria-hidden />{action.name}</Link>)}
          <Link to="/agenda" onClick={close}>الأجندة <kbd dir="ltr">Ctrl Alt A</kbd></Link>
        </section>
      )}
    </Finder>
  );
}
