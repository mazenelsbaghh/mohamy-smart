import { useId, useState } from 'react';
import { CreditCard, Wallet } from 'lucide-react';
import { OfficeButton } from '../office/OfficeUI';
import FormModal from '../ui/form/FormModal';

const paymentMethods = [
  { value: 'wallet', label: 'محفظة إلكترونية', description: 'كل المحافظ المدعومة', icon: Wallet },
  { value: 'card', label: 'بطاقة ائتمان', description: 'Visa / Mastercard', icon: CreditCard },
] as const;

type PaymentMethod = typeof paymentMethods[number]['value'];

type PaymentModalProps = {
  isOpen: boolean;
  onClose: () => void;
  planName: string;
  planPrice: number;
  days: number;
  replacing?: { planName: string; endDate: string };
  onConfirm: (method: PaymentMethod) => void;
  loading: boolean;
};

export default function PaymentModal({ isOpen, onClose, planName, planPrice, days, replacing, onConfirm, loading }: PaymentModalProps) {
  const [accepted, setAccepted] = useState(false);
  const methodGroup = useId();
  const [selected, setSelected] = useState<PaymentMethod | null>(null);

  return (
    <FormModal isOpen={isOpen} onClose={onClose} isDismissable={!loading} title="اختر طريقة الدفع"
      appearance="office" subtitle={<span>{planName} · <bdi>{planPrice}</bdi> ج.م / {days} يوم</span>}>
      <form className="office-save-facts" dir="rtl" aria-busy={loading} onSubmit={event => {
        event.preventDefault();
        if (selected && !loading && (!replacing || accepted)) onConfirm(selected);
      }}>
        {replacing && <label className="block mb-4 text-base leading-relaxed text-[var(--office-text)]">
          <input type="checkbox" checked={accepted} disabled={loading} required onChange={e => setAccepted(e.target.checked)} /> أوافق على إنهاء باقة {replacing.planName} فور تفعيل الباقة الجديدة وبدء مدتها، قبل انتهاء الباقة الحالية في {new Date(replacing.endDate).toLocaleDateString('ar-EG',{timeZone:'Africa/Cairo'})}. لن تُرحّل الأيام أو النقاط المتبقية.
        </label>}
        <fieldset disabled={loading} className="office-save-options">
          <legend className="sr-only">طريقة الدفع</legend>
          {paymentMethods.map(({ value, label, description, icon: Icon }) => (
            <div key={value} className="office-save-option" data-selected={selected === value}>
              <label>
                <input type="radio" name={methodGroup} checked={selected === value}
                  onChange={() => setSelected(value)} aria-labelledby={`${methodGroup}-${value}-label`}
                  aria-describedby={`${methodGroup}-${value}-description`} />
                <Icon size={20} strokeWidth={1.65} aria-hidden />
                <span>
                  <span id={`${methodGroup}-${value}-label`}>{label}</span>
                  <small id={`${methodGroup}-${value}-description`} className="block font-normal text-[var(--office-muted)]">{description}</small>
                </span>
              </label>
            </div>
          ))}
        </fieldset>
        <div className="office-save-actions">
          <OfficeButton type="submit" disabled={!selected || loading || (!!replacing && !accepted)}>{loading ? 'جارٍ التحويل للدفع…' : 'متابعة الدفع'}</OfficeButton>
          <OfficeButton secondary disabled={loading} onClick={onClose}>إلغاء</OfficeButton>
        </div>
      </form>
    </FormModal>
  );
}
