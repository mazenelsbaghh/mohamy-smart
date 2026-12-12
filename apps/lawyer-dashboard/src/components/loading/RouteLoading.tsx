import { Spinner } from '@heroui/react';
import { readOfficeTheme } from '../../layout/officeTheme';

export function RouteLoading({ label = 'جارٍ تحميل الصفحة…' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 px-4 py-10 text-base">
      <Spinner aria-hidden="true" size="sm" color="primary" />
      <span>{label}</span>
    </div>
  );
}

export function FullPageLoading() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <RouteLoading />
    </div>
  );
}

export function OfficeOpening() {
  return (
    <div className={`office-opening grid min-h-dvh place-items-center ${readOfficeTheme()}`}>
      <RouteLoading label="جارٍ فتح المكتب…" />
    </div>
  );
}
