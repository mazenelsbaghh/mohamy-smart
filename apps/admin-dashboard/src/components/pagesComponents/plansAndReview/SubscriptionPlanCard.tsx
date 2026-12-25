import './plansAndReview.css';
import { OfficeButton } from '@mohamy/shared-ui/office';
import { Archive, ArchiveRestore, Pencil } from 'lucide-react';

type TSubscriptionPlanCard = {
  plan: {
  priceChangeDay?: string | null;
  nextPrice?: number | null;
  nextYearlyPrice?: number | null;
  activeSubscribers?:number;
  id: number,
  name: string,
  price: number,
  yearlyPrice?: number | null,
  yearlyDurationDays: number,
  duration: string,
  product?: string; aiRequestsLimit: number,
  features: string[],
  isActive?: boolean,
  };
  onEdit?: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
}

const SubscriptionPlanCard = ({ plan, onEdit, onArchive, onRestore }: TSubscriptionPlanCard) => {
  return (
    <article className="office-panel plan-card">
      <div>
        <h2>{plan.name}</h2>
        {!plan.isActive && <strong>مؤرشفة</strong>}
        {['الباقة التجريبية', 'Free Trial'].includes(plan.name) && <span>تجريبية</span>}
      </div>
      <p><b>{plan.price} ج.م</b> لمدة {plan.duration}</p>
      {!!plan.yearlyPrice && <p><b>{plan.yearlyPrice} ج.م</b> لمدة {plan.yearlyDurationDays} يوم</p>}
      <p className="plan-access">{plan.product === 'Office' ? 'إدارة المكتب فقط' : plan.aiRequestsLimit + ' نقطة ذكاء اصطناعي · إدارة المكتب مشمولة'}</p>
      {plan.activeSubscribers != null && <p>المشتركون حاليًا · {plan.activeSubscribers.toLocaleString('ar-EG')}</p>}
      {plan.priceChangeDay && <p>بدءًا من <bdi>{plan.priceChangeDay}</bdi>{plan.nextPrice && ' · الأساسي '+plan.nextPrice+' ج.م'}{plan.nextYearlyPrice && ' · السنوي '+plan.nextYearlyPrice+' ج.م'}</p>}
      <ul>{plan.features.filter(Boolean).map((feature, idx) => <li key={idx}>{feature}</li>)}</ul>
      <div className="plan-actions">
        <OfficeButton secondary icon={Pencil} onClick={onEdit}>تعديل الخطة</OfficeButton>
        {plan.isActive && onArchive && <OfficeButton secondary danger icon={Archive} onClick={onArchive}>أرشفة الخطة</OfficeButton>}
        {!plan.isActive && onRestore && <OfficeButton secondary icon={ArchiveRestore} onClick={onRestore}>استعادة الخطة</OfficeButton>}
      </div>
    </article>
  );
};

export default SubscriptionPlanCard;
