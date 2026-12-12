import './OfficeAccount.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { Outlet, Link } from "react-router-dom";

const AuthLayout = ({ variant, children }: { variant: 'signup' | 'login' | 'recovery'; children?: ReactNode }) => {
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
        {children ?? <Outlet />}
        <footer className="footer">
          <a href={`https://wa.me/${import.meta.env.VITE_SUPPORT_WHATSAPP || '201289221056'}`} target="_blank" rel="noreferrer">الدعم الفني</a>
          <Link to="/terms-conditions">شروط الخدمة</Link>
          <Link to="/privacy-policy">سياسة الخصوصية</Link>
        </footer>
      </section>
    </main>
  );
};

export default AuthLayout;
