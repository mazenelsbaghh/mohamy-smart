import { LoadingState } from '@mohamy/shared-ui';
import WaitStatus from '../analysisWorkflow/WaitStatus';
import { useId } from 'react';
import { Check, CircleAlert, Info } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import type { WorkflowOpeningFailure } from '../../hooks/useWorkflowOrchestrator';
import { caseFileDestination, caseHistoryDestination } from '../../pages/cases/caseFileNavigation';
import { OfficeButton } from '../office/OfficeUI';
import '../analysisWorkflow/AnalysisStageLayout.css';
import '../analysisWorkflow/AutoRunProgressOverlay.css';
import './SmartAnalysisLoader.css';

export type LoaderStage = {
  id: string;
  label: string;
  status: 'pending' | 'active' | 'done';
};

interface SmartAnalysisLoaderProps {
  title?: string;
  subtitle?: string;
  steps?: string[];
  activeStepIndex?: number;
  stages?: LoaderStage[];
  showSafeNavigateBanner?: boolean;
  runId?: string | number | null;
  stageNumber?: number;
  hasConflict?: boolean;
  conflictMessage?: string;
  onRetry?: () => void;
  onReload?: () => void;
  jobStatus?: 'Queued' | 'Processing' | 'Completed' | 'Failed';
}

const stageDisplay = {
  pending: { status: 'pending', label: 'في الانتظار' },
  active: { status: 'current', label: 'جارية' },
  done: { status: 'complete', label: 'مكتملة' },
};

const workflowOpeningMessages = {
  restore: { title: 'تعذّر فتح المسار', description: 'جرّب تفتح المسار مرة تانية.', retry: true, history: false },
  start: { title: 'تعذّر تأكيد بدء المسار', description: 'ارجع لملف القضية وراجع المسارات المحفوظة.', retry: false, history: false },
  'snapshot-load': { title: 'تعذّر فتح النسخة المحفوظة', description: 'جرّب تحميل النسخة مرة تانية.', retry: true, history: true },
  'snapshot-unavailable': {
    title: 'النسخة المحفوظة غير متاحة', description: 'ارجع للنسخ السابقة في ملف القضية.', retry: false, history: true,
  },
} satisfies Record<WorkflowOpeningFailure, { title: string; description: string; retry: boolean; history: boolean }>;

function WorkflowOpeningError({ failure, onRetry }: { failure: WorkflowOpeningFailure; onRetry?: () => void }) {
  const headingId = useId();
  const { id } = useParams();
  const { state } = useLocation();
  const message = workflowOpeningMessages[failure];
  const destination = id && (message.history ? caseHistoryDestination(id, state) : caseFileDestination(id, state));

  return (
    <section className="office-panel office-analysis-stage-error" aria-labelledby={headingId}>
      <div className="office-panel-head">
        <h2 id={headingId}>{message.title}</h2>
        <CircleAlert size={21} aria-hidden />
      </div>
      <p role="alert">{message.description}</p>
      <div className="office-analysis-error-actions">
        {message.retry && onRetry && <OfficeButton onClick={onRetry}>إعادة المحاولة</OfficeButton>}
        {destination && <Link className="office-secondary" {...destination}>
          {message.history ? 'العودة للنسخ السابقة' : 'العودة لملف القضية'}
        </Link>}
      </div>
    </section>
  );
}

export function WorkflowOpeningLoader({ failure, onRetry }: { failure?: WorkflowOpeningFailure | null; onRetry?: () => void }) {
  if (failure) return <WorkflowOpeningError failure={failure} onRetry={onRetry} />;

  return (
    <div role="progressbar" aria-label="جارٍ تجهيز مساحة العمل">
      <LoadingState variant="text" message="جارٍ استرجاع بيانات القضية." />
    </div>
  );
}

export default function SmartAnalysisLoader({
  title,
  subtitle = 'ستظهر النتيجة هنا عند اكتمال المعالجة.',
  steps = [],
  activeStepIndex,
  stages,
  showSafeNavigateBanner = true,
  hasConflict,
  conflictMessage,
  onRetry,
  onReload,
  jobStatus,
}: SmartAnalysisLoaderProps) {
  const headingId = useId();
  const isRunning = jobStatus === 'Queued' || jobStatus === 'Processing';

  if (jobStatus === 'Failed' || (hasConflict && !isRunning)) {
    return (
      <section className="office-panel office-analysis-stage-error" aria-labelledby={headingId} dir="rtl">
        <div className="office-panel-head">
          <h2 id={headingId}>{hasConflict ? 'حدث تعارض' : 'فشل التحليل'}</h2>
          <CircleAlert size={21} aria-hidden />
        </div>
        <p role="alert">{conflictMessage || (hasConflict
          ? 'حدث تعارض في تحديث سير العمل. يرجى إعادة المحاولة.'
          : 'تعذّر إكمال التحليل. أعد المحاولة.')}</p>
        {(onRetry || onReload) && (
          <div className="office-analysis-error-actions">
            {onRetry && <OfficeButton onClick={onRetry}>إعادة المحاولة</OfficeButton>}
            {onReload && <OfficeButton secondary onClick={onReload}>إعادة التحميل</OfficeButton>}
          </div>
        )}
      </section>
    );
  }

  const progressStages = stages?.length ? stages : steps.map<LoaderStage>((label, index) => ({
    id: String(index),
    label,
    status: activeStepIndex === undefined || index > activeStepIndex
      ? 'pending'
      : index === activeStepIndex ? 'active' : 'done',
  }));
  const isReconnecting = hasConflict && jobStatus === 'Queued';
  const activeLabel = progressStages.find(stage => stage.status === 'active')?.label;
  const displayTitle = title ?? activeLabel ?? 'جارٍ تحليل البيانات';

  return (
    <section className="office-panel office-analysis-loading" aria-labelledby={headingId} dir="rtl">
      <div role="status">
        <h2 id={headingId}>{isReconnecting ? 'جارٍ إعادة الاتصال بالتحليل' : displayTitle}</h2>
        <WaitStatus queued={jobStatus === 'Queued'} />
        <p>{isReconnecting ? 'جارٍ استرجاع حالة التحليل السابق.' : subtitle}</p>
      </div>
      <div className="office-auto-progress-track office-analysis-loading-track" role="progressbar" aria-labelledby={headingId}>
        <span aria-hidden />
      </div>
      {progressStages.length > 0 && (
        <ol className="office-auto-progress-steps" aria-label="مراحل المعالجة">
          {progressStages.map(({ id, label, status }, index) => (
            <li key={id} data-status={stageDisplay[status].status} aria-current={status === 'active' ? 'step' : undefined}>
              <span className="office-auto-progress-marker" aria-hidden>
                {status === 'done' ? <Check size={16} /> : (index + 1).toLocaleString('ar-EG')}
              </span>
              <strong>{label}</strong>
              <span className="office-auto-progress-state">{stageDisplay[status].label}</span>
            </li>
          ))}
        </ol>
      )}
      {showSafeNavigateBanner && (
        <p className="office-analysis-loading-note">
          <Info size={17} aria-hidden />
          <span>التحليل هيكمل لو انتقلت لصفحة تانية. هننبّهك لما يخلص.</span>
        </p>
      )}
    </section>
  );
}
