import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useOfficeData } from '../../hooks/useOfficeData';
import { OfficeAccessContext, useOfficeAccess, type OfficeAccess } from './useOfficeAccess';

export function OfficeAccessProvider({ children }: {children: ReactNode}) {
  const [revision, retry] = useReducer(n => n + 1, 0);
  const {pathname} = useLocation();
  const lastPage = useRef(pathname);
  const response = useOfficeData<OfficeAccess>('access', revision);
  const membership = response?.loading ? undefined : response?.data;
  const failed = !!response && !response.loading && typeof membership?.canWrite !== 'boolean';
  const until = Math.max(Date.parse(membership?.aiUntil || '') || 0, Date.parse(membership?.officeUntil || '') || 0);
  useEffect(() => {
    const refresh = () => retry();
    window.addEventListener('office-expired', refresh);
    window.addEventListener('focus', refresh);
    const timer = window.setTimeout(refresh, Math.min(300000, until > Date.now() ? until - Date.now() + 100 : 300000));
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('office-expired', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [revision, until]);
  useEffect(() => {
    if (lastPage.current !== pathname && (pathname === '/' || pathname === '/office')) retry();
    lastPage.current = pathname;
  }, [pathname]);
  const canWrite = membership?.canWrite === true && !(membership.required && until && until <= Date.now());
  return <OfficeAccessContext.Provider value={{ canWrite, membership, failed, retry }}>{children}</OfficeAccessContext.Provider>;
}

export function AccessNotice() {
  const { membership, canWrite, failed, retry } = useOfficeAccess();
  if (canWrite) return null;
  if (failed) return <p role="alert" className="stage-warning">تعذّر التحقق من اشتراك المكتب.
    <button type="button" className="office-link min-h-11" onClick={retry}>إعادة المحاولة</button></p>;
  if (!membership) return null;
  return <div role="status" className="ops-summary mb-4">
    المكتب للقراءة والتصدير فقط. الحفظ متاح مع اشتراك المكتب أو باقة الذكاء الاصطناعي.
    {' '}<Link className="office-link" target="_blank" rel="noopener" to="/subscription?view=plans">اختيار باقة ←</Link>
    {' '}<button type="button" className="office-link" onClick={retry}>تحديث الاشتراك</button>
  </div>;
}
