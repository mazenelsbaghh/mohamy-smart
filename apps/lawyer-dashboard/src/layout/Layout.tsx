import '../components/office/Office.css';
import { useEffect, useLayoutEffect, useState, useMemo, useRef } from"react"
import { Outlet, useLocation } from"react-router-dom"
import Sidebar from"../components/sidebar/Sidebar"
import Header from"../components/header/Header";
import { SidebarContext, sidebarMobileQuery } from"../components/sidebar/sidebarContext";
import { readOfficeTheme } from './officeTheme';


const Layout = () => {
 const [theme, setTheme] = useState(readOfficeTheme);

 const [isSidebarOpen, setIsSidebarOpen] = useState(false);
 const location = useLocation();
 const sidebarTriggerRef = useRef<HTMLButtonElement>(null);
 const mainContentRef = useRef<HTMLDivElement>(null);
 const sidebarOpenedAt = useRef<string | null>(null);

 useEffect(() => {
 setIsSidebarOpen(false);
 }, [location.key]);

 useEffect(() => {
   if (isSidebarOpen) {
     sidebarOpenedAt.current ??= location.key;
     return;
   }
   const openedAt = sidebarOpenedAt.current;
   if (openedAt === null) return;
   sidebarOpenedAt.current = null;
   const trigger = sidebarTriggerRef.current;
   if (openedAt === location.key && trigger?.getClientRects().length) {
     trigger.focus({ preventScroll: true });
   } else if (!mainContentRef.current?.contains(document.activeElement)) {
     mainContentRef.current?.focus({ preventScroll: true });
   }
 }, [isSidebarOpen, location.key]);

 // Lock body scroll when mobile drawer is open
 useEffect(() => {
 if (!isSidebarOpen) return;
 const viewport = window.matchMedia(sidebarMobileQuery);
 if (!viewport.matches) return;
 const previousOverflow = document.body.style.overflow;
 document.body.style.overflow = 'hidden';
 const closeOnDesktop = (event: MediaQueryListEvent) => {
   if (!event.matches) setIsSidebarOpen(false);
 };
 viewport.addEventListener('change', closeOnDesktop);
 return () => {
   viewport.removeEventListener('change', closeOnDesktop);
   document.body.style.overflow = previousOverflow;
 };
 }, [isSidebarOpen]);

 const sidebarValue = useMemo(() => ({
 isOpen: isSidebarOpen,
 setIsOpen: setIsSidebarOpen,
 toggle: () => setIsSidebarOpen((v) => !v),
 }), [isSidebarOpen]);

 useLayoutEffect(() => {
   document.documentElement.classList.toggle('dark', theme === 'dark');
   try { localStorage.setItem('theme', theme); } catch { /* Keep the selected theme for this session. */ }
 }, [theme]);

 return (
 <SidebarContext.Provider value={sidebarValue}>
 {/* Outer shell — not a landmark, just layout */}
  <div className={`office-layout flex ${theme}`}>
 <a href="#main-content" inert={isSidebarOpen} className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-[var(--surface-color)] focus:text-[var(--title-color)] dark:focus:bg-[#1a1d24] dark:focus:text-white focus:rounded shadow-lg">
 تخطي إلى المحتوى الرئيسي
 </a>
 <div className={`sidebar-box ${isSidebarOpen ? 'open' : 'closed'}`}>
 <Sidebar />
 </div>
 {/* Mobile backdrop */}
 {isSidebarOpen && (
 <button
 type="button"
 aria-hidden="true"
 tabIndex={-1}
 onClick={() => setIsSidebarOpen(false)}
 className="fixed inset-0 block bg-[#1b1b1b]/50 backdrop-blur-sm z-30 lg:hidden"
 />
 )}
 <div role="main" inert={isSidebarOpen} className="outlet-box min-h-screen flex flex-col relative z-10">
 <Header theme={theme} setTheme={setTheme} sidebarTriggerRef={sidebarTriggerRef} />
 <div ref={mainContentRef} id="main-content" tabIndex={-1} data-page={location.pathname.split('/')[1] || 'home'} className="office-workspace flex-grow pb-10 px-4 sm:px-10 mt-6 relative z-0">
 <Outlet />
 </div>
 <footer className="w-full text-center py-4 mt-auto border-t app-border app-text-muted text-xs sm:text-sm select-none">
 <p>محامي سمارت يقدم تكنولوجيا ذكية لتوفير وقتك، وتظل المراجعة النهائية للمسودات والمسؤولية القانونية كاملة من اختصاصك المهني.</p>
 </footer>
 </div>
 <div aria-live="polite" aria-atomic="true" className="sr-only" />
 </div>
 </SidebarContext.Provider>
 )
}

export default Layout
