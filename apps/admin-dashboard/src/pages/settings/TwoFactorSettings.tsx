import { axiosErrorHandler } from '@mohamy/shared-api';
import { CustomInput, LoadingState } from '@mohamy/shared-ui';
import { OfficeButton } from '@mohamy/shared-ui/office';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import api from '../../APIs/api';
import { ADMIN_ROUTES } from '../../APIs/routes';

type TwoFactor = { enabled: boolean; secret?: string | null; setupUri?: string | null; recoveryCodes?: string[] };
type Response = { data: TwoFactor };
const route = ADMIN_ROUTES.ACCOUNT.TWO_FACTOR;

export default function TwoFactorSettings() {
  const [state, setState] = useState<TwoFactor>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get<Response>(route, { signal: controller.signal })
      .then(({ data }) => setState(data.data))
      .catch(err => { if (!controller.signal.aborted) setError(axiosErrorHandler(err)); });
    return () => controller.abort();
  }, [attempt]);

  async function send(action: 'setup' | 'enable' | 'disable') {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<Response>(`${route}/${action}`, action === 'setup' ? undefined : { code: code.trim() });
      setState(data.data);
      setCode('');
    } catch (err) {
      setError(axiosErrorHandler(err));
    } finally {
      setBusy(false);
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(state?.enabled ? 'disable' : 'enable');
  };

  return <section className="office-panel mt-5" aria-labelledby="two-factor-title">
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 id="two-factor-title" className="flex items-center gap-2"><ShieldCheck size={22} aria-hidden /> التحقق بخطوتين</h2>
      {state && <span>{state.enabled ? 'مفعّل' : 'غير مفعّل'}</span>}
    </div>
    <p>عند تفعيله يطلب تسجيل الدخول رمزًا متغيّرًا من تطبيق مصادقة على هاتفك، إضافة إلى كلمة المرور.</p>
    {!state && !error && <LoadingState />}
    {!!state?.recoveryCodes?.length && <div role="status" className="my-4">
      <strong>احفظ رموز الاسترداد الآن، فلن تظهر مرة أخرى.</strong>
      <p>استخدم أحدها بدل رمز التطبيق إذا فقدت هاتفك. كل رمز يعمل مرة واحدة.</p>
      <ul dir="ltr" className="my-2 text-right font-mono">{state.recoveryCodes.map(item => <li key={item}>{item}</li>)}</ul>
    </div>}
    {state && !state.enabled && !state.secret &&
      <OfficeButton disabled={busy} onClick={() => void send('setup')}>بدء التفعيل</OfficeButton>}
    {state?.secret && <div className="my-4">
      <p>أضف هذا المفتاح في تطبيق المصادقة، ثم أدخل الرمز الذي يظهر فيه.</p>
      <p dir="ltr" className="my-2 text-right font-mono break-all">{state.secret}</p>
      {state.setupUri && <a className="office-link underline" href={state.setupUri}>فتح تطبيق المصادقة على هذا الجهاز</a>}
    </div>}
    {state && (state.enabled || state.secret) && <form className="flex flex-wrap items-end gap-3 mt-4" onSubmit={submit}>
      <div className="w-full max-w-sm">
        <CustomInput labelPlacement="outside-top" type="text" dir="ltr" autoComplete="one-time-code" maxLength={20}
          label={state.enabled ? 'رمز التحقق أو رمز استرداد لإيقاف الحماية' : 'رمز التحقق'}
          value={code} onChange={event => setCode(event.target.value)} />
      </div>
      <OfficeButton type="submit" secondary={state.enabled} disabled={busy || !code.trim()}>
        {state.enabled ? 'إيقاف التحقق بخطوتين' : 'تأكيد التفعيل'}
      </OfficeButton>
    </form>}
    {error && <p role="alert" className="mt-3 text-red-800">{error}</p>}
    {!state && error && <OfficeButton secondary onClick={() => { setError(''); setAttempt(n => n + 1); }}>إعادة المحاولة</OfficeButton>}
  </section>;
}
