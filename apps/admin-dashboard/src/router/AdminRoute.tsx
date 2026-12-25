import { readOfficeTheme } from '@mohamy/shared-ui/navigation';
import { LoadingState } from '@mohamy/shared-ui';
import { OfficeAccount } from '@mohamy/shared-ui/office';
import { Navigate, Outlet } from"react-router-dom";
import { useSelector, useDispatch } from"react-redux";
import type { RootState, AppDispatch } from"../redux/store";
import { showErrorToast } from"../utils/toastHelpers";
import { thunkLogOut } from"../redux/auth/authSlice";
import { useEffect, useRef } from"react";
import thunkAuthMe from"../redux/auth/thunk/thunkAuthMe";

// T025: AdminRoute now checks cookie-based session via /auth/me on mount.
const AdminRoute = () => {
 const dispatch = useDispatch<AppDispatch>();
 const { status, user } = useSelector((state: RootState) => state.auth);
 const hasDenied = useRef(false);

 useEffect(() => {
 if (status ==="unknown") {
 dispatch(thunkAuthMe());
 }
 }, [dispatch, status]);

 useEffect(() => {
 if (status ==="authenticated" && !user?.roles?.includes("Admin") && !hasDenied.current) {
 hasDenied.current = true;
 showErrorToast("غير مصرح لك بالدخول لهذه الصفحة");
 dispatch(thunkLogOut());
 }
 }, [status, user, dispatch]);

 // Wait for /auth/me to resolve
 if (status ==="unknown") {
 return (
 <LoadingState variant="office" theme={readOfficeTheme()} />
 );
 }

 if (status ==="unreachable") {
 return (
 <OfficeAccount variant="login" footer={null}>
 <p role="alert">تعذّر الاتصال بالخادم. لم يتم تسجيل خروجك.</p>
 <button type="button" className="cta" onClick={() => dispatch(thunkAuthMe())}>إعادة المحاولة</button>
 </OfficeAccount>
 );
 }

 // Not authenticated → redirect to login
 if (status ==="unauthenticated") {
 return <Navigate to="/auth/login" replace />;
 }

 // Authenticated but not Admin → redirect
 if (!user?.roles?.includes("Admin")) {
 return <Navigate to="/auth/login" replace />;
 }

 return <Outlet />;
};

export default AdminRoute;
