import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Download } from 'lucide-react';
import { format, isValid, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale/ar';
import { sileo } from 'sileo';
import { OfficeButton } from '../../../components/office/OfficeUI';
import { useAppDispatch, useAppSelector } from '../../../hooks/reduxHooks';
import {
  thunkGetClientTransactions,
  thunkCreateClientTransaction,
  type TClientTransaction,
} from '../../../redux/clientTransactions/clientTransactionSlice';

type Props = {
  clientId: string;
  clientName: string;
};

function transactionDateLabel(value: string, pattern: string) {
  const date = parseISO(value);
  return isValid(date) ? format(date, pattern, { locale: ar }) : '';
}

const numberFormat = new Intl.NumberFormat('en-US');

export default function FinancialsTab({ clientId, clientName }: Props) {
  const dispatch = useAppDispatch();
  const { transactions, loading, clientId: loadedId } = useAppSelector(state => state.clientTransactions);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<TClientTransaction['type']>('Income');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const formId = useId();
  const formTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (clientId) void dispatch(thunkGetClientTransactions({ clientId }));
  }, [clientId, dispatch]);

  const totalIncome = transactions.filter(tx => tx.type === 'Income').reduce((sum, tx) => sum + tx.amount, 0);
  const totalExpense = transactions.filter(tx => tx.type === 'Expense').reduce((sum, tx) => sum + tx.amount, 0);
  const balance = totalIncome - totalExpense;
  const loadingTransactions = loadedId !== clientId || loading === 'pending' || loading === 'idle';

  const closeForm = () => {
    setShowForm(false);
    setFormError('');
    requestAnimationFrame(() => formTriggerRef.current?.focus());
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    const transactionAmount = Number(amount);
    const transactionDescription = description.trim();
    if (!transactionDescription || !Number.isFinite(transactionAmount) || transactionAmount <= 0) {
      setFormError('اكتب وصف المعاملة ومبلغًا أكبر من صفر.');
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      await dispatch(thunkCreateClientTransaction({
        clientId,
        type,
        amount: transactionAmount,
        description: transactionDescription,
        transactionDate: new Date(transactionDate).toISOString(),
      })).unwrap();
      sileo.success({ title: 'تمت إضافة المعاملة بنجاح' });
      setAmount('');
      setDescription('');
      closeForm();
    } catch {
      setFormError('تعذّر إضافة المعاملة. أعد المحاولة.');
    } finally {
      setSubmitting(false);
    }
  };

  const exportToExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const data = transactions.map(tx => ({
        'النوع': tx.type === 'Income' ? 'دخل' : 'مصروف',
        'المبلغ (ج.م)': tx.amount,
        'الوصف': tx.description,
        'التاريخ': transactionDateLabel(tx.transactionDate, 'yyyy/MM/dd'),
      }));
      const summary = [
        { 'النوع': '', 'المبلغ (ج.م)': '', 'الوصف': '', 'التاريخ': '' },
        { 'النوع': 'إجمالي الدخل', 'المبلغ (ج.م)': totalIncome, 'الوصف': '', 'التاريخ': '' },
        { 'النوع': 'إجمالي المصروفات', 'المبلغ (ج.م)': totalExpense, 'الوصف': '', 'التاريخ': '' },
        { 'النوع': 'الرصيد', 'المبلغ (ج.م)': balance, 'الوصف': '', 'التاريخ': '' },
      ];
      const worksheet = XLSX.utils.json_to_sheet([...data, ...summary]);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'كشف الحساب');
      XLSX.writeFile(workbook, `كشف_حساب_${clientName}_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
      sileo.success({ title: 'تم تصدير الملف بنجاح' });
    } catch {
      sileo.error({ title: 'تعذّر تصدير الملف. أعد المحاولة.' });
    }
  };

  return (
    <section className="office-panel client-financial-panel" dir="rtl">
      <div className="office-panel-head">
        <h2>حسابات الموكل</h2>
        {!loadingTransactions && loading !== 'failed' && (
          <div className="client-financial-actions">
            {transactions.length > 0 && <OfficeButton secondary icon={Download} onClick={() => void exportToExcel()}>تصدير</OfficeButton>}
            <OfficeButton ref={formTriggerRef} aria-expanded={showForm} aria-controls={showForm ? formId : undefined} disabled={submitting}
              secondary={showForm} onClick={() => showForm ? closeForm() : setShowForm(true)}>
              {showForm ? 'إغلاق التسجيل' : 'تسجيل معاملة مالية'}
            </OfficeButton>
          </div>
        )}
      </div>
      {loadingTransactions ? <p role="status">جارٍ تحميل سجل الموكل…</p> : loading === 'failed' ? (
        <div className="office-choice-notice">
          <p role="alert">تعذّر تحميل سجل المعاملات.</p>
          <OfficeButton secondary onClick={() => dispatch(thunkGetClientTransactions({ clientId }))}>إعادة المحاولة</OfficeButton>
        </div>
      ) : (
        <>
          <dl className="office-data-pair client-financial-totals">
            {([
              ['الرصيد الصافي', balance],
              ['إجمالي الدخل', totalIncome],
              ['إجمالي المصروفات', totalExpense],
            ] as const).map(([label, value]) => <div key={label}>
              <dt>{label}</dt><dd><bdi>{numberFormat.format(value)}</bdi> ج.م</dd>
            </div>)}
          </dl>

          {showForm && (
            <form id={formId} className="office-reference-fields client-financial-form" aria-label="تسجيل معاملة مالية" onSubmit={handleSubmit}>
              <div className="client-edit-grid">
                <div className="office-field">
                  <label htmlFor={`${formId}-type`}>النوع</label>
                  <select id={`${formId}-type`} value={type} disabled={submitting}
                    onChange={event => setType(event.currentTarget.value === 'Expense' ? 'Expense' : 'Income')}>
                    <option value="Income">دخل</option>
                    <option value="Expense">مصروف</option>
                  </select>
                </div>
                <label className="office-field">
                  المبلغ (ج.م)
                  <input autoFocus type="number" value={amount} min="0.01" step="0.01" dir="ltr" required
                    disabled={submitting} onChange={event => setAmount(event.currentTarget.value)}/>
                </label>
                <label className="office-field">
                  الوصف
                  <input value={description} maxLength={500} required disabled={submitting}
                    onChange={event => setDescription(event.currentTarget.value)}/>
                </label>
                <label className="office-field">
                  التاريخ
                  <input type="date" value={transactionDate} dir="ltr" required disabled={submitting}
                    onChange={event => setTransactionDate(event.currentTarget.value)}/>
                </label>
              </div>
              {formError && <p className="client-edit-error" role="alert">{formError}</p>}
              <div className="office-save-actions">
                <OfficeButton type="submit" disabled={submitting}>{submitting ? 'جارٍ الحفظ…' : 'حفظ'}</OfficeButton>
                <OfficeButton secondary onClick={closeForm} disabled={submitting}>إلغاء</OfficeButton>
              </div>
            </form>
          )}

          {transactions.length === 0 ? <p>لا توجد معاملات مالية.</p> : (
            <div className="office-table-scroll office-records client-records">
              <table role="table" className="office-table office-record-table" aria-label="سجل المعاملات المالية">
                <thead role="rowgroup"><tr role="row">
                  <th role="columnheader" scope="col">الوصف</th>
                  <th role="columnheader" scope="col">النوع</th>
                  <th role="columnheader" scope="col">المبلغ</th>
                  <th role="columnheader" scope="col">التاريخ</th>
                </tr></thead>
                <tbody role="rowgroup">{transactions.map(tx => <tr role="row" key={tx.id}>
                  <td role="cell" className="office-record-name"><strong>{tx.description}</strong></td>
                  <td role="cell">
                    <span className="office-record-label" aria-hidden>النوع</span>
                    {tx.type === 'Income' ? 'دخل' : 'مصروف'}
                  </td>
                  <td role="cell">
                    <span className="office-record-label" aria-hidden>المبلغ</span>
                    <bdi>{numberFormat.format(tx.amount)}</bdi> ج.م
                  </td>
                  <td role="cell">
                    <span className="office-record-label" aria-hidden>التاريخ</span>
                    {transactionDateLabel(tx.transactionDate, 'd MMMM yyyy') || '—'}
                  </td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
