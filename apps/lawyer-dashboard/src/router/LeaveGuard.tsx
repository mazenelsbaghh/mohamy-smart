import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import ConfirmDialog from '../components/common/ConfirmDialog';
import { hasUnsavedWork, saveUnsavedWork, unsavedWorkMessage } from '../utils/unsavedWork';

/** Guards every in-app exit (sidebar, links and the back button): save first, and ask only if that fails. */
export default function LeaveGuard() {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    currentLocation.pathname !== nextLocation.pathname && hasUnsavedWork());
  const [message, setMessage] = useState<string>();
  const blocked = blocker.state === 'blocked';
  const { proceed, reset } = blocker;

  useEffect(() => {
    if (!blocked) return;
    let current = true;
    void saveUnsavedWork().then(saved => {
      if (!current) return;
      if (saved) proceed?.();
      else setMessage(unsavedWorkMessage() ?? 'تعذّر حفظ آخر تعديلاتك. إذا غادرت الصفحة الآن فقد تفقدها.');
    });
    return () => {
      current = false;
      setMessage(undefined);
    };
  }, [blocked, proceed]);

  return (
    <ConfirmDialog isOpen={blocked && message !== undefined} onClose={() => reset?.()} onConfirm={() => proceed?.()}
      title="مغادرة الصفحة؟" description={message} confirmText="مغادرة الصفحة" cancelText="البقاء في الصفحة" danger />
  );
}
