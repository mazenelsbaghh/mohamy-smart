'use client';

import './HeroSection.css';
import Image from 'next/image';
import { useRef } from 'react';
import { IoArrowBackOutline, IoCloseOutline, IoExpandOutline } from 'react-icons/io5';
import dashboard from '../../../public/images/office-dark.png';

const dashboardUrl = process.env.NEXT_PUBLIC_DASHBOARD_URL || 'https://localhost:5078';
const description = 'مثال من مكتب المحامي يعرض مواعيد اليوم وآخر القضايا ببيانات تجريبية';

export default function HeroSection() {
    const preview = useRef<HTMLDialogElement>(null);
    return (
        <section id="hero-section" className="hero-section" aria-labelledby="hero-title">
            <div className="hero-layout">
                <div className="hero-copy">
                    <div className="hero-brand">محامي سمارت</div>
                    <h1 id="hero-title"><span>مكتبك وقضاياك</span> في مكان واحد</h1>
                    <p>تابع جلساتك وأتعابك، وراجع وقائع القضية من مستنداتك، وجهّز مسودة دفاعك بمساعدة الذكاء الاصطناعي.</p>
                    <div className="hero-actions">
                        <a href={dashboardUrl + '/auth/sign-up'} className="main-btn">
                            إنشاء حساب <IoArrowBackOutline aria-hidden />
                        </a>
                        <a href={dashboardUrl + '/auth/login'} className="hero-login">
                            تسجيل الدخول
                        </a>
                    </div>
                </div>
                <button type="button" className="hero-preview" aria-label="تكبير صورة مكتب المحامي"
                    aria-haspopup="dialog" onClick={() => preview.current?.showModal()}>
                    <Image src={dashboard} alt={description} priority />
                    <span><IoExpandOutline size={22} aria-hidden /></span>
                </button>
            </div>
            <dialog ref={preview} aria-label="معاينة مكتب المحامي" className="hero-zoom"
                onClick={event => { if (event.target === event.currentTarget) preview.current?.close(); }}>
                <button type="button" onClick={() => preview.current?.close()} aria-label="إغلاق المعاينة"><IoCloseOutline size={30} /></button>
                <div><Image src={dashboard} alt={description} /></div>
            </dialog>
        </section>
    );
}
