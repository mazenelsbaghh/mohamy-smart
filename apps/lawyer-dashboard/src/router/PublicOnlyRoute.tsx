import { planSelection } from '../pages/auth/planSelection';
import AuthLayout from '../pages/auth/AuthLayout';
import { useEffect } from"react";
import { Navigate, Outlet, useLocation } from"react-router-dom";
import { useAppDispatch, useAppSelector } from"../hooks/reduxHooks";
import thunkAuthMe from"../redux/auth/thunk/thunkAuthMe";
import { FullPageLoading, RouteLoading } from '../components/loading/RouteLoading';

const PublicOnlyRoute = () => {
  const location = useLocation();
  const dispatch = useAppDispatch();
  const { status, user } = useAppSelector((state) => state.auth);

  useEffect(() => {
  if (status ==="unknown") {
  dispatch(thunkAuthMe());
  }
  }, [dispatch, status]);

  if (status ==="unknown") {
    const [section, page] = location.pathname.toLowerCase().split('/').filter(Boolean);
    if (section !== 'auth') return <FullPageLoading />;
    const variant = page === 'verify-phone' || page === 'forgot-password'
      ? 'recovery' : page === 'login' ? 'login' : 'signup';
    return (
      <AuthLayout variant={variant}>
        <RouteLoading label="جارٍ التحقق من الجلسة…" />
      </AuthLayout>
    );
  }

  if (status ==="authenticated" && Boolean(user)) return <Navigate to={location.state?.from || (planSelection(location.search) ? '/subscription?' + planSelection(location.search) : '/')} replace />;

  return <Outlet />;
};

export default PublicOnlyRoute;
