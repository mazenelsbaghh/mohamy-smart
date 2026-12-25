import type { ComponentType, ReactNode, RefObject } from 'react';
import { Avatar } from '@heroui/react';
import { HiSun, HiMenu } from 'react-icons/hi';
import { FaMoon, FaUserTie } from 'react-icons/fa';
import IconButton from '../components/IconButton';
import { sidebarId } from './constants';

export type OfficeHeaderProps = {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  sidebarTriggerRef: RefObject<HTMLButtonElement | null>;
  onOpen: () => void;
  isOpen: boolean;
};

type Props = OfficeHeaderProps & {
  home: boolean;
  greeting: string;
  name: string;
  Link: ComponentType<{ to: string; className: string; 'aria-label': string; children: ReactNode }>;
  finder?: ReactNode;
  compactFinder?: ReactNode;
  actions?: ReactNode;
  desktopStatus?: ReactNode;
  desktopShortcut?: ReactNode;
  mobileRow?: ReactNode;
};

export function OfficeHeader({
  home, greeting, name, Link, finder, compactFinder, actions, desktopStatus, desktopShortcut, mobileRow,
  sidebarTriggerRef, onOpen, isOpen, theme, onToggleTheme,
}: Props) {
  const themeButton = (
    <IconButton icon={theme === 'light' ? <FaMoon size={15} /> : <HiSun size={17} />}
      radius="full" size="sm" onclick={onToggleTheme} variant="flat" ariaLabel="تبديل المظهر"
      className="bg-gray-100 hover:bg-gray-200 dark:bg-[#2A2A2A] dark:hover:bg-[#333] w-9 h-9 min-w-9" />
  );
  const settings = (
    <Link to="/settings" className="transition-opacity hover:opacity-90" aria-label="الإعدادات">
      <Avatar size="sm" className="bg-[var(--main-color)] text-white shadow-sm ring-2 ring-white dark:ring-[#1A1A1A] w-9 h-9 lg:w-10 lg:h-10"
        icon={<FaUserTie size={16} className="text-white" />} />
    </Link>
  );

  return (
    <header data-home={home} className="office-top px-4 py-3.5 md:px-6 md:py-4 mx-4 sm:mx-8 mt-4 md:mt-6 rounded-2xl bg-[var(--white-color)] border shadow-sm transition-colors duration-300 z-40 relative flex flex-col lg:flex-row lg:items-center justify-between gap-y-3.5 gap-x-4">
      <div className="flex lg:hidden justify-between items-center w-full">
        <div className="flex items-center gap-3">
          <button type="button" ref={sidebarTriggerRef} onClick={onOpen} aria-label="فتح القائمة"
            aria-controls={sidebarId} aria-expanded={isOpen}
            className="flex min-h-11 min-w-11 items-center justify-center p-2 rounded-xl bg-[var(--main-color)]/10 text-[var(--main-color)] hover:bg-[var(--main-color)] hover:text-white transition-colors shadow-sm">
            <HiMenu size={22} />
          </button>
          <img src="/images/logo.png" alt="Mohamy Smart Logo" decoding="async" className="h-8 w-auto object-contain" />
        </div>
        <div className="flex items-center gap-2">
          {compactFinder}{actions}{themeButton}{settings}
        </div>
      </div>
      <div className="hidden lg:flex items-center gap-3 order-3 shrink-0">
        {actions}{desktopStatus}{themeButton}{desktopShortcut}{settings}
      </div>
      <div className="flex flex-col w-full lg:flex-1 order-2 mt-1 lg:mt-0 lg:px-4">
        {home ? (
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-1 text-base md:text-xl font-bold text-[var(--title-color)] m-0 leading-snug">
            <span className="shrink-0">{greeting}</span>
            <span className="min-w-0 break-words text-[#89520d] dark:text-[#ffca74]">{name}</span>
          </p>
        ) : <div className="hidden lg:block">{finder}</div>}
        {mobileRow && (
          <div className="flex lg:hidden items-center justify-between gap-3 mt-3 w-full border-t border-[var(--title-color)]/10 dark:border-white/10 pt-3">
            {mobileRow}
          </div>
        )}
      </div>
    </header>
  );
}
