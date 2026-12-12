import { useEffect, useId, useRef } from 'react';
import { ArrowLeft, Check, Square, X } from 'lucide-react';
import { OfficeButton } from '../office/OfficeUI';
import './AutoRunProgressOverlay.css';

type AutoRunProgressOverlayProps = {
  steps: ReadonlyArray<{ label: string }>;
  activeStep: number;
  completedSteps: readonly number[] | ReadonlySet<number>;
  failedStep?: number | null;
  onStop: () => void;
  isComplete?: boolean;
  onViewResults?: () => void;
  stepSubLabels?: Record<number, string>;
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
  activeStep,
  completedSteps,
  failedStep = null,
  onStop,
  isComplete = false,
  onViewResults,
  stepSubLabels,
}: AutoRunProgressOverlayProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const hasFailed = failedStep !== null;
  const completed = new Set(completedSteps);
  const completedCount = steps.filter((_, index) => isComplete || completed.has(index)).length;
  const total = steps.length;
  const progress = total ? Math.round(completedCount * 100 / total) : 0;
  const progressLabel = `${arabicNumber.format(completedCount)} من ${arabicNumber.format(total)} مراحل مكتملة`;
  const title = hasFailed ? 'توقّف تشغيل المسار' : isComplete ? 'اكتمل تشغيل المسار' : 'جارٍ تشغيل المسار';

  return (
    <section className="office-panel office-auto-progress" aria-labelledby={headingId} dir="rtl">
      <header className="office-auto-progress-header">
        <div role="status">
          <h2 id={headingId} ref={headingRef} tabIndex={-1}>{title}</h2>
          <p>{progressLabel}</p>
        </div>
        {isComplete ? (onViewResults && <OfficeButton icon={ArrowLeft} onClick={onViewResults}>عرض النتائج</OfficeButton>) : (
          <OfficeButton secondary icon={hasFailed ? ArrowLeft : Square} onClick={onStop}>
            {hasFailed ? 'الرجوع للمرحلة' : 'إيقاف التشغيل التلقائي'}
          </OfficeButton>
        )}
      </header>
      <div className="office-auto-progress-track" role="progressbar" aria-label="تقدم التشغيل التلقائي"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={progressLabel}
        data-tone={hasFailed ? 'failed' : isComplete ? 'complete' : undefined}>
        <span style={{ inlineSize: progress + '%' }} />
      </div>
      <ol className="office-auto-progress-steps" aria-label="مراحل التشغيل">
        {steps.map(({ label }, index) => {
          const status = index === failedStep ? 'failed'
            : isComplete || completed.has(index) ? 'complete'
            : !hasFailed && index === activeStep ? 'current' : 'pending';
          return (
            <li key={index} data-status={status} aria-current={status === 'current' ? 'step' : undefined}>
              <span className="office-auto-progress-marker" aria-hidden="true">
                {status === 'complete' ? <Check size={16} />
                  : status === 'failed' ? <X size={16} /> : arabicNumber.format(index + 1)}
              </span>
              <div>
                <strong>{label}</strong>
                {stepSubLabels?.[index] && <small>{stepSubLabels[index]}</small>}
              </div>
              <span className="office-auto-progress-state">{statusLabels[status]}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
