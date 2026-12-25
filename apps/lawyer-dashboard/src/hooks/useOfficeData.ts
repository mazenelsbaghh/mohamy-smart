import { useEffect, useState } from 'react';
import api from '../APIs/api';
import { useAppSelector } from './reduxHooks';

export function useOfficeData<T>(path: string, revision: number) {
  const user = useAppSelector(s => s.auth.user?.userId);
  const key = [user, path, revision].join(':');
  const [result, setResult] = useState<{ key: string; user?: string; path: string; data?: T }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api.get('/office/' + path, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ key, user, path, data: data.data });
    }).catch(() => { if (!controller.signal.aborted) setResult({ key, user, path }); });
    return () => controller.abort();
  }, [key, path, user]);
  return result?.user === user && result?.path === path ? { ...result, loading: result.key !== key } : undefined;
}
