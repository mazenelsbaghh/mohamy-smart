import { benefits } from '@mohamy/shared-ui/pricing';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useOfficeData } from '../../hooks/useOfficeData';
import { isCurrentOffer } from './currentOffer';
import { OfficeHeader } from '../../components/office/OfficeUI';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import { useEffect, useState, useCallback, useMemo } from'react';
import { useAppDispatch, useAppSelector } from'../../hooks/reduxHooks';
import thunkGetSubscriptionPlans from'../../redux/subscription/thunk/thunkGetSubscriptionPlans';
import thunkGetLawyerPlan from'../../redux/subscription/thunk/thunkGetLawyerPlan';
import thunkAddSubscriptionPlan from'../../redux/subscription/thunk/thunkAddSubscriptionPlan';

import SubscriptionOverview from './SubscriptionOverview';
import PaymentReturn from './PaymentReturn';
import thunkGetAiPointBalance from '../../redux/subscription/thunk/thunkGetAiPointBalance';
import { sileo } from"sileo";
import'./Subscription.css';
import PaymentModal from'../../components/payment/PaymentModal';
import { OfficeButton } from '../../components/office/OfficeUI';

function planCycle(plan: { hasYearlyOption?: boolean; yearlyPrice?: number | null }, requested: string | null): 'yearly' | 'monthly' {
  return requested === 'yearly' && plan.hasYearlyOption && (plan.yearlyPrice ?? 0) > 0
    ? 'yearly' : 'monthly';
}

const Subscription = () => {
 const dispatch = useAppDispatch();
  usePageTitle('الاشتراك');
 const { plans, lawyerPlan, paymentLoading, lawyerPlanLoading, plansLoading } = useAppSelector(s => s.subscription);
 const { user } = useAppSelector(s => s.auth);


 const [params, setParams] = useSearchParams();
 const { hash } = useLocation();
 const showPlans = params.get('view') === 'plans' || params.has('plan') || hash === '#office-plans';
 const plansParams = new URLSearchParams(params);
 plansParams.set('view', 'plans');
 const overviewParams = new URLSearchParams(params);
 ['view', 'plan', 'cycle'].forEach(key => overviewParams.delete(key));
 const overviewUrl = '/subscription' + (overviewParams.size ? '?' + overviewParams.toString() : '');
 const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>(() => params.get('cycle') === 'yearly' ? 'yearly' : 'monthly');
 const [checkingPlan, setCheckingPlan] = useState<number | null>(null);

 const [requestedFor, setRequestedFor] = useState<string>();
 const verified = !!user?.profileId && requestedFor === user.profileId && lawyerPlanLoading === 'succeeded' && plansLoading === 'succeeded';
 const [revision, refresh] = useState(0);
 useEffect(() => {
   const update = () => refresh(n => n + 1);
   window.addEventListener('office-subscription',update);
   return () => window.removeEventListener('office-subscription',update);
 }, []);
 const status = useOfficeData<{required:boolean; included:boolean; officeUntil?:string; aiUntil?:string;plan?:string}>('access',revision)?.data;
 const activePlan = lawyerPlan?.isActive ? lawyerPlan : undefined;
 const [paymentModalOpen, setPaymentModalOpen] = useState(false);
 const [selectedPlanIdForPayment, setSelectedPlanIdForPayment] = useState<number | null>(null);

 const openPaymentModal = useCallback((planId: number) => {
   setSelectedPlanIdForPayment(planId);
   setPaymentModalOpen(true);
 }, []);

 const closePaymentModal = useCallback(() => {
   setPaymentModalOpen(false);
   setSelectedPlanIdForPayment(null);
 }, []);

  const filteredPlans = useMemo(() => {
    return plans.filter(p => (p.product !== 'Office' || (status?.required && !status.included && !activePlan)) && p.name !== 'الباقة التجريبية' && p.name !== 'Free Trial');
  }, [plans, status, activePlan]);

 useEffect(() => {
   const plan = filteredPlans.find(item => String(item.id) === params.get('plan'));
   if (!plan || !verified) return;
   if (params.get('cycle') === 'yearly' && planCycle(plan, 'yearly') !== 'yearly') return;
   if (isCurrentOffer(activePlan, plan, params.get('cycle') === 'yearly')) return;
   setBillingCycle(planCycle(plan, params.get('cycle')));
   openPaymentModal(plan.id);
   const next = new URLSearchParams(params);
   next.delete('plan');
   next.delete('cycle');
   next.set('view', 'plans');
   setParams(next, { replace: true });
 }, [params, setParams, filteredPlans, openPaymentModal, activePlan, verified]);

 const selectedPlanDetails = useMemo(() => {
   if (!selectedPlanIdForPayment) return null;
   const p = filteredPlans.find(plan => plan.id === selectedPlanIdForPayment);
   if (!verified || !p || isCurrentOffer(activePlan, p, billingCycle === 'yearly')) return null;
   const cycle = planCycle(p, billingCycle);
   const days = cycle === 'yearly' ? p.yearlyDurationDays ?? 365 : p.durationDays;
   if (days <= 0 || cycle !== billingCycle) return null;
   return { days, name: p.name, price: cycle === 'yearly' ? p.yearlyPrice! : p.price, cycle };
 }, [selectedPlanIdForPayment, filteredPlans, billingCycle, activePlan, verified]);

 useEffect(() => {
 dispatch(thunkGetSubscriptionPlans());
 setRequestedFor(user?.profileId);
 if (user?.profileId) {
 dispatch(thunkGetLawyerPlan({ lawyerId: user.profileId }));
 }
 }, [dispatch, user?.profileId]);

  const handleConfirmSubscription = useCallback(async (method: 'wallet' | 'card') => {
  if (selectedPlanIdForPayment === null || !selectedPlanDetails) return;
  const planId = selectedPlanIdForPayment;
  setCheckingPlan(planId);
  try {
  const res = await dispatch(thunkAddSubscriptionPlan({ planId, paymentMethod: method, expectedPrice:selectedPlanDetails.price, expectedDays:selectedPlanDetails.days, billingCycle: selectedPlanDetails.cycle })).unwrap();
  closePaymentModal();
  
  if (res.paymentUrl?.trim()) {
      const gateway = new URL(res.paymentUrl);
      if (gateway.protocol !== 'https:') throw new Error('رابط الدفع غير صالح');
      window.location.assign(gateway.href);
  } else {
      const active = user?.profileId && await dispatch(thunkGetLawyerPlan({ lawyerId: user.profileId })).unwrap();
      const selected = filteredPlans.find(plan => plan.id === planId);
      if (res.status === 'Success' && active?.isActive && selected && isCurrentOffer(active, selected, selectedPlanDetails.cycle === 'yearly')) {
          void dispatch(thunkGetAiPointBalance());
          sileo.success({ title: 'تم تفعيل باقة ' + selected.name });
      } else sileo.info({ title: 'الطلب قيد التحقق. راجع حالة الاشتراك.' });
  }
  } catch (err: unknown) {
  closePaymentModal();
  void dispatch(thunkGetSubscriptionPlans());
  sileo.error({ title: (typeof err === 'string' ? err : undefined) || 'تعذّر تنفيذ العملية. أعد المحاولة.' });
  } finally {
  setCheckingPlan(null);
  }
  }, [dispatch, selectedPlanDetails, selectedPlanIdForPayment, closePaymentModal, user?.profileId, filteredPlans]);



  const hasApiPlans = useMemo(() => filteredPlans.length > 0, [filteredPlans.length]);

  const anyPlanHasYearly = useMemo(() => filteredPlans.some(p => planCycle(p, 'yearly') === 'yearly'), [filteredPlans]);

 return (
 <section className="subscription-page office-reference-frame" dir="rtl">
 <Container>
 <OfficeHeader title={showPlans ? 'إدارة الاشتراك' : 'الاشتراك والنقاط'} trail="الحساب والدخول"
   action={showPlans && <Link className="office-secondary" to={overviewUrl}>العودة للاشتراك والنقاط</Link>} />
 <PaymentReturn />
 {status && <section className="office-panel mb-5">
   <h2 className="text-xl font-bold">إدارة المكتب</h2>
   {status.included && <p>مشمولة تلقائيًا في باقة الذكاء الاصطناعي حتى {new Date(status.aiUntil!).toLocaleDateString('ar-EG')}، بدون خصم نقاط.</p>}
   {status.officeUntil && <p>{status.plan} · اشتراك المكتب المستقل ساري حتى {new Date(status.officeUntil).toLocaleDateString('ar-EG')}.</p>}
   {!status.required ? <p>إدارة المكتب متاحة للجميع حاليًا.</p> : !status.included && !status.officeUntil && <p>اختر إدارة المكتب وحدها أو أي باقة ذكاء اصطناعي تشملها.</p>}
   <Link className="office-link" to="/office">فتح يوم المكتب ←</Link>
 </section>}
 {!showPlans ? (
   <SubscriptionOverview plansUrl={'/subscription?' + plansParams.toString()} />
 ) : (
 <div id="office-plans">
 {lawyerPlanLoading === 'failed' && <p role="alert" className="mb-5">تعذّر التحقق من باقتك الحالية. <OfficeButton secondary onClick={() => user?.profileId && dispatch(thunkGetLawyerPlan({lawyerId:user.profileId}))}>إعادة التحقق</OfficeButton></p>}
 {verified && params.get('cycle') === 'yearly' && !filteredPlans.some(plan => String(plan.id) === params.get('plan') && planCycle(plan, 'yearly') === 'yearly') &&
   <p role="alert">المدة السنوية المختارة غير متاحة. راجع المدة والسعر قبل الاختيار.</p>}
 {activePlan && verified && <p className="mb-4">باقتك الحالية {activePlan.planName}. يمكنك اختيار مدة مختلفة أو باقة أخرى الآن، وتجديد نفس المدة بعد الانتهاء.</p>}
 {filteredPlans.some(p => p.product !== 'Office') && <p className="mb-4">كل الأدوات الذكية تستخدم نفس الرصيد طوال مدة الباقة. إدارة المكتب لا تستهلك نقاطًا. <Link className="office-link" to="/subscription#points">احسب تكلفة المسار</Link></p>}
 {anyPlanHasYearly && <div className="flex gap-3 mb-5">
   <OfficeButton secondary={billingCycle !== 'monthly'} aria-pressed={billingCycle === 'monthly'} onClick={() => setBillingCycle('monthly')}>المدة الأساسية</OfficeButton>
   <OfficeButton secondary={billingCycle !== 'yearly'} aria-pressed={billingCycle === 'yearly'} onClick={() => setBillingCycle('yearly')}>سنوي</OfficeButton>
 </div>}
 {plansLoading === 'failed' ? <OfficeButton secondary onClick={() => dispatch(thunkGetSubscriptionPlans())}>تعذّر تحميل الباقات · إعادة المحاولة</OfficeButton>
 : plansLoading !== 'succeeded' ? <OfficePlaceholder variant="cards" label="جارٍ تحميل الباقات…" />
 : !hasApiPlans ? <p>لا توجد باقات متاحة حاليًا</p>
 : <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
   {filteredPlans.map(plan => {
     const yearly = billingCycle === 'yearly' && anyPlanHasYearly;
     const current = isCurrentOffer(activePlan, plan, yearly);
     const unavailable = yearly && planCycle(plan, 'yearly') !== 'yearly';
     const days = yearly ? plan.yearlyDurationDays ?? 365 : plan.durationDays;
     return <article key={plan.id} className="office-panel flex flex-col gap-4">
       <h2 className="text-xl font-bold">{plan.name}</h2>
       {unavailable ? <p>غير متاحة سنويًا</p> : <p className="text-xl"><bdi>{yearly ? plan.yearlyPrice : plan.price}</bdi> ج.م لمدة <bdi>{days}</bdi> يوم</p>}
       <p>{plan.product === 'Office' ? 'إدارة المكتب فقط · بدون نقاط' : plan.aiRequestsLimit + ' نقطة ذكاء اصطناعي · إدارة المكتب مشمولة'}</p>
       <ul className="list-disc ps-5 flex-1">{benefits(plan.features).map((feature,index) => <li key={index}>{feature}</li>)}</ul>
       <OfficeButton disabled={!verified || current || unavailable || !(days > 0) || paymentLoading === 'pending'}
         onClick={() => {if (!anyPlanHasYearly) setBillingCycle('monthly'); openPaymentModal(plan.id);}}>
         {current ? 'باقتك الحالية' : plan.product === 'Office' && status?.officeUntil ? 'تمديد اشتراك المكتب' : 'اشترك الآن'}
       </OfficeButton>
     </article>;
   })}
 </div>}
 </div>
 )}
 </Container>

 {selectedPlanDetails && (
   <PaymentModal
     isOpen={paymentModalOpen}
     onClose={closePaymentModal}
     planName={selectedPlanDetails.name}
     planPrice={selectedPlanDetails.price}
     days={selectedPlanDetails.days}
     replacing={activePlan}
     key={[selectedPlanIdForPayment, selectedPlanDetails.price, selectedPlanDetails.days, activePlan?.endDate].join('-')}
     onConfirm={handleConfirmSubscription}
     loading={checkingPlan !== null}
   />
 )}
 </section>
 );
};

export default Subscription;
