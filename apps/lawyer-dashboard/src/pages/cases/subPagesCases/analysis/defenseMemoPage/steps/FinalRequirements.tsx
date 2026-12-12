import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../../../../../../hooks/reduxHooks';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import thunkSubmitAiJob from '../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import type { AiRepeatIntent } from '../../../../../../redux/aiJobs/aiPointTypes';
import { UnifiedStepShell } from '../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { AiPointConfirmDialog } from '../../../../../../components/aiPoints';
import { OfficeButton } from '../../../../../../components/office/OfficeUI';
import MemoInclusionControl from './MemoInclusionControl';
import type { FinalRequirementsDefenseSelection } from '../memoDefenses';

type FinalRequirementsProps = {
  caseId: string;
  nextStep: () => void;
  backToDefenses: () => void;
  excludedIds: string[];
  selectedDefenses: FinalRequirementsDefenseSelection;
  onToggleRequest: (id: string) => void;
  readOnly: boolean;
};

export default function FinalRequirements({ caseId, nextStep, backToDefenses, excludedIds, selectedDefenses, onToggleRequest, readOnly }: FinalRequirementsProps) {
  const dispatch = useAppDispatch();
  const output = useAppSelector(state => state.smartAnalysis.outputs[4]);
  const requestJob = useAppSelector(state => state.aiJobs.jobs.FinalRequirements);
  const submission = useAppSelector(state => readOnly ? undefined : readAiJobSubmission(state.aiJobs, caseId, 'FinalRequirements'));
  const balance = useAppSelector(state => state.subscription.aiPointBalance);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const job = !readOnly && requestJob?.caseId === caseId ? requestJob : undefined;
  const finalPrayers = output?.finalPrayers ?? [];
  const selectedCount = finalPrayers.filter(prayer => !excludedIds.includes(prayer.id)).length;
  const inclusionSummary = `${selectedCount.toLocaleString('ar-EG')} من ${finalPrayers.length.toLocaleString('ar-EG')} في المذكرة`;
  const isLoading = Boolean(submission && !submission.errorMessage) || job?.status === 'Queued' || job?.status === 'Processing';
  const repeatIntent: AiRepeatIntent = job?.status === 'Completed' ? 'RegenerateAfterSuccess' : 'RetryAfterFailure';
  const hasFailed = Boolean(submission?.errorMessage) || job?.status === 'Failed' || job?.status === 'Completed';
  const needsDefenses = !readOnly && selectedDefenses.length === 0;

  const retry = () => {
    if (isLoading || readOnly || needsDefenses) return;
    setConfirmRetry(false);
    void dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'FinalRequirements',
      inputJson: JSON.stringify({ caseId, selectedDefenses }),
      ...(job && { repeatIntent, confirmationAcceptedAt: new Date().toISOString() }),
    }));
  };

  return (
    <>
      <UnifiedStepShell
        isLoading={isLoading && !finalPrayers.length}
        hasFailed={hasFailed && !finalPrayers.length && !needsDefenses}
        errorMessage={submission?.errorMessage || job?.errorMessage || 'تعذّر تجهيز الطلبات الختامية. أعد المحاولة.'}
        onRetry={readOnly || needsDefenses ? undefined : job ? () => setConfirmRetry(true) : retry}
        charge={job?.charge}
        loadingTitle="جارٍ إعداد الطلبات الختامية…"
        loadingSubtitle="ستظهر الطلبات هنا لاختيار ما تريد تضمينه في المذكرة."
        steps={[]}
      >
        <section className="office-panel office-memo-stage">
          <div className="office-panel-head">
            <h2>الطلبات الختامية</h2>
            {finalPrayers.length > 0 && (
              <span className="office-memo-muted" role="status">
                {inclusionSummary}
              </span>
            )}
          </div>
          {finalPrayers.length ? (
            <div className="office-memo-choices">
              {finalPrayers.map(prayer => (
                <div className="office-memo-request-row" key={prayer.id}>
                  <div>
                    {prayer.requestLevel && <strong>{prayer.requestLevel}</strong>}
                    <p>{prayer.requestText}</p>
                  </div>
                  <MemoInclusionControl label={`إدراج الطلب ${prayer.requestText} في المذكرة`}
                    included={!excludedIds.includes(prayer.id)} readOnly={readOnly}
                    onToggle={() => onToggleRequest(prayer.id)} />
                </div>
              ))}
            </div>
          ) : (
            <p className="office-memo-muted">{needsDefenses ? 'اختر دفعًا جاهزًا على الأقل لتجهيز الطلبات.' : 'لا توجد طلبات في هذه المذكرة.'}</p>
          )}
          {!readOnly && (
            <div className="office-memo-stage-footer office-memo-choice-actions">
              {needsDefenses ? (
                <>
                  {finalPrayers.length > 0 && <p className="office-memo-muted">اختر دفعًا جاهزًا على الأقل لمراجعة المذكرة.</p>}
                  <OfficeButton secondary onClick={backToDefenses}>ارجع للدفوع</OfficeButton>
                </>
              ) : finalPrayers.length ? (
                <>
                  {selectedCount === 0 && <p className="office-memo-muted">اختر طلبًا واحدًا على الأقل للمتابعة.</p>}
                  {selectedCount > 0 && finalPrayers.length > 3 && (
                    <span className="office-memo-muted office-memo-footer-count" aria-hidden>{inclusionSummary}</span>
                  )}
                  <OfficeButton onClick={nextStep} icon={ArrowLeft} disabled={selectedCount === 0}>راجع محتوى المذكرة</OfficeButton>
                </>
              ) : <OfficeButton secondary onClick={backToDefenses}>ارجع للدفوع</OfficeButton>}
            </div>
          )}
        </section>
      </UnifiedStepShell>
      {confirmRetry && (
        <AiPointConfirmDialog isOpen repeatIntent={repeatIntent} pointCost={job?.charge?.pointCost ?? 1}
          balance={balance} onCancel={() => setConfirmRetry(false)} onConfirm={retry} />
      )}
    </>
  );
}
