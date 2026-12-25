import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState, type FormEvent } from 'react';
import { format, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale/ar';
import { sileo } from 'sileo';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { useAppDispatch, useAppSelector } from '../../../hooks/reduxHooks';
import {
  thunkCreateDocumentHandoff,
  thunkGetDocumentHandoffs,
} from '../../../redux/documentHandoff/documentHandoffSlice';

export default function DocumentHandoffTab({ clientId }: { clientId: string }) {
  const dispatch = useAppDispatch();
  const { items, clientId: loadedClientId, loading } = useAppSelector(state => state.documentHandoffs);
  const [showForm, setShowForm] = useState(false);
  const [docName, setDocName] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const records = loadedClientId === clientId ? items : [];

  useEffect(() => {
    const request = dispatch(thunkGetDocumentHandoffs({ clientId }));
    return () => request.abort();
  }, [clientId, dispatch]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const name = docName.trim();
    const date = new Date(deliveryDate);
    if (!name) return sileo.error({ title: 'اسم المستند مطلوب' });
    if (!Number.isFinite(date.getTime())) return sileo.error({ title: 'أدخل تاريخ تسليم صالحًا' });

    const payload = new FormData();
    payload.append('clientId', clientId);
    payload.append('documentName', name);
    payload.append('deliveryDate', date.toISOString());
    if (receiptFile) payload.append('receiptFile', receiptFile);

    setSubmitting(true);
    try {
      await dispatch(thunkCreateDocumentHandoff(payload)).unwrap();
      setShowForm(false);
      setDocName('');
      setReceiptFile(null);
      sileo.success({ title: 'تم تسجيل تسليم المستند' });
    } catch {
      sileo.error({ title: 'تعذّر تسجيل التسليم. أعد المحاولة.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="office-panel client-handoff-panel">
      <h2>التسليمات</h2>
      <div className="client-handoff-bar">
        <div className="client-handoff-intro">
          <b>مستندات الموكل</b>
          <small>يمكنك تسجيل ما تم تسليمه وتاريخه.</small>
        </div>
        <OfficeButton secondary onClick={() => setShowForm(value => !value)} disabled={submitting}>
          {showForm ? 'إغلاق' : 'تسجيل تسليم'}
        </OfficeButton>
      </div>
      {showForm && (
        <form className="client-handoff-form office-reference-fields" data-compact-guidance onSubmit={event => void handleSubmit(event)}>
          <label className="office-field">اسم المستند
            <input value={docName} onChange={event => setDocName(event.target.value)} placeholder="مثال: عقد الإيجار الأصلي" required />
          </label>
          <label className="office-field">تاريخ التسليم
            <input type="date" value={deliveryDate} onChange={event => setDeliveryDate(event.target.value)} required />
          </label>
          <label className="office-field">إيصال الاستلام (اختياري)
            <input type="file" accept="image/*,.pdf" onChange={event => setReceiptFile(event.target.files?.[0] ?? null)} />
          </label>
          <div className="client-handoff-form-actions">
            <OfficeButton type="submit" disabled={submitting || loading === 'pending'}>{submitting ? 'جارٍ الحفظ…' : 'حفظ التسليم'}</OfficeButton>
            <OfficeButton secondary onClick={() => setShowForm(false)} disabled={submitting}>إلغاء</OfficeButton>
          </div>
        </form>
      )}
      {loadedClientId !== clientId || loading === 'pending' ? (
        <OfficePlaceholder label="جارٍ تحميل التسليمات…" />
      ) : loading === 'failed' ? (
        <p className="client-handoff-status" role="alert">
          تعذّر تحميل التسليمات. <button type="button" className="office-link"
            onClick={() => void dispatch(thunkGetDocumentHandoffs({ clientId }))}>إعادة المحاولة</button>
        </p>
      ) : records.length > 0 && (
        <ul className="client-handoff-records">
          {records.map(record => (
            <li key={record.id} className="client-case-row">
              <div>
                <b>{record.documentName}</b>
                <small>سُلِّم في {format(parseISO(record.deliveryDate), 'd MMMM yyyy', { locale: ar })}</small>
              </div>
              {record.receiptFilePath && <a
                className="office-secondary"
                href={`${import.meta.env.VITE_API_BASE_URL?.replace(/\/api\/v1\/?$/, '')}${record.receiptFilePath}`}
                target="_blank" rel="noreferrer">عرض الإيصال</a>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
