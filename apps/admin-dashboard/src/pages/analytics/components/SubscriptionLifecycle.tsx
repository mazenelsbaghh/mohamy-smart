import type { SubscriptionLifecycleDto } from '../../../features/analytics/analyticsService';
import MetricGroup from './MetricGroup';

export default function SubscriptionLifecycle({ data }: { data: SubscriptionLifecycleDto }) {
  return <MetricGroup unit="people" metrics={[
    { key: 'new', label: 'أول دفع', amount: data.totalNewSubscribers, definition: 'أول طلب دفع ناجح بقيمة موجبة لكل محامٍ. التجربة المجانية خارج الحساب.' },
    { key: 'repeat', label: 'تجديد الباقة', amount: data.renewals, definition: 'دفع ناجح لنفس الباقة المدفوعة السابقة، مرة واحدة لكل محامٍ خلال الفترة.' },
    { key: 'upgrade', label: 'ترقية', amount: data.upgrades, definition: 'انتقال بين باقتين مدفوعتين إلى قيمة شهرية أعلى بنفس العملة، مع قسمة قيمة السنة على 12.' },
    { key: 'expired', label: 'انتهاء دون تجديد', amount: data.oneMonthChurners, definition: 'انتهت آخر تغطية لباقة مدفوعة خلال الفترة ولم تُسجّل تغطية لاحقة. لا يعني ذلك طلب الإلغاء.' },
    { key: 'refund', label: 'استرداد', amount: data.refunds, definition: 'محامون لهم عملية أُنشئت خلال الفترة وحالتها الحالية مستردّة.' },
  ]} />;
}
