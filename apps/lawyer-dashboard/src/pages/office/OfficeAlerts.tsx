import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import api from '../../APIs/api';
import { useAppSelector } from '../../hooks/reduxHooks';

import { OfficeAlertContext, type Alerts } from './useOfficeAlerts';

export function OfficeAlerts({ children }: { children: ReactNode }) {
  const account = useAppSelector(s => s.auth.user?.userId);
  const home = useLocation().pathname === '/';
  const [result, setResult] = useState<{ account: string; data: Alerts }>();
  const alerts = result?.account === account ? result?.data : undefined;
  useEffect(() => {
    if (!account) return;
    let timer: number;
    let current: AbortController | undefined;
    function load() {
      window.clearTimeout(timer);
      current?.abort();
      if (document.hidden || !account) return;
      const controller = current = new AbortController();
      api.get('/office/alerts', { params: { includeDueCount: home }, signal: controller.signal }).then(({ data }) => {
        if (!controller.signal.aborted) setResult({ account, data: data.data });
      }).catch(() => { if (!controller.signal.aborted) setResult(undefined); });
      timer = window.setTimeout(load, 60000);
    }
    load();
    document.addEventListener('visibilitychange', load);
    return () => {
      document.removeEventListener('visibilitychange', load);
      window.clearTimeout(timer);
      current?.abort();
    };
  }, [account, home]);
  return <OfficeAlertContext.Provider value={alerts}>
    {!!alerts?.soon && alerts.next && <div role="status" className="office-appointment-alert">
      <Link to="/agenda">موعد خلال ساعة · {new Date(alerts.next).toLocaleTimeString('ar-EG', { timeZone:'Africa/Cairo', hour:'numeric', minute:'2-digit' })} بتوقيت القاهرة · فتح الأجندة ←</Link>
    </div>}
    {children}
  </OfficeAlertContext.Provider>;
}
