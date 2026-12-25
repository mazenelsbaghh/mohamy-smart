import { OfficeButton } from '@mohamy/shared-ui/office';
import { KeyRound, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import api from '../../APIs/api';
import { ADMIN_ROUTES } from '../../APIs/routes';

export type OpenAiStatus = {
  configured: boolean;
  refreshedAt: string | null;
  models: string[];
};

const routes = ADMIN_ROUTES.AI_MODEL_CONFIG;
type Response = { data: OpenAiStatus };

export function OpenAiConnection({ status, onUpdate, disabled }: {
  status?: OpenAiStatus;
  onUpdate: (next: OpenAiStatus) => void;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'loading' | 'saving' | 'refreshing' | null>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get<Response>(routes.OPENAI, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) onUpdate(data.data);
    }).catch(() => {
      if (!controller.signal.aborted) setError('تعذّر تحميل إعدادات OpenAI.');
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(null);
    });
    return () => controller.abort();
  }, [attempt, onUpdate]);

  async function update(saveKey: boolean) {
    if (busy || disabled) return;
    setError('');
    setNotice('');
    const key = saveKey ? input.current?.value.trim() : undefined;
    if (saveKey && !key) {
      setError('أدخل مفتاح OpenAI أولًا.');
      input.current?.focus();
      return;
    }
    // Keep the key out of Redux actions, browser storage and toast messages.
    if (saveKey && input.current) input.current.value = '';
    setBusy(saveKey ? 'saving' : 'refreshing');
    try {
      const { data } = saveKey
        ? await api.put<Response>(routes.OPENAI_KEY, { apiKey: key })
        : await api.post<Response>(routes.REFRESH_OPENAI);
      onUpdate(data.data);
      setNotice(saveKey ? 'تم التحقق من المفتاح وحفظه وتحديث النماذج.' : 'تم تحديث قائمة النماذج.');
    } catch (err) {
      const response = (err as { response?: { status: number; data?: { message?: string } } }).response;
      const message = response?.status === 422 || response?.status === 409 ? response.data?.message : undefined;
      setError(message || 'تعذّر الاتصال. أعد تحميل الإعدادات للتحقق من آخر تحديث.');
    } finally {
      setBusy(null);
    }
  }

  return <section className="office-panel openai-connection" aria-labelledby="openai-title">
    <div className="model-title-row">
      <h2 id="openai-title"><KeyRound size={22} aria-hidden /> ربط OpenAI</h2>
      <span>{busy === 'loading' ? 'جارٍ التحميل…' : status &&
        (status.configured ? 'المفتاح محفوظ' : 'لم يُضف مفتاح بعد')}</span>
    </div>
    {status && <>
      <p id="key-help">يُحفظ المفتاح مشفّرًا على الخادم. عند حفظه تُجلب النماذج النصية المتاحة لحسابك تلقائيًا.</p>
      <form onSubmit={event => { event.preventDefault(); void update(true); }}>
        <div className="model-title-row">
          <label htmlFor="openai-key">{status.configured ? 'استبدال مفتاح OpenAI' : 'مفتاح OpenAI API'}</label>
          <a className="office-link underline" href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer">
            إدارة المفاتيح على OpenAI
          </a>
        </div>
        <div className="openai-key-row">
          <input id="openai-key" ref={input} type="password" dir="ltr" autoComplete="off" spellCheck={false}
            aria-describedby="key-help" placeholder="sk-…" required maxLength={512} disabled={!!busy || disabled} />
          <OfficeButton type="submit" disabled={!!busy || disabled}>
            {busy === 'saving' ? 'جارٍ التحقق…' : 'تحقّق واحفظ المفتاح'}
          </OfficeButton>
        </div>
      </form>
      <div className="model-title-row openai-refresh">
        <div>
          <strong>عدد النماذج المتاحة {status.models.length.toLocaleString('ar-EG')}</strong>
          {status.refreshedAt && <p>آخر تحديث {new Date(status.refreshedAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
        </div>
        <OfficeButton secondary icon={RefreshCw} disabled={!status.configured || !!busy || disabled} onClick={() => void update(false)}>
          {busy === 'refreshing' ? 'جارٍ جلب النماذج…' : 'جلب أحدث النماذج'}
        </OfficeButton>
      </div>
      {status.models.length > 0 && <details className="openai-model-list">
        <summary>عرض النماذج من الأحدث إلى الأقدم</summary>
        <ul dir="ltr">{status.models.map(id => <li key={id}>{id}</li>)}</ul>
      </details>}
    </>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {!status && !busy && <OfficeButton secondary onClick={() => { setError(''); setBusy('loading'); setAttempt(n => n + 1); }}>
      إعادة المحاولة
    </OfficeButton>}
  </section>;
}
