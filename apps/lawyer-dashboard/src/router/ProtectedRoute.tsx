import { useEffect } from"react";
import { Navigate, Outlet, useLocation } from"react-router-dom";
import { useAppDispatch, useAppSelector } from"../hooks/reduxHooks";
import thunkAuthMe from"../redux/auth/thunk/thunkAuthMe";
import { OfficeOpening } from '../components/loading/RouteLoading';
import SessionUnreachable from './SessionUnreachable';

const ProtectedRoute = () => {
 const location = useLocation();
 const dispatch = useAppDispatch();
 const { status, user } = useAppSelector((state) => state.auth);

 useEffect(() => {
 if (status ==="unknown") {
 dispatch(thunkAuthMe());
 }
 }, [dispatch, status]);

 if (status ==="unknown") return <OfficeOpening />;

 if (status ==="unreachable") return <SessionUnreachable />;

 if (status ==="unauthenticated") {
 return <Navigate to="/auth/login" state={{ from: location.pathname + location.search + location.hash }} replace />;
 }

 return <Outlet key={user?.userId} />;
};

export default ProtectedRoute;
