import type { FC, ReactNode } from 'react';
import { CircleAlert, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import SmartAnalysisLoader from '../skeleton/SmartAnalysisLoader';
import { AiPointChargeStatus, AiPointCostBadge } from '../aiPoints';
import { OfficeButton } from '../office/OfficeUI';
import type { AiChargeMetadata } from '../../redux/aiJobs/aiPointTypes';
import './AnalysisStageLayout.css';

export type AnalysisStepShellProps = {
  isLoading: boolean;
  hasFailed: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  loadingTitle?: string;
  loadingSubtitle?: string;
  steps?: string[];
  currentStepIndex?: number;
  children: ReactNode;
  charge?: AiChargeMetadata | null;
};

export const AnalysisStepFailure: FC<Pick<AnalysisStepShellProps, 'errorMessage' | 'onRetry' | 'charge'>> = ({
  errorMessage,
  onRetry,
  charge,
}) => {
  const needsSubscription = /اشتراك|رصيد|نقاط/.test(errorMessage ?? '');
  return (
    <section className="office-panel office-analysis-stage-error">
      <div className="office-panel-head">
        <h2>{needsSubscription ? 'راجع الاشتراك والنقاط' : 'تعذّر إكمال المرحلة'}</h2>
        <CircleAlert size={21} aria-hidden />
      </div>
      <p role="alert">{errorMessage || 'تعذّر على الذكاء الاصطناعي معالجة البيانات. أعد المحاولة أو راجع الوقائع.'}</p>
      {charge && <div className="office-analysis-error-charge"><AiPointChargeStatus charge={charge} /></div>}
      {(needsSubscription || onRetry) && (
        <div className="office-analysis-error-actions">
          {needsSubscription && <Link className="office-primary" to="/subscription">عرض الباقات والنقاط</Link>}
          {onRetry && <OfficeButton icon={RotateCcw} secondary={needsSubscription} onClick={onRetry}>إعادة المحاولة</OfficeButton>}
        </div>
      )}
    </section>
  );
};

export const AnalysisStepShell: FC<AnalysisStepShellProps> = ({
  isLoading,
  hasFailed,
  errorMessage,
  onRetry,
  loadingTitle,
  loadingSubtitle,
  steps,
  currentStepIndex,
  children,
  charge,
}) => {
  if (isLoading) {
    return (
      <SmartAnalysisLoader 
        title={loadingTitle} 
        subtitle={loadingSubtitle} 
        steps={steps}
        activeStepIndex={currentStepIndex}
      />
    );
  }

  if (hasFailed) {
    return <AnalysisStepFailure errorMessage={errorMessage} onRetry={onRetry} charge={charge} />;
  }

  return (
    <>
      <div className="mb-3">
        <AiPointCostBadge charge={charge} />
      </div>
      {children}
    </>
  );
};
