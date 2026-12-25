import { useEffect, useState } from 'react';
import { OfficeButton, OfficePlaceholder } from '@mohamy/shared-ui/office';
import api from '../../APIs/api';
import { showErrorToast, showSuccessToast } from '../../utils/toastHelpers';

export default function OfficePolicy({ ready }: { ready: boolean }) {
  const [required, setRequired] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [revision, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    api.get('/Subscription/office-policy', { signal: abort.signal }).then(({data}) => {
      if (typeof data.required !== 'boolean') throw Error();
      setRequired(data.required);
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [revision]);

  async function change() {
    if (busy || required == null || !window.confirm(required ? 'فتح إدارة المكتب لكل المحامين بدون اشتراك؟' :
      'تقييد الحفظ للمشتركين فقط؟ سيظل عرض البيانات وتصديرها متاحًا للجميع.')) return;
    setBusy(true);
    try {
      const {data} = await api.put('/Subscription/office-policy', JSON.stringify(!required), {headers:{'Content-Type':'application/json'}});
      setRequired(data.required);
      showSuccessToast('تم تحديث اشتراك المكتب');
    } catch { showErrorToast('تعذّر تغيير الإتاحة. راجع وجود باقة مكتب نشطة.'); }
    finally { setBusy(false); }
  }
  return <section className="admin-policy mb-5">
    <div className="min-w-0">
      <h2 className="text-lg font-bold">إدارة المكتب {required == null ? '' : required ? '· للمشتركين' : '· مفتوحة للجميع'}</h2>
      <p>كل باقة ذكاء اصطناعي سارية تشمل المكتب تلقائيًا. للمكتب وحده، اختر «إدارة المكتب فقط» عند إنشاء الخطة.</p>
      {!ready && <p>أضف أو استعد خطة مكتب مدفوعة لإتاحة الشراء.</p>}
    </div>
    {error ? <OfficeButton secondary onClick={() => {setError(false);retry(n => n+1);}}>إعادة التحقق</OfficeButton> :
      required == null ? <OfficePlaceholder variant="line" label="تحميل حالة إدارة المكتب" /> :
      <OfficeButton secondary disabled={busy || (!ready && !required)} onClick={change}>{required ? 'فتح للجميع' : 'تفعيل شرط الاشتراك'}</OfficeButton>}
  </section>;
}
