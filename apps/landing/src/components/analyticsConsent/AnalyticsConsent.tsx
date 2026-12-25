'use client';

import Link from 'next/link';
import Script from 'next/script';
import { useState, useSyncExternalStore } from 'react';
import './AnalyticsConsent.css';

const STORAGE_KEY = 'analytics-consent';
type Choice = 'granted' | 'denied';

const readChoice = (): Choice | null => {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        return stored === 'granted' || stored === 'denied' ? stored : null;
    } catch {
        return null;
    }
};

const subscribe = (onChange: () => void) => {
    window.addEventListener('storage', onChange);
    return () => window.removeEventListener('storage', onChange);
};

/** Asks once, and loads the analytics scripts only after the visitor accepts. */
export default function AnalyticsConsent() {
    // The server cannot know the choice, so it renders neither the banner nor the scripts.
    const stored = useSyncExternalStore(subscribe, readChoice, () => 'denied' as const);
    const [chosen, setChosen] = useState<Choice | null>(null);
    const choice = chosen ?? stored;

    const choose = (next: Choice) => {
        try {
            localStorage.setItem(STORAGE_KEY, next);
        } catch { /* Without storage the choice lasts for this page only. */ }
        setChosen(next);
    };

    if (choice === 'denied') return null;
    if (choice === 'granted') return <AnalyticsScripts />;

    return (
        <section className="analytics-consent" aria-label="الموافقة على قياس الزيارات">
            <p>
                نستخدم Google Analytics وMicrosoft Clarity لقياس الزيارات وتحسين الموقع، ولا يعملان إلا بموافقتك.{' '}
                <Link href="/privacy-policy">سياسة الخصوصية</Link>
            </p>
            <div>
                <button type="button" onClick={() => choose('granted')}>موافق</button>
                <button type="button" onClick={() => choose('denied')}>رفض</button>
            </div>
        </section>
    );
}

/** Forgets the choice; reloading also stops scripts that are already running. */
export function AnalyticsConsentReset() {
    const reset = () => {
        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch { /* Nothing was stored. */ }
        window.location.reload();
    };
    return <button type="button" className="underline cursor-pointer" onClick={reset}>تغيير اختيار قياس الزيارات</button>;
}

function AnalyticsScripts() {
    return (
        <>
            <Script id="google-tag-manager" strategy="afterInteractive">
                {`
            (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
            new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
            j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
            'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
            })(window,document,'script','dataLayer','GTM-WBNZD2VV');
          `}
            </Script>
            <Script src="https://www.googletagmanager.com/gtag/js?id=G-9VPDK0NFCP" strategy="afterInteractive" />
            <Script id="google-analytics" strategy="afterInteractive">
                {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-9VPDK0NFCP');
          `}
            </Script>
            <Script id="microsoft-clarity" strategy="afterInteractive">
                {`
            (function(c,l,a,r,i,t,y){
                c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
                t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
                y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "wh5i9rud1u");
          `}
            </Script>
        </>
    );
}
