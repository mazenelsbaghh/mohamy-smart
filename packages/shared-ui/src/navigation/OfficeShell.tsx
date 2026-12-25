import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { mobileQuery } from './constants';
import { OfficeSidebar, type NavigationProps } from './OfficeSidebar';
import type { OfficeHeaderProps } from './OfficeHeader';
import { readOfficeTheme } from './officeTheme';
import './OfficeShell.css';

type Props = NavigationProps & {
  Header: ComponentType<OfficeHeaderProps>;
  locationKey: string;
  page: string;
  children: ReactNode;
  mainClassName?: string;
  footer?: ReactNode;
};

export function OfficeShell({ Header, locationKey, page, children, mainClassName, footer, ...navigation }: Props) {
  const [theme, setTheme] = useState(readOfficeTheme);
  const [mobile, setMobile] = useState(() => window.matchMedia(mobileQuery).matches);
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const close = useCallback(() => setOpenedAt(null), []);
  const open = mobile && openedAt === locationKey;

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem('theme', theme); } catch { /* Session-only theme. */ }
  }, [theme]);

  useEffect(() => {
    const viewport = window.matchMedia(mobileQuery);
    const update = () => setMobile(viewport.matches);
    update();
    viewport.addEventListener('change', update);
    return () => viewport.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    const opener = trigger.current;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
      if (opener?.getClientRects().length) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open && openedAt !== null) {
      close();
      if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true });
    }
  }, [open, openedAt, close]);

  return (
    <div className={'office-layout flex ' + theme}>
      <a href="#main-content" inert={open} className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-[var(--surface-color)] focus:text-[var(--title-color)] focus:rounded shadow-lg">
        تخطي إلى المحتوى الرئيسي
      </a>
      <div className={'sidebar-box ' + (open ? 'open' : 'closed')} inert={mobile && !open}>
        <OfficeSidebar {...navigation} mobile={mobile} open={open} close={close} />
      </div>
      <div inert={open} className="outlet-box min-h-screen flex flex-col relative z-10">
        <Header theme={theme} onToggleTheme={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          sidebarTriggerRef={trigger} isOpen={open} onOpen={() => setOpenedAt(locationKey)} />
        <main ref={main} id="main-content" tabIndex={-1} data-page={page} className={mainClassName}>
          {children}
        </main>
        {footer}
      </div>
      <div aria-live="polite" aria-atomic="true" className="sr-only" />
    </div>
  );
}
