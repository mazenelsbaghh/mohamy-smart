import { OfficeAccessProvider } from '../pages/office/OfficeAccessProvider';
import '../components/office/Office.css';
import { OfficeShell } from '@mohamy/shared-ui/navigation';
import { useCallback, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { IoDocumentText, IoGrid } from 'react-icons/io5';
import { GoLaw } from 'react-icons/go';
import { FaFileSignature, FaUsers } from 'react-icons/fa';
import { FaCalendarDays, FaBookOpen } from 'react-icons/fa6';
import { BsChatTextFill } from 'react-icons/bs';
import { OfficeAlerts } from '../pages/office/OfficeAlerts';
import CaseJobNotices from '../components/analysisWorkflow/CaseJobNotices';
import Header from '../components/header/Header';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { useAppDispatch } from '../hooks/reduxHooks';
import thunkLogout from '../redux/auth/thunk/thunkLogout';
import LeaveGuard from '../router/LeaveGuard';
import { saveUnsavedWork } from '../utils/unsavedWork';

const links = [
  { to: '/', label: 'الصفحة الرئيسية', icon: <IoGrid /> },
  { to: '/cases', label: 'القضايا', icon: <GoLaw /> },
  { to: '/clients', label: 'الموكلين', icon: <FaUsers /> },
  { to: '/documents', label: 'المستندات', icon: <IoDocumentText /> },
  { to: '/legal-contracts', label: 'العقود القانونية', icon: <FaFileSignature /> },
  { to: '/legal-library', label: 'المكتبة القانونية', icon: <FaBookOpen /> },
  { to: '/agenda', label: 'الأجندة', icon: <FaCalendarDays /> },
  { to: '/chat', label: 'المحادثة الذكية', icon: <BsChatTextFill /> },
];

export default function Layout() {
  const dispatch = useAppDispatch();
  const location = useLocation();
  const [unsavedLogout, setUnsavedLogout] = useState(false);
  // Signing out clears drafts from this device, so send the pending edits first.
  const onLogout = useCallback(async () => {
    if (await saveUnsavedWork({ signingOut: true })) dispatch(thunkLogout());
    else setUnsavedLogout(true);
  }, [dispatch]);

  return (
    <OfficeShell label="أدوات المكتب" links={links} Header={Header} NavLink={NavLink}
      ConfirmDialog={ConfirmDialog} onLogout={onLogout} locationKey={location.key}
      page={location.pathname.split('/')[1] || 'home'}
      mainClassName="office-workspace flex-grow pb-10 px-4 sm:px-10 mt-6 relative z-0"
      footer={
        <footer className="w-full text-center py-4 mt-auto border-t app-border app-text-muted text-xs sm:text-sm select-none">
          <p>محامي سمارت يقدم تكنولوجيا ذكية لتوفير وقتك، وتظل المراجعة النهائية للمسودات والمسؤولية القانونية كاملة من اختصاصك المهني.</p>
        </footer>
      }>
      <LeaveGuard />
      <ConfirmDialog isOpen={unsavedLogout} onClose={() => setUnsavedLogout(false)}
        onConfirm={() => { setUnsavedLogout(false); dispatch(thunkLogout()); }}
        title="تعديلات غير محفوظة"
        description="لديك تعديلات لم تُحفظ بعد. تسجيل الخروج يحذف المسودات من هذا الجهاز، ولن تتمكن من استعادتها."
        confirmText="تسجيل الخروج بدون حفظ" cancelText="البقاء واستكمال العمل" danger />
      <CaseJobNotices />
      <OfficeAccessProvider><OfficeAlerts><Outlet /></OfficeAlerts></OfficeAccessProvider>
    </OfficeShell>
  );
}
