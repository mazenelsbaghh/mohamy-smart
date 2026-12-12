import { useCallback, useLayoutEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

export function useDirectorySearchParams() {
  const [params, setParams] = useSearchParams();
  const latest = useRef({ params, setParams });

  useLayoutEffect(() => {
    latest.current = { params, setParams };
  }, [params, setParams]);

  const updateParams = useCallback((edit: (next: URLSearchParams) => void, replace = false, state?: unknown) => {
    const current = latest.current;
    const next = new URLSearchParams(current.params);
    edit(next);
    if (next.toString() === current.params.toString()) return;
    latest.current = { params: next, setParams: current.setParams };
    current.setParams(next, { replace, state });
  }, []);

  return [params, updateParams] as const;
}
