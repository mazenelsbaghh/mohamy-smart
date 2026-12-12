import { useEffect } from"react";
import { Navigate, Outlet, useLocation } from"react-router-dom";
import { useAppDispatch, useAppSelector } from"../hooks/reduxHooks";
import thunkAuthMe from"../redux/auth/thunk/thunkAuthMe";
import { OfficeOpening } from '../components/loading/RouteLoading';

const ProtectedRoute = () => {
 const location = useLocation();
 const dispatch = useAppDispatch();
 const { status } = useAppSelector((state) => state.auth);

 useEffect(() => {
 if (status ==="unknown") {
 dispatch(thunkAuthMe());
 }
 }, [dispatch, status]);

 if (status ==="unknown") return <OfficeOpening />;

 if (status ==="unauthenticated") {
 return <Navigate to="/auth/login" state={{ from: location.pathname + location.search + location.hash }} replace />;
 }

 return <Outlet />;
};

export default ProtectedRoute;
