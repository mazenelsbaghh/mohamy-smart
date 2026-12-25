import { executionLabels, type useServerWorkflow } from '../../hooks/useServerWorkflow';
import { useEffect, useId, useRef } from 'react';
import { Pause, Play, Check, Square, X } from 'lucide-react';
import { OfficeButton } from '../office/OfficeUI';
import { SmartReview } from './SmartReview';
import './AutoRunProgressOverlay.css';

type AutoRunProgressOverlayProps = {
  steps: ReadonlyArray<{ label: string }>;
  server: ReturnType<typeof useServerWorkflow>;
};

const arabicNumber = new Intl.NumberFormat('ar-EG');
const statusLabels = {
  complete: 'مكتملة',
  current: 'جارية',
  failed: 'توقّفت',
  pending: 'في الانتظار',
};

export function AutoRunProgressOverlay({
  steps,
  server,
}: AutoRunProgressOverlayProps) {
  const { run, busy, error, submit } = server;
  const reviewIndex = run?.step === 99 ? steps.length : steps.length - 1;
  steps = [...steps.slice(0, reviewIndex), { label: 'مراجعة الوقائع والطلبات' }, ...steps.slice(reviewIndex)];
  const step = run?.step || 1;
  const merged = (run?.workflow === 'defense-memo' && step >= 3) ||
    (run?.workflow === 'preparing-statement-of-claims' && step > 4);
  const position = merged ? step - 1 : step;
  const activeStep = step === 98 || step === 99 ? reviewIndex
    : position >= reviewIndex ? position + 1 : position;
  const failedStep = run?.state === 'Failed' ? activeStep : null;
  const running = run?.state === 'Running';
  const paused = run?.state === 'Paused';
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const hasFailed = failedStep !== null;
  const completed = new Set(Array.from({ length: activeStep }, (_, index) => index));
  const completedCount = steps.filter((_, index) => completed.has(index)).length;
  const total = steps.length;
  const progress = total ? Math.round(completedCount * 100 / total) : 0;
  const progressLabel = `${arabicNumber.format(completedCount)} من ${arabicNumber.format(total)} مراحل مكتملة`;
  const title = run ? executionLabels[run.state] : 'جارٍ تأكيد التشغيل على الخادم';

  return (
    <section className="office-panel office-auto-progress" aria-labelledby={headingId} dir="rtl">
      <header className="office-auto-progress-header">
        <div role="status">
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>{title}</h2>
          <p>{progressLabel}</p>
          {run && <p>{run.stepLabel} · خصم التشغيل التلقائي حتى الآن {arabicNumber.format(run.points)} نقطة</p>}
          {run?.etaMinutes && <p>الوقت المتبقي نحو {arabicNumber.format(run.etaMinutes)} دقيقة. يتغيّر حسب زمن الرد وعدد الدفوع.</p>}
          {!!run?.defenseCount && <p>تكلفة المذكرة من البداية {arabicNumber.format(run.defenseCount + 6)} نقطة شاملة مراجعة الوقائع وفحص التعارضات و٤ خطوات توليد و{arabicNumber.format(run.defenseCount)} دفوع. إعادة التحليل المقصودة بنقطة لكل طلب.</p>}
          {run?.message && <p>{run.message}</p>}
          {running && <p>التشغيل مستمر على الخادم. يمكنك إغلاق الجهاز ومتابعة النتيجة من «المسارات».</p>}
          {run?.pending && <p>الإيقاف المؤقت يُكمل الطلب الجاري. الإلغاء يردّ حجز أي طلب لم يكتمل.</p>}
          {error && <p>تعذّر تحديث الحالة. سنعيد الاتصال تلقائيًا.</p>}
        </div>
        {run && run.state !== 'Cancelled' && run.state !== 'Review' && <div className="office-save-actions">
          {running || run.state === 'WaitingForPoints'
            ? <OfficeButton secondary disabled={busy} icon={Pause} onClick={() => void submit('pause')}>إيقاف مؤقت</OfficeButton>
            : <OfficeButton disabled={busy} icon={Play} onClick={() => void submit('resume')}>استئناف</OfficeButton>}
          <OfficeButton secondary disabled={busy} icon={Square} onClick={() => void submit('cancel')}>إلغاء التشغيل</OfficeButton>
        </div>}
      </header>
      <div className="office-auto-progress-track" role="progressbar" aria-label="تقدم التشغيل التلقائي"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={progressLabel}
        data-tone={hasFailed ? 'failed' : undefined}>
        <span style={{ inlineSize: progress + '%' }} />
      </div>
      {run?.state === 'Review' && run.report && (
        <SmartReview key={JSON.stringify([run.id, run.report.findings])} server={server} />
      )}
      <ol className="office-auto-progress-steps" aria-label="مراحل التشغيل">
        {steps.map(({ label }, index) => {
          const status = index === failedStep ? 'failed'
            : completed.has(index) ? 'complete'
            : !hasFailed && index === activeStep ? 'current' : 'pending';
          return (
            <li key={index} data-status={status} aria-current={status === 'current' ? 'step' : undefined}>
              <span className="office-auto-progress-marker" aria-hidden="true">
                {status === 'complete' ? <Check size={16} />
                  : status === 'failed' ? <X size={16} /> : arabicNumber.format(index + 1)}
              </span>
              <div>
                <strong>{label}</strong>
                {index === 2 && !!run?.defenseCount && <small>تحليل الدفوع {arabicNumber.format(run.analyzed)} / {arabicNumber.format(run.defenseCount)}</small>}
              </div>
              <span className="office-auto-progress-state">{status === 'current' && (paused || !running) ? 'في الانتظار' : statusLabels[status]}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
