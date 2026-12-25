import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IoNotifications } from 'react-icons/io5';
import { OfficeFinder, OfficeHeader, type OfficeHeaderProps } from '@mohamy/shared-ui/navigation';
import { useAppSelector } from '../../../hooks/reduxHooks';
import { queryLawyers, type TUser } from '../../../redux/lawyers/thunk/fetchLawyers';
import { links } from '../../../layout/links';

function LawyerMatches({ query, close }: { query: string; close: () => void }) {
  const [matches, setMatches] = useState<TUser[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const result = await queryLawyers({ search: query, pageSize: 6 }, controller.signal);
        if (!controller.signal.aborted) setMatches(result.items);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [query, attempt]);

  return (
    <section aria-live="polite" data-complete={Boolean(matches)}>
      <h2>المحامون</h2>
      {failed ? <button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>تعذّر البحث · أعد المحاولة</button>
        : !matches ? <OfficePlaceholder variant="list" label="جارٍ البحث…" />
        : matches.length === 0 ? <p>لا يوجد محامٍ مطابق.</p>
        : matches.map(lawyer => (
          <Link key={lawyer.id} to={'/lawyers/' + encodeURIComponent(lawyer.id)} onClick={close}>
            <strong>{lawyer.fullName}</strong><bdi>{lawyer.lawFirmName}</bdi>
          </Link>
        ))}
    </section>
  );
}

function AdminFinder({ compact = false }: { compact?: boolean }) {
  const { key } = useLocation();
  return (
    <OfficeFinder compact={compact} locationKey={key} title="بحث في الإدارة" placeholder="ابحث باسم المحامي أو الصفحة">
      {(query, close) => {
        const pages = links.filter(link => link.label.includes(query));
        return <>
          {pages.length > 0 && <section>
            <h2>صفحات الإدارة</h2>
            {pages.map(link => <Link key={link.to} to={link.to} onClick={close}>{link.icon}{link.label}</Link>)}
          </section>}
          {query && <LawyerMatches key={query} query={query} close={close} />}
        </>;
      }}
    </OfficeFinder>
  );
}

export default function Header(props: OfficeHeaderProps) {
  const home = useLocation().pathname === '/';
  const user = useAppSelector(state => state.auth.user);
  return (
    <OfficeHeader {...props} home={home} Link={Link} greeting="مرحبًا" name={user?.fullName || 'المدير'}
      finder={<AdminFinder />} compactFinder={<AdminFinder compact />}
      desktopStatus={home && <AdminFinder />}
      actions={
        <Link to="/notifications" aria-label="الإشعارات" className="grid place-items-center size-9 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-[#2A2A2A] dark:hover:bg-[#333]">
          <IoNotifications size={18} />
        </Link>
      }
    />
  );
}
