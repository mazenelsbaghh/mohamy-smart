import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AiPointHistoryList } from '../../components/aiPoints';
import { OfficeButton } from '../../components/office/OfficeUI';
import FormModal from '../../components/ui/form/FormModal';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetAiPointHistory from '../../redux/subscription/thunk/thunkGetAiPointHistory';
import thunkGetPaymentHistory from '../../redux/subscription/thunk/thunkGetPaymentHistory';
import type { TPaymentAttempt } from '../../types/types';

const statusLabels: Record<TPaymentAttempt['status'], string> = {
  Success: 'تم الدفع', Pending: 'قيد الانتظار', Failed: 'فشلت العملية',
  Expired: 'منتهية', Refunded: 'تم رد المبلغ', NeedsReview: 'قيد المراجعة مع الدعم',
};

function PaymentList({ payments }: { payments: TPaymentAttempt[] }) {
  if (!payments.length) return <p>لا توجد عمليات دفع حتى الآن.</p>;
  return <ul className="divide-y" aria-label="عمليات الدفع">
    {payments.map(payment => <li key={payment.paymentId} className="py-3">
      <strong>{payment.amount.toLocaleString('ar-EG')} ج.م · {statusLabels[payment.status]}</strong>
      <p>{new Date(payment.createdAt).toLocaleString('ar-EG')} · {payment.paymentMethod === 'wallet' ? 'محفظة' : 'بطاقة'}</p>
      <p>رقم العملية · <bdi>{payment.transactionId || payment.paymentId}</bdi></p>
      {payment.transactionId && <Link className="office-link"
        to={'/subscription?status=check&transactionId=' + encodeURIComponent(payment.transactionId)}>التحقق من الحالة</Link>}
    </li>)}
  </ul>;
}

export default function HistoryDialog({ kind, onClose }: { kind: 'points' | 'payments'; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const points = kind === 'points';
  const account = useAppSelector(state => state.subscription);
  const loading = points ? account.aiPointHistoryLoading : account.paymentHistoryLoading;
  const hasNext = points ? account.aiPointHistoryHasNext : account.paymentHistoryHasNext;

  useLayoutEffect(() => {
    const request = points ? dispatch(thunkGetAiPointHistory(page)) : dispatch(thunkGetPaymentHistory(page));
    return () => request.abort();
  }, [attempt, dispatch, page, points]);

  return <FormModal isOpen onClose={onClose} appearance="office" title={points ? 'سجل استخدام النقاط' : 'سجل المدفوعات'}>
    <div className="subscription-history-body" dir="rtl">
      {loading === 'pending' && <OfficePlaceholder variant="table" label="جارٍ تحميل السجل…" />}
      {loading === 'failed' && <>
        <p role="alert">تعذّر تحميل السجل.</p>
        <OfficeButton secondary onClick={() => setAttempt(n => n + 1)}>إعادة المحاولة</OfficeButton>
      </>}
      {loading === 'succeeded' && <>
        {points ? (account.aiPointHistory.length
          ? <AiPointHistoryList items={account.aiPointHistory} />
          : <p>لا توجد عمليات استخدام للنقاط حتى الآن.</p>)
          : <PaymentList payments={account.paymentHistory} />}
        {(page > 1 || hasNext) && <nav className="flex gap-3 items-center" aria-label="صفحات السجل">
          {page > 1 && <OfficeButton secondary onClick={() => setPage(page - 1)}>السابق</OfficeButton>}
          <span>صفحة {page}</span>
          {hasNext && <OfficeButton secondary onClick={() => setPage(page + 1)}>التالي</OfficeButton>}
        </nav>}
      </>}
    </div>
  </FormModal>;
}
