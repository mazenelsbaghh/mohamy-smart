import { useEffect } from 'react';
import { useAppDispatch } from '../hooks/reduxHooks';
import thunkAuthMe from '../redux/auth/thunk/thunkAuthMe';
import AuthLayout from '../pages/auth/AuthLayout';

/** The session could not be checked. The lawyer is still signed in, so offer a retry instead of the login form. */
export default function SessionUnreachable() {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const retry = () => { dispatch(thunkAuthMe()); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [dispatch]);

  return (
    <AuthLayout variant="login">
      <p role="alert">تعذّر الاتصال بالمكتب. لم يتم تسجيل خروجك، ومسوداتك ما زالت محفوظة على هذا الجهاز.</p>
      <button type="button" className="cta" onClick={() => dispatch(thunkAuthMe())}>إعادة المحاولة</button>
    </AuthLayout>
  );
}
