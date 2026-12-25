import { Link, Outlet } from 'react-router-dom';
import { OfficeAccount } from '@mohamy/shared-ui/office';
import { Toaster } from 'sileo';
import 'sileo/styles.css';

export default function AuthLayout() {
  const variant = 'login';
  return (
    <OfficeAccount variant={variant} footer={<>
      <a href={`https://wa.me/${import.meta.env.VITE_SUPPORT_WHATSAPP || '201289221056'}`} target="_blank" rel="noreferrer">الدعم الفني</a>
      <Link to="/terms-conditions" target="_blank" rel="noopener">شروط الخدمة</Link>
      <Link to="/privacy-policy" target="_blank" rel="noopener">سياسة الخصوصية</Link>
    </>}>
      <Outlet /><Toaster position="top-center" />
    </OfficeAccount>
  );
}
