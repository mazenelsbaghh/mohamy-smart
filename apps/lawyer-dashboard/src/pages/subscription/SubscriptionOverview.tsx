import { History, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AiPointHistoryList } from '../../components/aiPoints';
import { OfficeButton } from '../../components/office/OfficeUI';
import FormModal from '../../components/ui/form/FormModal';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import type { AiPointTransaction } from '../../redux/aiJobs/aiPointTypes';
import thunkGetAiPointBalance from '../../redux/subscription/thunk/thunkGetAiPointBalance';
import thunkGetAiPointHistory from '../../redux/subscription/thunk/thunkGetAiPointHistory';
import thunkGetLawyerPlan from '../../redux/subscription/thunk/thunkGetLawyerPlan';

type HistoryState =
  | { status: 'pending' | 'failed' }
  | { status: 'succeeded'; items: AiPointTransaction[] };

const pointCosts = [
  ['قراءة دفعة صور أو PDF', 'نقطة واحدة'],
  ['قراءة نص Word', 'مجانية'],
  ['مراجعة اكتمال الوقائع', 'نقطة واحدة'],
  ['تشغيل مسار التحليل أو الصياغة', 'نقطة واحدة لكل تشغيل جديد تشمل كل مراحله'],
  ['المحادثة القانونية', 'أول ٥ ردود ناجحة مجانية، ثم نقطة لكل رد ناجح'],
  ['تجهيز بيانات القضية من النص', 'نقطة واحدة'],
];

function PointHistoryDialog({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<HistoryState>({ status: 'pending' });

  useEffect(() => {
    let active = true;
    const request = dispatch(thunkGetAiPointHistory());
    void request.unwrap().then(items => {
      if (active) setHistory({ status: 'succeeded', items });
    }).catch(() => {
      if (active) setHistory({ status: 'failed' });
    });
    return () => {
      active = false;
      request.abort();
    };
  }, [attempt, dispatch]);

  return (
    <FormModal isOpen onClose={onClose} appearance="office" title="سجل استخدام النقاط">
      <div className="subscription-history-body" dir="rtl">
        {history.status === 'pending' && <p role="status">جارٍ تحميل سجل الاستخدام…</p>}
        {history.status === 'failed' && <>
          <p role="alert">تعذّر تحميل سجل الاستخدام.</p>
          <OfficeButton secondary onClick={() => {
            setHistory({ status: 'pending' });
            setAttempt(value => value + 1);
          }}>إعادة المحاولة</OfficeButton>
        </>}
        {history.status === 'succeeded' && (history.items.length
          ? <AiPointHistoryList items={history.items} />
          : <p>لا توجد عمليات استخدام للنقاط حتى الآن.</p>)}
      </div>
    </FormModal>
  );
}

export default function SubscriptionOverview({ plansUrl }: { plansUrl: string }) {
  const dispatch = useAppDispatch();
  const lawyerId = useAppSelector(state => state.auth.user?.profileId);
  const { aiPointBalance, aiPointBalanceLoading, lawyerPlan, lawyerPlanLoading } = useAppSelector(state => state.subscription);
  const [historyOpen, setHistoryOpen] = useState(false);
  const renewal = Date.parse(lawyerPlan?.endDate ?? '');
  const renewalLabel = Number.isFinite(renewal)
    ? new Date(renewal).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' })
    : undefined;

  return (
    <div className="office-split subscription-overview">
      <aside className="subscription-account">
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
          </> : <p role="status">لا توجد باقة نشطة</p> : aiPointBalanceLoading === 'failed' ? (
            <OfficeButton secondary onClick={() => void dispatch(thunkGetAiPointBalance())}>إعادة التحقق من الرصيد</OfficeButton>
          ) : <p role="status">جارٍ تحميل الرصيد…</p>}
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
                <b>{lawyerPlanLoading !== 'succeeded' ? 'جارٍ تحميل الباقة…' : lawyerPlan?.isActive ? lawyerPlan.planName : 'الباقات المتاحة'}</b>
                <small>{lawyerPlan?.isActive && renewalLabel ? 'تاريخ التجديد · ' + renewalLabel : 'تفاصيل الباقة والتجديد'}</small>
              </div>
            )}
            <Link className="office-secondary" to={plansUrl}>إدارة الاشتراك</Link>
          </div>
        </section>
      </aside>
      <div className="office-panel">
        <section className="subscription-overview-section">
          <h2>استخدام النقاط</h2>
          <table className="office-table subscription-costs">
            <thead><tr><th scope="col">العملية</th><th scope="col">التكلفة</th></tr></thead>
            <tbody>{pointCosts.map(([operation, cost]) => (
              <tr key={operation}><th scope="row">{operation}</th><td>{cost}</td></tr>
            ))}</tbody>
          </table>
        </section>
      </div>
      {historyOpen && <PointHistoryDialog onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}
