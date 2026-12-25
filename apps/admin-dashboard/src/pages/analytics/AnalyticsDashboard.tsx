import SalesReport from './SalesReport';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { OfficeHeading } from '@mohamy/shared-ui/office';
import { useAppDispatch, useAppSelector } from '../../redux/hooks';
import { fetchFinancialMetrics, fetchSubscriptionMetrics, fetchEngagementMetrics, fetchCohortMetrics } from '../../features/analytics/analyticsSlice';
import MetricGroup from './components/MetricGroup';
import SubscriptionLifecycle from './components/SubscriptionLifecycle';
import UserEngagement from './components/UserEngagement';
import CohortRetentionTable from './components/CohortRetentionTable';
import '../home/Home.css';
import './Analytics.css';

type ReportProps = { title: string; description: string; failed?: boolean; loading: boolean; retry: () => void; children: ReactNode };
function Report({ title, description, failed, loading, retry, children }: ReportProps) {
  return <section className="report-group">
    <h2>{title}</h2><p>{description}</p>
    {failed ? <p role="alert">تعذّر تحميل {title}. <button className="admin-link" onClick={retry}>إعادة المحاولة</button></p>
      : loading ? <OfficePlaceholder label="جارٍ التحميل…" /> : children || <p>لا توجد بيانات متاحة.</p>}
  </section>;
}

export default function AnalyticsDashboard() {
  const dispatch = useAppDispatch();
  const { financialMetrics: finance, subscriptionMetrics, engagementMetrics, cohortMetrics, errors,
    isLoadingFinancial, isLoadingSubscription, isLoadingEngagement, isLoadingCohort } = useAppSelector(state => state.analytics);

  useEffect(() => {
    dispatch(fetchFinancialMetrics());
    dispatch(fetchSubscriptionMetrics());
    dispatch(fetchEngagementMetrics());
    dispatch(fetchCohortMetrics());
  }, [dispatch]);

  return <section className="admin-office">
    <OfficeHeading title="تحليل الأداء" trail={<Link to="/">متابعة اليوم</Link>}
      action={<Link to="/ai-usage" className="office-secondary">تفاصيل تكلفة الذكاء الاصطناعي</Link>} />
    <SalesReport/>
    <Report title="الإيرادات والاستردادات" description="اضغط على أي رقم لعرض المحامين وقيمة كل حساب بالجنيه المصري."
      failed={errors.financial} loading={isLoadingFinancial} retry={() => dispatch(fetchFinancialMetrics())}>
      {finance && <MetricGroup unit="money" metrics={[
        { key: 'revenue', label: 'دفعات ناجحة منذ البداية', amount: finance.totalRevenue, definition: 'إجمالي الدفعات التي حالتها الحالية ناجحة. الدفعات المستردّة مستبعدة.' },
        { key: 'monthly', label: 'القيمة الشهرية التقديرية حاليًا', amount: finance.monthlyRecurringRevenue, definition: 'قيمة الباقات المدفوعة السارية بأسعارها الحالية، مع توزيع السعر السنوي على 12 شهرًا بحسب مدة التغطية. قد تختلف عن الفواتير التاريخية.' },
        { key: 'refunded', label: 'مستردّ منذ البداية', amount: finance.totalRefunds, definition: 'الدفعات التي حالتها الحالية مستردّة، ولا تخصمها مرة أخرى من الدفعات الناجحة.' },
      ]} />}
    </Report>
    <Link className="admin-link" to="/subscriptions/subscription-reports">سجل عمليات الاشتراك والتحصيل</Link>
    <Report title="حركة الاشتراكات" description="عدد المحامين خلال آخر 30 يومًا مكتملًا بتوقيت القاهرة. الدفع حسب تاريخ إنشاء الطلب، وقد يظهر المحامي في أكثر من فئة."
      failed={errors.subscription} loading={isLoadingSubscription} retry={() => dispatch(fetchSubscriptionMetrics())}>
      {subscriptionMetrics && <SubscriptionLifecycle data={subscriptionMetrics} />}
    </Report>
    <Report title="استخدام أدوات المكتب" description="نحسب إنشاء القضايا وعمليات المكتب المسجّلة واستخدام الذكاء الاصطناعي. الدفع وتفعيل الحساب لا يُحسبان نشاطًا."
      failed={errors.engagement} loading={isLoadingEngagement} retry={() => dispatch(fetchEngagementMetrics())}>
      {engagementMetrics && <UserEngagement data={engagementMetrics} />}
    </Report>
    <Report title="من التسجيل إلى الدفع والعودة" description="افتح شهر التسجيل لمراجعة أول 30 يومًا ونسبة من عادوا لاستخدام الأدوات في كل شهر لاحق. الشرطة تعني أن فترة القياس لم تكتمل."
      failed={errors.cohort} loading={isLoadingCohort} retry={() => dispatch(fetchCohortMetrics())}>
      {cohortMetrics && <CohortRetentionTable data={cohortMetrics} />}
    </Report>
  </section>;
}
