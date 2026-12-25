import { memo, useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { HiX } from 'react-icons/hi';
import { IoSettings } from 'react-icons/io5';
import { LuLogOut } from 'react-icons/lu';
import './Sidebar.css';

import { sidebarId } from './constants';

export type NavigationProps = {
  label: string;
  links: readonly { to: string; label: string; icon: ReactNode }[];
  // Use each app's router instance so links stay inside its own Router context.
  NavLink: ComponentType<{ to: string; children: ReactNode }>;
  ConfirmDialog: ComponentType<{
    isOpen: boolean; onClose: () => void; onConfirm: () => void;
    title: string; description: string; confirmText: string; cancelText: string; danger: boolean;
  }>;
  onLogout: () => void;
};

type Props = NavigationProps & { open: boolean; close: () => void; mobile: boolean };

export const OfficeSidebar = memo(function OfficeSidebar({
  label, links, NavLink, ConfirmDialog, onLogout, open, close, mobile,
}: Props) {
  const [confirming, setConfirming] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const dismiss = useRef<HTMLButtonElement>(null);
  const logout = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (open && !confirming && !sidebar.current?.contains(document.activeElement)) {
      dismiss.current?.focus({ preventScroll: true });
    }
  }, [open, confirming]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!open || confirming || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    } else if (event.key === 'Tab' && event.target === (event.shiftKey ? dismiss.current : logout.current)) {
      event.preventDefault();
      (event.shiftKey ? logout : dismiss).current?.focus();
    }
  }

  return (
    <motion.aside id={sidebarId} ref={sidebar} className="office-sidebar"
      role={open ? 'dialog' : undefined} aria-modal={open || undefined}
      aria-label={open ? 'القائمة الرئيسية' : label} onKeyDown={onKeyDown}
      initial={false} animate={{ y: mobile && !open ? '-100%' : 0 }}
      transition={{ type: 'tween', duration: reduceMotion ? 0 : 0.25, ease: 'easeOut' }}>
      <div className="logo">
        <img src="/images/logo.png" alt="Mohamy Smart Logo" decoding="async" />
        {mobile && (
          <button type="button" ref={dismiss} onClick={close} className="mobile-close-btn" aria-label="إغلاق القائمة">
            <HiX size={20} />
          </button>
        )}
      </div>
      <nav aria-label="القائمة الرئيسية">
        <ul>
          {links.map(item => (
            <li key={item.to}>
              <NavLink to={item.to}><span aria-hidden>{item.icon}</span>{item.label}</NavLink>
            </li>
          ))}
        </ul>
        <ul className="settings">
          <li><NavLink to="/settings"><span aria-hidden><IoSettings /></span>الإعدادات</NavLink></li>
        </ul>
      </nav>
      <div className="actions">
        <button type="button" ref={logout} onClick={() => setConfirming(true)} aria-label="تسجيل الخروج">
          <span aria-hidden><LuLogOut /></span>تسجيل الخروج
        </button>
      </div>
      <ConfirmDialog isOpen={confirming} onClose={() => setConfirming(false)}
        onConfirm={() => { setConfirming(false); onLogout(); }}
        title="تسجيل الخروج" description="هل أنت متأكد من تسجيل الخروج؟"
        confirmText="تسجيل الخروج" cancelText="إلغاء" danger />
    </motion.aside>
  );
});
