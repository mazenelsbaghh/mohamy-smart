import './AdminWorkspace.css';
import { LoadingState } from '@mohamy/shared-ui';
import { Suspense, useCallback } from 'react';
import { OfficeShell } from '@mohamy/shared-ui/navigation';
import { NavLink, Outlet, useLocation, type NavLinkProps } from 'react-router-dom';
import Header from '../components/public/header/Header';
import ConfirmDialog from '../components/ui/modal/ConfirmDialog';
import { useAppDispatch } from '../hooks/reduxHooks';
import { thunkLogOut } from '../redux/auth/authSlice';
import { links } from './links';

function AdminLink(props: NavLinkProps) {
  const { pathname } = useLocation();
  const separateReport = props.to === '/subscriptions' && pathname.startsWith('/subscriptions/account-messaging');
  return <NavLink {...props} end={separateReport} />;
}

export default function Layout() {
  const location = useLocation();
  const dispatch = useAppDispatch();
  const onLogout = useCallback(() => { dispatch(thunkLogOut()); }, [dispatch]);

  return (
    <OfficeShell mainClassName="office-workspace admin-workspace" label="إدارة المنصة" links={links} Header={Header} NavLink={AdminLink}
      ConfirmDialog={ConfirmDialog} onLogout={onLogout}
      locationKey={location.key} page={location.pathname.split('/')[1] || 'home'}>
      <Suspense fallback={<LoadingState variant="page" />}><Outlet /></Suspense>
    </OfficeShell>
  );
}
