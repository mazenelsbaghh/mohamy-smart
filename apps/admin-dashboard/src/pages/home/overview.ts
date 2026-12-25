import api from '../../APIs/api';

export const reasons = {
  payment: {
    label: 'دفعات للمراجعة', why: 'دفعة تنتظر المراجعة', date: 'تاريخ طلب الدفع',
    action: 'طابق مرجع الدفعة مع سجل التحصيل وتحقّق من حالة الباقة قبل طلب أي دفعة أخرى.',
  },
  expiry: {
    label: 'قرب انتهاء الاشتراك', why: 'الاشتراك ينتهي خلال 72 ساعة', date: 'نهاية الاشتراك',
    action: 'راجع أي دفعات معلقة أولًا، ثم ذكّر المكتب بموعد انتهاء الباقة وخيارات التجديد.',
  },
  trial: {
    label: 'تجارب دون قضية', why: 'مرّت 48 ساعة دون أول قضية', date: 'بداية التجربة',
    action: 'اسأل عن هدف التجربة واعرض المساعدة في إضافة أول قضية. قد يستخدم المحامي أدوات أخرى.',
  },
  quiet: {
    label: 'توقّف الاستخدام', why: 'لا نشاط مسجّل منذ 14 يومًا', date: 'نهاية الاشتراك',
    action: 'راجع طلبات الدعم السابقة واسأل عن أي عائق. النشاط يشمل عمليات المكتب المسجّلة والقضايا والذكاء الاصطناعي.',
  },
};
export type Reason = keyof typeof reasons;
export type FollowUp = {
  sourceId: string; userId: string; name: string; reason: Reason; detail: string; at: string; revision: number;
  history: { changedAt: string; admin: string; done: boolean }[];
};
export type Day = { day: string; collected: number; firstCases: number; firstPayments: number; reviewPayments: number };
export type Overview = { asOf: string; followUps: FollowUp[]; days: Day[] };

export async function getOverview(signal: AbortSignal): Promise<Overview> {
  const { data } = await api.get<{ data: Overview }>('/analytics/overview', { signal });
  if (!Array.isArray(data.data?.followUps) || data.data?.days?.length !== 60) throw new Error('Incomplete overview');
  return data.data;
}

export function setFollowUp({ sourceId, reason, revision }: FollowUp, done: boolean) {
  return api.post('/analytics/follow-up', { sourceId, reason, revision, done });
}

const cairo = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  timeZone: 'Africa/Cairo', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});
export const stamp = (iso: string) => cairo.format(new Date(iso));

export function groupByLawyer(items: FollowUp[]) {
  const groups = new Map<string, FollowUp[]>();
  for (const item of items) {
    const group = groups.get(item.userId);
    if (group) group.push(item);
    else groups.set(item.userId, [item]);
  }
  return Array.from(groups.values());
}
