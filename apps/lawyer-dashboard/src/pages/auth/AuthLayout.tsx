import { Link, Outlet } from 'react-router-dom';
import { OfficeAccount } from '@mohamy/shared-ui/office';
import type { ReactNode } from 'react';

export default function AuthLayout({ variant, children }: {
  variant: 'signup' | 'login' | 'recovery';
  children?: ReactNode;
}) {
  return (
    <OfficeAccount variant={variant} footer={<>
      <a href={`https://wa.me/${import.meta.env.VITE_SUPPORT_WHATSAPP || '201289221056'}`} target="_blank" rel="noreferrer">الدعم الفني</a>
      <Link to="/terms-conditions" target="_blank" rel="noopener">شروط الخدمة</Link>
      <Link to="/privacy-policy" target="_blank" rel="noopener">سياسة الخصوصية</Link>
    </>}>
      {children ?? <Outlet />}
    </OfficeAccount>
  );
}
