import { useCallback, useEffect, useRef } from 'react';
import { registerUnsavedWork } from '../utils/unsavedWork';

/**
 * Warns before a refresh or in-app navigation drops a form.
 * Call the returned function right before the navigation that follows a successful submit.
 */
export function useUnsavedWork(dirty: boolean | (() => boolean), leaveMessage?: string) {
  const latest = useRef({ dirty, leaveMessage });
  latest.current = { dirty, leaveMessage };
  const released = useRef(false);

  useEffect(() => {
    released.current = false;
    return registerUnsavedWork({
      isDirty: () => {
        const { dirty: current } = latest.current;
        return !released.current && (typeof current === 'function' ? current() : current);
      },
      get leaveMessage() { return latest.current.leaveMessage; },
    });
  }, []);

  return useCallback(() => { released.current = true; }, []);
}
