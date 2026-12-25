'use client'
import Image from 'next/image';
import './Header.css';
import { useEffect, useRef, useState } from 'react';
import MenuButton from '../ui/menuButton/MenuButton';
import { IoArrowBackOutline } from "react-icons/io5";
import logo from '../../../public/images/logo.png'


const Header = () => {
    const [openNav, setOpenNav] = useState<boolean>(false);
    const closeMenu = () => setOpenNav(false);
    const menu = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!openNav) return;
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            setOpenNav(false);
            menu.current?.querySelector('button')?.focus();
        };
        document.addEventListener('keydown', closeOnEscape);
        return () => document.removeEventListener('keydown', closeOnEscape);
    }, [openNav]);

    return (
        <header className={`site-header ${openNav ? 'show-arrow' : ''}`}>
            <a href="#hero-section" className="logo" onClick={closeMenu}>
                <Image src={logo} alt="" priority />
                <span>محامي سمارت</span>
            </a>

            <nav className={`${openNav && 'open-nav'}`}>
                <ul>
                    <li>
                        <a onClick={closeMenu} href="#hero-section">الصفحة الرئيسية</a>
                    </li>
                    <li>
                        <a onClick={closeMenu} href="#features-section">المميزات</a>
                    </li>
                    <li>
                        <a onClick={closeMenu} href="/about">من نحن</a>
                    </li>

                    <li>
                        <a onClick={closeMenu} href="#how-to-use-section">طريقة الاستخدام</a>
                    </li>
                    <li>
                        <a onClick={closeMenu} href="#pricing-plans">الباقات</a>
                    </li>
                    <li>
                        <a onClick={closeMenu} href="#contact-section">تواصل معنا</a>
                    </li>
                </ul>
            </nav>

            <div className='flex items-center gap-3'>
                <div ref={menu} className="menu-button-box">
                    <MenuButton openNav={openNav} setOpenNav={setOpenNav} />
                </div>

                <a onClick={closeMenu} href={`${process.env.NEXT_PUBLIC_DASHBOARD_URL || 'https://localhost:5078'}/auth/login`} className='login-btn'>
                    تسجيل الدخول
                </a>

                <a onClick={closeMenu} href={`${process.env.NEXT_PUBLIC_DASHBOARD_URL || 'https://localhost:5078'}/auth/sign-up`} className='main-btn'>
                    إنشاء حساب
                    <IoArrowBackOutline aria-hidden="true" />
                </a>
            </div>
        </header>
    );
};

export default Header;