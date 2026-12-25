import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../APIs/api';
import { useAppDispatch, useAppSelector } from '../../hooks/reduxHooks';
import thunkGetLawyerPlan from '../../redux/subscription/thunk/thunkGetLawyerPlan';
import thunkGetAiPointBalance from '../../redux/subscription/thunk/thunkGetAiPointBalance';
import type { TPaymentStatusResponse } from '../../redux/subscription/thunk/thunkGetPaymentStatus';

export default function PaymentReturn() {
  const [params, setParams] = useSearchParams();
  const id = params.get('transactionId');
  const returned = params.has('status');
  const owner = useAppSelector(s => s.auth.user?.profileId);
  const dispatch = useAppDispatch();
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!returned || !owner) return;
    if (!id) { setMessage('تعذّر تحديد المعاملة. راجع سجل عمليات الدفع في الاشتراك.'); return; }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checks = 0;
    async function check() {
      try {
        const { data } = await api.get<{ data: TPaymentStatusResponse }>('/payment/status/by-transaction/' + encodeURIComponent(id!), { signal: controller.signal });
        if (controller.signal.aborted) return;
        const payment = data.data;
        if (payment.status === 'Success' && payment.subscriptionActivated) {
          setMessage('تم الدفع وتفعيل باقة ' + payment.activePlanName);
          dispatch(thunkGetLawyerPlan({ lawyerId: owner! }));
          dispatch(thunkGetAiPointBalance());
          window.dispatchEvent(new Event('office-subscription'));
        } else if (payment.status === 'Success') {
          setMessage('تم الدفع. لا يوجد اشتراك نشط حاليًا لهذه الباقة.');
        } else if (payment.status === 'NeedsReview') {
          setMessage('العملية قيد المراجعة. تواصل مع الدعم برقم العملية قبل إعادة الدفع.');
        } else if (payment.status === 'Refunded') {
          setMessage('تم رد مبلغ العملية.');
        } else if (payment.status === 'Failed' || payment.status === 'Expired') {
          setMessage(payment.status === 'Failed' ? 'تعذّر إتمام الدفع.' : 'انتهت صلاحية عملية الدفع.');
        } else {
          setMessage('في انتظار تأكيد الدفع وتفعيل الباقة.');
          if (++checks < 6) timer = setTimeout(check, 5000);
        }
      } catch {
        if (!controller.signal.aborted) setMessage('تعذّر الاتصال للتحقق من الدفع. يمكنك إعادة التحقق بنفس رقم العملية.');
      }
    }
    setMessage('جارٍ التحقق من الدفع…');
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [returned, id, owner, attempt, dispatch]);
  if (!returned) return null;
  return <section className="quick-start-section"><div role="status"><h2>{message}</h2>{id && <p>رقم العملية · <bdi>{id}</bdi></p>}</div>
    <Link className="office-link" to="/subscription?history=payments">سجل المدفوعات</Link>
    {id && <button onClick={() => setAttempt(n => n + 1)}>إعادة التحقق</button>}
    <button onClick={() => { const next = new URLSearchParams(params); next.delete('transactionId'); next.delete('status'); setParams(next, { replace: true }); }}>إغلاق</button></section>;
}
