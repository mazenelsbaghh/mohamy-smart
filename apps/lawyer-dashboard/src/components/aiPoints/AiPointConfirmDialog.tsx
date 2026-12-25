import { OfficeButton } from '../office/OfficeUI';
import FormModal from '../ui/form/FormModal';
import type { AiPointBalance, AiRepeatIntent } from '../../redux/aiJobs/aiPointTypes';

type AiPointConfirmDialogProps = {
  isOpen: boolean;
  repeatIntent: AiRepeatIntent;
  pointCost: number;
  balance?: AiPointBalance | null;
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

const titleByIntent: Record<AiRepeatIntent, string> = {
  RetryAfterFailure: 'تأكيد إعادة المحاولة',
  RegenerateAfterSuccess: 'تأكيد إعادة التوليد',
  StartOver: 'تأكيد بدء نسخة جديدة',
};

export function AiPointConfirmDialog({
  isOpen,
  repeatIntent,
  pointCost,
  balance,
  isSubmitting = false,
  onCancel,
  onConfirm,
}: AiPointConfirmDialogProps) {
  const pointsLabel = pointCost === 1 ? 'نقطة واحدة' : `${pointCost} نقاط`;

  return (
    <FormModal isOpen={isOpen} onClose={onCancel} isDismissable={!isSubmitting} size="md"
      title={titleByIntent[repeatIntent]} appearance="office">
      <div className="office-save-facts" dir="rtl" aria-busy={isSubmitting}>
        <div className="grid gap-2">
          <p>إعادة التوليد تكلف {pointCost > 0 ? pointsLabel : 'نقطة واحدة'} عند النجاح.</p>
          {repeatIntent !== 'RetryAfterFailure' && <p>النتيجة الجديدة هتحل محل النص الحالي عند النجاح. احتفظ بأي تعديلات محتاجها.</p>}
          {balance && <p className="text-[var(--office-muted)]">الرصيد المتاح الآن: {balance.available} نقطة</p>}
        </div>
        <div className="office-save-actions">
          <OfficeButton onClick={onConfirm} disabled={isSubmitting}>{isSubmitting ? 'جارٍ إرسال الطلب…' : 'تأكيد والمتابعة'}</OfficeButton>
          <OfficeButton secondary onClick={onCancel} disabled={isSubmitting}>إلغاء</OfficeButton>
        </div>
      </div>
    </FormModal>
  );
}
