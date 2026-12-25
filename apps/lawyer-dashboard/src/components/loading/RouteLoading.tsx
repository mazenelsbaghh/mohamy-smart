import { LoadingState, accountViews } from '@mohamy/shared-ui';
import { readOfficeTheme } from '@mohamy/shared-ui/navigation';
import { useLocation } from 'react-router-dom';

export function RouteLoading({ label = 'جارٍ تحميل الصفحة…' }: { label?: string }) {
  return <LoadingState variant="page" message={label} />;
}

export function AccountOpening() {
  const { pathname } = useLocation();
  const path = pathname.toLowerCase().replace(/\/+$/, '');
  return <LoadingState variant="account" account={accountViews[path as keyof typeof accountViews]} />;
}

export function FullPageLoading() {
  return <RouteLoading />;
}

export function OfficeOpening() {
  return (
    <div className={`office-opening ${readOfficeTheme()}`}>
      <LoadingState variant="office" message="جارٍ فتح المكتب…" />
    </div>
  );
}
