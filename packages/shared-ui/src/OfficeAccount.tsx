import './OfficeAccount.css';
import { useEffect, useRef, type ReactNode } from 'react';


export const OfficeAccount = ({ variant, children, footer }: { variant: 'signup' | 'login' | 'recovery'; children: ReactNode; footer: ReactNode }) => {
  const card = variant === 'recovery' ? 'recovery-card' : variant;
  const accountRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const account = accountRef.current;
    const viewport = window.visualViewport;
    if (!account || !viewport) return;

    // Mobile keyboards can shrink the visual viewport while leaving the page height unchanged.
    const updateKeyboardInset = () => {
      const inset = Math.max(0, window.innerHeight - viewport.height);
      if (viewport.scale === 1 && inset > 0) {
        account.style.setProperty('--account-keyboard-inset', `${inset}px`);
      } else {
        account.style.removeProperty('--account-keyboard-inset');
      }
    };

    updateKeyboardInset();
    viewport.addEventListener('resize', updateKeyboardInset);
    return () => viewport.removeEventListener('resize', updateKeyboardInset);
  }, []);

  return (
    <main ref={accountRef} className="office-account" dir="rtl">
      <section className={`card ${card}`}>
        <div className="wordmark"><img src="/images/logo.png" alt="" />محامي سمارت</div>
        {children}
        <footer className="footer">
          {footer}
        </footer>
      </section>
    </main>
  );
};
