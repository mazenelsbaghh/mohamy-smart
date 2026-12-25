import { useOfficeAccess } from './useOfficeAccess';
import { AccessNotice } from './OfficeAccessProvider';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { useEffect, useState, type FormEvent } from 'react';
import { sileo } from 'sileo';
import { isAxiosError } from 'axios';
import api from '../../APIs/api';
import FormModal from '../../components/ui/form/FormModal';
import { OfficeButton } from '../../components/office/OfficeUI';
import { OfficeRecordPicker, type OfficeOption } from '../../components/forms/OfficeRecordPicker';
import { cairoDay, dateLabel } from './officeQueue';
import { channels, titles, money, schedule, piastres, remaining, type Action, type ClientRef, type Entry, type FileRef, type Part } from './registerData';

type Props = { action: Action; client?: ClientRef; file?: FileRef; ledger: Entry[]; close: () => void; saved: () => void };

function CaseChoice({ clientId, onPick }: { clientId: string; onPick: (file?: FileRef) => void }) {
  const [files, setFiles] = useState<FileRef[]>();
  const [error, failed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api.get('/Client/' + clientId, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setFiles(data.data.cases ?? []);
    }).catch(() => { if (!controller.signal.aborted) failed(true); });
    return () => controller.abort();
  }, [clientId]);
  if (error) return <p role="alert">تعذّر تحميل القضايا. يمكنك الحفظ للموكل فقط.</p>;
  if (!files) return <OfficePlaceholder variant="line" label="جارٍ تحميل قضايا الموكل…" />;
  if (!files.length) return null;
  return <label className="office-field">القضية
    <select name="caseId" onChange={event => onPick(files.find(c=>String(c.id) === event.target.value))}><option value="">بدون ربط بقضية</option>
      {files.map(c => <option key={c.id} value={c.id}>{[c.number, c.title].filter(Boolean).join(' · ')}</option>)}
    </select>
  </label>;
}

export default function RegisterDialog({ action, client, file, close, saved, ledger }: Props) {
  const { canWrite } = useOfficeAccess();
  const today = cairoDay(new Date());
  const [id] = useState(() => crypto.randomUUID());
  const fee = action.kind === 'pay' ? action.fee : undefined;
  const doc = action.kind === 'return' ? action.doc : undefined;
  const fixed = fee || doc || client;
  const [chosenCase, setCase] = useState<FileRef>();
  const [subject, setSubject] = useState<string>();
  const [choice, choose] = useState<OfficeOption | null>(null);
  const clientId = fixed?.clientId || choice?.id;
  const name = fixed?.clientName || choice?.label;
  const [amount, setAmount] = useState(fee ? String(remaining(fee)) : '');
  const [first, setFirst] = useState(today);
  const [count, setCount] = useState('1');
  const [custom, customize] = useState<Part[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kindOfCash, chooseKind] = useState('General');
  const [receipt, setReceipt] = useState('');
  const eligible = fee ? ledger.filter(e => (!e.category || e.category === "General") && !e.voidReason && !e.refundId && e.amount>0 && (!e.caseId || e.caseId === fee?.caseId) && e.clientId === clientId && !e.feeId && e.income && e.amount <= remaining(fee) && e.day <= today) : [];
  const old = eligible.find(e => e.id === receipt);
  const kind = action.kind;
  const parts = kind === 'fees' ? custom ?? schedule(amount, first, Number(count)) : [];
  const sum = parts.reduce((n, p) => n + piastres(p.amount), 0);
  const paidDay = old?.day;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
        if (!canWrite) return;
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? '').trim();
    if (!clientId && (kind !== 'cash' || kindOfCash !== 'General')) return setError('اختار الموكل أولًا.');
    const root = '/office/clients/' + clientId + '/';
    let url = root + kind;
    let payload: object;
    const value = old ? old.amount : piastres(amount) / 100;
    const caseId = file?.id || field('caseId') || null;
    if ((fee || kind === 'fees' || kind === 'cash') && !value) return setError('اكتب مبلغًا موجبًا بحد أقصى رقمين بعد العلامة العشرية.');
    if (fee) {
      if (value > remaining(fee)) return setError('المبلغ أكبر من الباقي على القسط.');
      url = root + 'fees/' + fee.id + '/payments';
      payload = { id: old?.id ?? id, day: paidDay || field('day'), amount: value, expectedPaid: fee.paid, linkExisting: !!old, channel: old?.channel || field("channel") || "Cash" };
    } else if (doc) {
      url = root + 'originals/' + doc.id + '/return';
      payload = { recipient: field('recipient'), day: field('day') };
    } else if (kind === 'fees') {
      if (!parts.length || parts.some(p => !piastres(p.amount) || !p.due) || sum !== piastres(amount))
        return setError('راجع الأقساط. مجموعها لازم يساوي قيمة الاتفاق وكل قسط له مبلغ وتاريخ.');
      payload = { id, title: field('title'), total: value, caseId, parts: parts.map(p => ({ due: p.due, amount: piastres(p.amount) / 100 })) };
    } else if (kind === 'cash') {
      url = '/office/cash';
      payload = { id, day: field('day'), amount: value, clientId: clientId ?? null, caseId, channel:field('channel'), category:kindOfCash, monthlyReminders:Number(field('repeat')), type: field('type'), description: field('description') };
    } else if (kind === 'originals') {
      payload = { id, caseId, title: field('title'), location: field('location'), fromName: field('fromName'), received: field('day'), due: field('due') || null };
    } else {
      payload = { id, caseId, channel: field('channel'), summary: field('summary'), day: field('day'), followUp: field('followUp') || null };
    }
    setBusy(true);
    setError('');
    try {
      if (doc) await api.put(url, payload);
      else await api.post(url, payload);
      sileo.success({ title: old ? 'تم ربط الإيراد بالقسط' : kind === 'contacts' && field('followUp') ? 'تم تسجيل التواصل وإنشاء مهمة متابعة' : 'تم الحفظ' });
      saved();
    } catch (e) {
      setError((isAxiosError(e) && e.response?.data?.message) || 'تعذّر تأكيد الحفظ. راجع السجل قبل إعادة المحاولة.');
    } finally { setBusy(false); }
  }

  return <FormModal isOpen appearance="office" size="2xl" isDismissable={false} title={titles[kind]} onClose={() => !busy && close()}>
    <form className="office-task-form reg-form" onSubmit={submit}>
      {fixed ? <strong>{fixed.clientName}{file && ' · ' + file.title}</strong> :
        <OfficeRecordPicker resource="Client" label={kind === 'cash' ? 'الموكل (اختياري لحركة تخص المكتب)' : 'الموكل'} value={choice} onChange={value=>{choose(value); setCase(undefined);}}/>}
      {!file && clientId && (kind === 'fees' || kind === 'contacts' || kind === 'originals' || kind === 'cash') && <CaseChoice key={clientId} clientId={clientId} onPick={setCase}/>}
      {kind === 'cash' && <>
        <p>لتحصيل قسط، استخدم «تحصيل» بجوار القسط عشان يتخصم من المتبقي.</p>
        <label className="office-field">تسجيل الحركة في
          <select value={kindOfCash} onChange={e => chooseKind(e.target.value)}>
            <option value="General">الإيرادات والمصروفات</option>
            <option value="Trust">أمانات الموكل</option>
            <option value="Advance">مصروفات لحساب الموكل</option>
          </select>
        </label>
        {kindOfCash !== 'General' && <p>اختر الموكل. الرصيد منفصل عن إيرادات ومصروفات المكتب.</p>}
        <label className="office-field">نوع الحركة<select key={kindOfCash} name="type" defaultValue={kindOfCash === 'Trust' ? 'Income' : 'Expense'}>
          <option value="Expense">{kindOfCash === 'Trust' ? 'رد أمانة' : kindOfCash === 'Advance' ? 'دفعت عن الموكل' : 'مصروف'}</option>
          <option value="Income">{kindOfCash === 'Trust' ? 'استلام أمانة' : kindOfCash === 'Advance' ? 'استرداد من الموكل' : 'إيراد'}</option>
        </select></label>
        {kindOfCash === 'General' && <label className="office-field">تذكير بمصروف متكرر
          <select name="repeat"><option value="0">بدون تكرار</option>{[3,6,12].map(n => <option value={n} key={n}>شهريًا لمدة {n} شهرًا دون خصم تلقائي</option>)}</select></label>}
        <label className="office-field">البيان<input name="description" required maxLength={240}/></label>
      </>}
      {kind === 'fees' && <label className="office-field">موضوع الاتفاق<input name="title" value={subject ?? (file ?? chosenCase)?.title?.slice(0,160) ?? ""} onChange={e=>setSubject(e.target.value)} maxLength={160} required/></label>}
      {fee && <>
        <p>{fee.title} · {dateLabel(fee.due)} · المتبقي {money(remaining(fee))}</p>
        {!!eligible.length && <label className="office-field">طريقة التسجيل
          <select value={receipt} onChange={e => setReceipt(e.target.value)}>
            <option value="">تحصيل جديد وإضافته للخزينة</option>
            {eligible.map(e => <option key={e.id} value={e.id}>ربط إيراد سابق · {money(e.amount)} · {e.day} · {e.description}</option>)}
          </select>
        </label>}
        {old && <p>هيتخصم {money(old.amount)} من القسط من غير إضافة إيراد تاني.</p>}
      </>}
      {!old && (fee || kind === 'cash') && <label className="office-field">طريقة الدفع
        <select name="channel">{Object.entries(channels).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
      {!old && (fee || kind === 'cash' || kind === 'fees') && <label className="office-field">{kind === 'fees' ? 'إجمالي الأتعاب' : 'المبلغ'} بالجنيه
        <input required inputMode="decimal" value={amount} onChange={e => { setAmount(e.target.value); customize(undefined); }}/>
      </label>}
      {kind === 'fees' && <>
        <div className="reg-pair">
          <label className="office-field">عدد الأقساط<input type="number" required min="1" max="60" value={count} onChange={e => { setCount(e.target.value); customize(undefined); }}/></label>
          <label className="office-field">أول استحقاق<input type="date" required value={first} onChange={e => { setFirst(e.target.value); customize(undefined); }}/></label>
        </div>
        {parts.length > 1 && <>
          <p>وزّعنا المبلغ شهريًا. تقدر تعدّل كل قسط، وتغيير الإجمالي أو العدد أو أول تاريخ يعيد التوزيع.</p>
          {parts.map((p, i) => <div className="reg-pair" key={i}>
            <label className="office-field">قسط {i + 1} بالجنيه<input inputMode="decimal" required value={p.amount} onChange={e => customize(parts.map((x,j) => i === j ? { ...p, amount: e.target.value } : x))}/></label>
            <label className="office-field">تاريخ الاستحقاق<input required type="date" value={p.due} onChange={e => customize(parts.map((x,j) => i === j ? { ...p, due: e.target.value } : x))}/></label>
          </div>)}
          <strong>مجموع الأقساط · {money(sum / 100)}</strong>
        </>}
      </>}
      {kind === 'originals' && <>
        <label className="office-field">اسم الأصل<input name="title" required maxLength={160}/></label>
        <label className="office-field">مكان الحفظ<input name="location" placeholder="مثال، دولاب ٢ · ملف ١٠٤" required maxLength={160}/></label>
        <label className="office-field">استلمناه من<input key={clientId} name="fromName" defaultValue={name} required maxLength={160}/></label>
      </>}
      {doc && <><p>{doc.title} · {doc.location}</p>
        <label className="office-field">اسم المستلم<input name="recipient" required maxLength={160} defaultValue={name}/></label></>}
      {kind === 'contacts' && <>
        <label className="office-field">نوع التواصل<select name="channel">{['مكالمة','مقابلة','رسالة','طلب'].map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="office-field">ملخص التواصل أو المطلوب<textarea name="summary" rows={3} maxLength={1000} required/></label>
      </>}
      {kind !== 'fees' && !old && <label className="office-field">{kind === 'originals' ? 'تاريخ الاستلام' : 'التاريخ'}
        <input type="date" name="day" required min={doc?.received} max={today} defaultValue={today}/>
      </label>}
      {kind === 'originals' && <label className="office-field">موعد رد الأصل (اختياري)<input name="due" type="date"/></label>}
      {kind === 'contacts' && <label className="office-field">إنشاء مهمة متابعة يوم (اختياري)<input name="followUp" type="date"/></label>}
      {error && <p role="alert" className="ops-warning">{error}</p>}
      <div className="ops-actions">
        <AccessNotice/>
        <OfficeButton type="submit" disabled={!canWrite || busy}>{busy ? 'جارٍ الحفظ…' : old ? 'ربط الإيراد' : fee ? 'تسجيل التحصيل' : 'حفظ'}</OfficeButton>
        <OfficeButton secondary disabled={busy} onClick={close}>إلغاء</OfficeButton>
      </div>
    </form>
  </FormModal>;
}
