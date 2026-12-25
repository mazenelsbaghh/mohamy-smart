import type { UserEngagementDto } from '../../../features/analytics/analyticsService';
import MetricGroup from './MetricGroup';

export default function UserEngagement({ data }: { data: UserEngagementDto }) {
  return <MetricGroup unit="activity" metrics={[
    { key: 'today', label: 'نشطوا اليوم', amount: data.dailyActiveUsers, definition: 'عملية واحدة على الأقل منذ منتصف الليل بتوقيت القاهرة.' },
    { key: 'active', label: 'نشطوا خلال 30 يومًا', amount: data.monthlyActiveUsers, definition: 'عملية واحدة على الأقل خلال آخر 30 يومًا بما فيها اليوم.' },
    { key: 'power', label: 'استخدام مكثّف', amount: data.powerUsersCount, definition: '20 عملية مسجّلة على الأقل خلال آخر 30 يومًا بما فيها اليوم.' },
    { key: 'quiet', label: 'دون نشاط مسجّل', amount: data.dormantUsers, definition: 'من لم تُسجّل لهم عمليات خلال آخر 30 يومًا، بمن فيهم من لم يبدؤوا بعد.' },
  ]} />;
}
