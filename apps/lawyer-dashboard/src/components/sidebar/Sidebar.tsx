import'./Sidebar.css';
import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent } from'react';

import { IoGrid } from"react-icons/io5";
import { GoLaw } from"react-icons/go";
import { FaFileSignature, FaUsers } from"react-icons/fa";
import { IoDocumentText } from"react-icons/io5";
import { FaCalendarDays, FaBookOpen } from"react-icons/fa6";
import { BsChatTextFill } from"react-icons/bs";
import { NavLink } from'react-router-dom';
import { IoSettings } from"react-icons/io5";
import { LuLogOut } from"react-icons/lu";
import { HiX } from "react-icons/hi";

import { motion } from"framer-motion";
import { useAppDispatch } from'../../hooks/reduxHooks';
import thunkLogout from'../../redux/auth/thunk/thunkLogout';
import ConfirmDialog from'../common/ConfirmDialog';
import { sidebarId, sidebarMobileQuery, useSidebar } from'./sidebarContext';


const Sidebar = () => {
 const [isMobile, setIsMobile] = useState(() => window.matchMedia(sidebarMobileQuery).matches);
 const [isLogoutOpen, setIsLogoutOpen] = useState<boolean>(false);

 const { isOpen: ctxOpen, setIsOpen } = useSidebar();
 const isDrawerOpen = isMobile && ctxOpen;
 const sidebarRef = useRef<HTMLElement>(null);
 const closeButtonRef = useRef<HTMLButtonElement>(null);
 const logoutButtonRef = useRef<HTMLButtonElement>(null);

 const dispatch = useAppDispatch();

 useEffect(() => {
 const viewport = window.matchMedia(sidebarMobileQuery);
 const updateMobile = (event: MediaQueryListEvent) => setIsMobile(event.matches);
 setIsMobile(viewport.matches);
 viewport.addEventListener('change', updateMobile);
 return () => viewport.removeEventListener('change', updateMobile);
 }, []);

 const focusDrawer = useCallback(() => {
   if (!isDrawerOpen || isLogoutOpen || sidebarRef.current?.contains(document.activeElement)) return;
   closeButtonRef.current?.focus({ preventScroll: true });
 }, [isDrawerOpen, isLogoutOpen]);

 useEffect(focusDrawer, [focusDrawer]);

 const handleDrawerKeyDown = (event: KeyboardEvent<HTMLElement>) => {
   if (!isDrawerOpen || isLogoutOpen || event.defaultPrevented) return;
   if (event.key === 'Escape') {
     event.preventDefault();
     setIsOpen(false);
   } else if (event.key === 'Tab') {
     const first = closeButtonRef.current;
     const last = logoutButtonRef.current;
     const boundary = event.shiftKey ? first : last;
     if (event.target !== boundary) return;
     event.preventDefault();
     (event.shiftKey ? last : first)?.focus();
   }
 };

 // T038: dispatch thunkLogout instead of the synchronous logOut().
 // thunkLogout calls POST /api/auth/logout to revoke the refresh token server-side
 // and expire all three cookies before redirecting to /auth/login.
 const logOutUser = () => {
 setIsLogoutOpen(true);
 };

 const confirmLogout = () => {
 setIsLogoutOpen(false);
 dispatch(thunkLogout());
 };


 return (
 <motion.aside
 id={sidebarId}
 ref={sidebarRef}
 className="office-sidebar"
 role={isDrawerOpen ? 'dialog' : undefined}
 aria-label={isDrawerOpen ? 'القائمة الرئيسية' : undefined}
 aria-modal={isDrawerOpen ? true : undefined}
 onKeyDown={handleDrawerKeyDown}
 initial={false}
 animate={isMobile ? { y: isDrawerOpen ? 0 :"-100%" } : { y: 0 }}
 onAnimationComplete={focusDrawer}
 transition={{ type:"tween", duration: 0.25, ease:"easeOut" }}
 style={isMobile ? { zIndex: 40 } : undefined}
 >
 <div className="logo">
 <img src="/images/logo.png" alt="Mohamy Smart Logo" loading="lazy" decoding="async" />
 {isMobile && (
 <button
 type="button"
 ref={closeButtonRef}
 onClick={() => setIsOpen(false)}
 className="mobile-close-btn"
 aria-label="إغلاق القائمة"
 >
 <HiX size={20} />
 </button>
 )}
 </div>
 <nav aria-label="القائمة الرئيسية">
 <ul>
 <li>
 <NavLink to='/'>
 <span>
 <IoGrid />
 </span>
 الصفحة الرئيسية
 </NavLink>
 </li>
 <li>
 <NavLink to='/cases'>
 <span>
 <GoLaw />
 </span>
 القضايا
 </NavLink>
 </li>
 <li>
 <NavLink to='/clients'>
 <span>
 <FaUsers />
 </span>
 الموكلين
 </NavLink>
 </li>
 <li>
 <NavLink to='/documents'>
 <span>
 <IoDocumentText />
 </span>
 المستندات
 </NavLink>
 </li>
 <li>
 <NavLink to='/legal-contracts'>
 <span>
 <FaFileSignature />
 </span>
 العقود القانونية
 </NavLink>
 </li>
 <li>
 <NavLink to='/legal-library'>
 <span>
 <FaBookOpen />
 </span>
 المكتبة القانونية
 </NavLink>
 </li>
 <li>
 <NavLink to='/agenda'>
 <span>
 <FaCalendarDays />
 </span>
 الأجندة
 </NavLink>
 </li>
 <li>
 <NavLink to='/chat'>
 <span>
 <BsChatTextFill />
 </span>
 المحادثة الذكية
 </NavLink>
 </li>
 {/* <li>
 <NavLink to='/aaaaaaaa'>
 <span>
 <IoNotifications />
 </span>
 الاشعارات
 </NavLink>
 </li> */}
 </ul>
 <ul className='settings'>
 <li>
 <NavLink to='/settings'>
 <span>
 <IoSettings />
 </span>
 الإعدادات
 </NavLink>
 </li>
 </ul>
 </nav>


 <div className="actions">
 {/* T038: button instead of NavLink — thunkLogout handles the redirect */}
 <button type="button" ref={logoutButtonRef} onClick={logOutUser} aria-label="تسجيل الخروج">
 <span>
 <LuLogOut />
 </span>
 تسجيل الخروج
 </button>
 </div>


 <ConfirmDialog
 isOpen={isLogoutOpen}
 onClose={() => setIsLogoutOpen(false)}
 onConfirm={confirmLogout}
 title="تسجيل الخروج"
 description="هل أنت متأكد من تسجيل الخروج؟"
 confirmText="تسجيل الخروج"
 cancelText="إلغاء"
 autoFocusCancel
 danger
 />
 </motion.aside>
 );
};

// Sidebar is independent of Layout's `theme` state — memoize to skip re-renders on theme toggle
export default memo(Sidebar);
