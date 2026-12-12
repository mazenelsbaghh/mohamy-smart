import { useEffect, useRef } from 'react';

export function useAuthRequestScope() {
  const scope = useRef<AbortController>(null);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    return () => controller.abort();
  }, []);

  return scope;
}
