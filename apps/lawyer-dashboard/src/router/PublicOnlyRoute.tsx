import { planSelection } from '../pages/auth/planSelection';
import { useEffect } from"react";
import { Navigate, Outlet, useLocation } from"react-router-dom";
import { useAppDispatch, useAppSelector } from"../hooks/reduxHooks";
import thunkAuthMe from"../redux/auth/thunk/thunkAuthMe";
import { AccountOpening, FullPageLoading } from '../components/loading/RouteLoading';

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
    return location.pathname.toLowerCase().startsWith('/auth') ? <AccountOpening /> : <FullPageLoading />;
  }

  if (status ==="authenticated" && Boolean(user)) return <Navigate to={location.state?.from || (planSelection(location.search) ? '/subscription?' + planSelection(location.search) : '/')} replace />;

  return <Outlet />;
};

export default PublicOnlyRoute;
