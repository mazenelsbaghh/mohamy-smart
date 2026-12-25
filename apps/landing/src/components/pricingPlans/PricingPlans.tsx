'use client';

import { benefits, PointEstimate } from '@mohamy/shared-ui/pricing';
import { useEffect, useState } from 'react';
import './PricingPlans.css';
import Container from '../ui/Container';
import HeadTitle from '../headTitle/HeadTitle';
import { GoCheckCircle } from "react-icons/go";
import { apiClient } from '../../lib/api';

type TPlan = {
    id: number;
    name: string;
    features: string;
    price: number;
    product?: string; aiRequestsLimit: number;
    durationDays: number;
    isPopular: boolean;
    yearlyPrice?: number | null;
    yearlyDurationDays?: number | null;
    hasYearlyOption?: boolean;
};

const PricingPlans = () => {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [plans, setPlans] = useState<TPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

    useEffect(() => {
        let current = true;
        setFailed(false); setLoading(true);
        const fetchPlans = async () => {
            try {
                const res = await apiClient.get<{ data: TPlan[] }>('/Subscription/landing');
                const items = res.data?.data;
                if (!Array.isArray(items) || !items.every(plan => plan && typeof plan.name === 'string' &&
                    typeof plan.price === 'number' && typeof plan.durationDays === 'number' &&
                    (plan.features == null || typeof plan.features === 'string'))) {
                    throw new Error('Invalid subscription list');
                }
                if (current) setPlans(items);
            } catch {
                // fallback: no plans shown
                if (current) { setPlans([]); setFailed(true); }
            } finally {
                if (current) setLoading(false);
            }
        };
        fetchPlans();
        return () => { current = false; };
    }, [attempt]);

    const dashboardUrl = process.env.NEXT_PUBLIC_DASHBOARD_URL || 'https://localhost:5078';
    const anyPlanHasYearly = plans.some(p => p.hasYearlyOption && p.yearlyPrice != null && p.yearlyPrice > 0);

    const description = plans.some(p => p.product === 'Office')
        ? 'إدارة المكتب متاحة منفردة، ومشمولة في كل باقة ذكاء اصطناعي بدون خصم نقاط.'
        : 'إدارة المكتب مشمولة في كل باقة ذكاء اصطناعي بدون خصم نقاط.';
    if (loading) {
        return (
            <section id='pricing-plans' className='pricing-plans py-20'>
                <Container>
                    <HeadTitle
                        title='خطط الأسعار'
                        desc={description}
                        position='center'
                    />
                    <div className="flex flex-wrap mt-12 justify-center" role="status">
                        <span className="sr-only">تحميل الباقات</span>
                        {[1, 2, 3].map(i => (
                            <div key={i} className="w-full md:w-6/12 lg:w-4/12 plan">
                                <div className="plan-card plan-placeholder motion-safe:animate-pulse" aria-hidden="true">
                                    <span /><span /><span /><span /><span /><span />
                                </div>
                            </div>
                        ))}
                    </div>
                </Container>
            </section>
        );
    }

    if (!plans.length) return <section id="pricing-plans" className="pricing-plans py-12 text-center"><h2>خطط الأسعار</h2>
      <p>{failed ? 'تعذّر تحميل الباقات.' : 'لا توجد باقات متاحة حاليًا.'}</p><button onClick={() => setAttempt(value => value + 1)}>إعادة المحاولة</button></section>;

    return (
        <section id='pricing-plans' className='pricing-plans py-20'>
            <Container>
                <HeadTitle
                    title='خطط الأسعار'
                    desc={description}
                    position='center'
                />
                <div className="flex flex-wrap mt-12 justify-center">
                    {anyPlanHasYearly && (
                        <div className="w-full flex justify-center mb-8">
                            <div className="flex items-center p-1.5 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/10 shadow-sm">
                                <button
                                    type="button"
                                    className={`px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${billingCycle === 'monthly' ? 'bg-[var(--main-color)] text-black shadow-md' : 'text-[var(--white-color)] hover:text-white'}`}
                                    aria-pressed={billingCycle === 'monthly'} onClick={() => setBillingCycle('monthly')}
                                >
                                    المدة الأساسية
                                </button>
                                <button
                                    type="button"
                                    className={`px-4 py-2.5 rounded-xl text-sm font-bold transition-all ${billingCycle === 'yearly' ? 'bg-[var(--main-color)] text-black shadow-md' : 'text-[var(--white-color)] hover:text-white'}`}
                                    aria-pressed={billingCycle === 'yearly'} onClick={() => setBillingCycle('yearly')}
                                >
                                    سنوي
                                </button>
                            </div>
                        </div>
                    )}
                    {plans.some(p => p.product !== 'Office' && (billingCycle !== 'yearly' || p.hasYearlyOption && Number(p.yearlyPrice)>0)) &&
                      <div className="pricing-guide">
                        <p>كل الأدوات الذكية تسحب من رصيد واحد طوال مدة الاشتراك. جرّب الحاسبة قبل اختيار الباقة.</p>
                        <PointEstimate/>
                      </div>}
                    {plans.map((plan) => {
                        const featuresList = benefits(plan.features);
                        const isYearly = billingCycle === 'yearly' && plan.hasYearlyOption && plan.yearlyPrice != null && plan.yearlyPrice > 0;
                        const displayPrice = isYearly ? plan.yearlyPrice! : plan.price;
                        const days = isYearly ? plan.yearlyDurationDays ?? 365 : plan.durationDays;
                        const displayLabel = 'ج.م لمدة ' + days + ' يوم';
                        const annualEquivalent = plan.price * (plan.yearlyDurationDays ?? 365) / plan.durationDays;
                        const yearlySavingsPercent = plan.yearlyPrice && annualEquivalent > 0
                            ? Math.floor(100 * (1 - plan.yearlyPrice / annualEquivalent)) : 0;
                        if (billingCycle === 'yearly' && !isYearly) return null;

                        return (
                            <div key={plan.id} className="w-full md:w-6/12 lg:w-4/12 plan">
                                <div className={`plan-card ${plan.isPopular ? 'popular' : ''}`}>
                                    {plan.isPopular && (
                                        <span className="popular-badge" aria-label="الأكثر شعبية">الأكثر شعبية</span>
                                    )}
                                    <div className="head">
                                        <h3>{displayPrice} <sub> {displayLabel}</sub></h3>
                                        {!isYearly && plan.hasYearlyOption && plan.yearlyPrice != null && plan.yearlyPrice > 0 && (
                                            <span className="text-sm block mt-1">أو {plan.yearlyPrice} ج.م / {plan.yearlyDurationDays ?? 365} يوم {yearlySavingsPercent > 0 && <span className="font-bold">وفّر {yearlySavingsPercent}%</span>}</span>
                                        )}
                                        <span>{plan.name}</span>
                                    </div>
                                    <a
                                        href={`${dashboardUrl}/auth/sign-up?plan=${plan.id}&cycle=${isYearly ? 'yearly' : 'monthly'}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="plan-btn"
                                    >
                                        اختر الخطة
                                    </a>
                                    <ul>
                                        <li>
                                            <GoCheckCircle aria-hidden="true" />
                                            {plan.product === 'Office' ? 'إدارة المكتب فقط' : plan.aiRequestsLimit + ' نقطة ذكاء اصطناعي · إدارة المكتب مشمولة'}
                                        </li>
                                        <li><GoCheckCircle aria-hidden="true" />القضايا والموكلون والأجندة</li>
                                        <li><GoCheckCircle aria-hidden="true" />الأتعاب والتحصيل ومتابعة الأصول</li>
                                        {featuresList.map((feature, idx) => (
                                            <li key={idx}>
                                                <GoCheckCircle aria-hidden="true" />
                                                {feature}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        );
                    })}
                </div>
            </Container>
        </section>
    )
}

export default PricingPlans