import { PointEstimate } from '@mohamy/shared-ui/pricing';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { History, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import HistoryDialog from './HistoryDialog';
import { OfficeButton } from '../../components/office/OfficeUI';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetAiPointBalance from '../../redux/subscription/thunk/thunkGetAiPointBalance';
import thunkGetLawyerPlan from '../../redux/subscription/thunk/thunkGetLawyerPlan';

const pointCosts = [
  ['قراءة دفعة صور أو PDF', 'نقطة واحدة'],
  ['قراءة نص Word', 'مجانية'],
  ['مراجعة اكتمال الوقائع', 'نقطة واحدة'],
  ['تشغيل مسار التحليل أو الصياغة', 'نقطة لكل خطوة توليد ناجحة، ولكل دفع يتم تحليله، ولإعادة التوليد'],
  ['المحادثة القانونية', 'أول ٥ ردود ناجحة مجانية، ثم نقطة لكل رد ناجح'],
  ['تجهيز بيانات القضية من النص', 'نقطة واحدة'],
];

export default function SubscriptionOverview({ plansUrl }: { plansUrl: string }) {
  const dispatch = useAppDispatch();
  const lawyerId = useAppSelector(state => state.auth.user?.profileId);
  const { aiPointBalance, aiPointBalanceLoading, lawyerPlan, lawyerPlanLoading } = useAppSelector(state => state.subscription);
  const [params, setParams] = useSearchParams();
  const [historyOpen, setHistoryOpen] = useState(false);
  const paymentsOpen = params.get('history') === 'payments';
  const togglePayments = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set('history', 'payments');
    else next.delete('history');
    setParams(next, { replace: true });
  };
  const renewal = Date.parse(lawyerPlan?.endDate ?? '');
  const renewalLabel = Number.isFinite(renewal)
    ? new Date(renewal).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric', timeZone:'Africa/Cairo' })
    : undefined;

  return (
    <div className="office-split subscription-overview">
      <div className="subscription-account">
        <section className="subscription-credit">
          <h2><Wallet size={22} aria-hidden/>الرصيد المتاح</h2>
          {aiPointBalance ? aiPointBalance.subscriptionActive ? <>
            <strong className="subscription-points" role="status">{aiPointBalance.available.toLocaleString('ar-EG')} نقطة</strong>
            {aiPointBalance.limit > 0 && <>
              <progress aria-label="النقاط المتبقية من الباقة" value={aiPointBalance.available} max={aiPointBalance.limit}/>
              <p>من إجمالي {aiPointBalance.limit.toLocaleString('ar-EG')} نقطة</p>
            </>}
            <dl>
              {Number.isFinite(aiPointBalance.used) && <div><dt>المستخدمة</dt><dd>{aiPointBalance.used.toLocaleString('ar-EG')}</dd></div>}
              {aiPointBalance.held > 0 && <div><dt>المحجوزة مؤقتًا</dt><dd>{aiPointBalance.held.toLocaleString('ar-EG')}</dd></div>}
            </dl>
          </> : <p role="status">لا توجد باقة ذكاء اصطناعي نشطة</p> : aiPointBalanceLoading === 'failed' ? (
            <OfficeButton secondary onClick={() => void dispatch(thunkGetAiPointBalance())}>إعادة التحقق من الرصيد</OfficeButton>
          ) : <OfficePlaceholder variant="line" label="جارٍ تحميل الرصيد…" />}
          <OfficeButton secondary icon={History} onClick={() => setHistoryOpen(true)}>عرض سجل الاستخدام</OfficeButton>
        </section>
        <section className="subscription-overview-section">
          <h2>الباقة الحالية</h2>
          <div className="subscription-plan-line">
            {lawyerPlanLoading === 'failed' ? (
              <button type="button" className="office-link" onClick={() => lawyerId && dispatch(thunkGetLawyerPlan({ lawyerId }))}>
                تعذّر تحميل الباقة · إعادة المحاولة
              </button>
            ) : (
              <div>
                <b>{lawyerPlanLoading !== 'succeeded' ? <OfficePlaceholder variant="line" label="تحميل الباقة" /> : lawyerPlan?.isActive ? lawyerPlan.planName : 'الباقات المتاحة'}</b>
                <small>{lawyerPlan?.isActive && renewalLabel ? 'تاريخ الانتهاء · ' + renewalLabel : 'تفاصيل الباقة والتجديد'}</small>
              </div>
            )}
            <Link className="office-secondary" to={plansUrl}>إدارة الاشتراك</Link>
          </div>
          <OfficeButton secondary icon={History} onClick={() => togglePayments(true)}>سجل المدفوعات</OfficeButton>
        </section>
      </div>
      <div className="office-panel">
        <section className="subscription-overview-section">
          <h2 id="points">استخدام النقاط</h2>
          <PointEstimate balance={aiPointBalance?.available}/>
          <table className="office-table subscription-costs">
            <thead><tr><th scope="col">العملية</th><th scope="col">التكلفة</th></tr></thead>
            <tbody>{pointCosts.map(([operation, cost]) => (
              <tr key={operation}><th scope="row">{operation}</th><td>{cost}</td></tr>
            ))}</tbody>
          </table>
        </section>
      </div>
      {paymentsOpen && <HistoryDialog kind="payments" onClose={() => togglePayments(false)} />}
      {historyOpen && <HistoryDialog kind="points" onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}
