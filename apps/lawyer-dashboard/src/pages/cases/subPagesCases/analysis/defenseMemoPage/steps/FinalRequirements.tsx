import ReviewList from '../../../../../../components/analysisWorkflow/ReviewList';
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
  caseFacts: string;
  nextStep: () => void;
  backToDefenses: () => void;
  excludedIds: string[];
  selectedDefenses: FinalRequirementsDefenseSelection;
  onToggleRequest: (id: string) => void;
  readOnly: boolean;
};

export default function FinalRequirements({ caseId, caseFacts, nextStep, backToDefenses, excludedIds, selectedDefenses, onToggleRequest, readOnly }: FinalRequirementsProps) {
  const dispatch = useAppDispatch();
  const output = useAppSelector(state => state.smartAnalysis.outputs[4]);
  const requestJob = useAppSelector(state => state.aiJobs.jobs.FinalRequirements);
  const submission = useAppSelector(state => readOnly ? undefined : readAiJobSubmission(state.aiJobs, caseId, 'FinalRequirements'));
  const balance = useAppSelector(state => state.subscription.aiPointBalance);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const job = !readOnly && requestJob?.caseId === caseId ? requestJob : undefined;
  const finalPrayers = output?.finalPrayers ?? [];
  const selectedCount = finalPrayers.filter(prayer => !excludedIds.includes(prayer.id)).length;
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
      inputJson: JSON.stringify({ caseId, caseFacts, selectedDefenses }),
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
        title="الطلبات الختامية"
        sidebar={finalPrayers.length ? (
          <>
            <div className="review-summary" role="status">
              <h3>الطلبات في المذكرة</h3>
              <strong>{selectedCount.toLocaleString('ar-EG')} من {finalPrayers.length.toLocaleString('ar-EG')}</strong>
            </div>
            {!readOnly && (needsDefenses ? (
              <>
                <p>اختر دفعًا جاهزًا على الأقل لمراجعة المذكرة.</p>
                <OfficeButton secondary onClick={backToDefenses}>ارجع للدفوع</OfficeButton>
              </>
            ) : (
              <>
                <p>{selectedCount ? 'راجع الدفوع والطلبات معًا قبل صياغة المذكرة.' : 'اختر طلبًا واحدًا على الأقل للمتابعة.'}</p>
                <OfficeButton onClick={nextStep} icon={ArrowLeft} disabled={selectedCount === 0}>راجع محتوى المذكرة</OfficeButton>
              </>
            ))}
          </>
        ) : undefined}
      >
        {finalPrayers.length ? (
          <ReviewList items={finalPrayers} column="الطلبات" searchLabel="ابحث في الطلبات"
            selectedLabel="المختارة" excludedLabel="المستبعدة"
            isSelected={prayer => !excludedIds.includes(prayer.id)}
            searchText={(prayer, index) => `${index + 1} ${prayer.requestLevel} ${prayer.requestText}`}>
            {(prayer, index) => (
              <div className="office-memo-request-row review-row" key={prayer.id}>
                <span>{(index + 1).toLocaleString('ar-EG')}</span>
                <div>
                  {prayer.requestLevel && <strong>{prayer.requestLevel}</strong>}
                  <p>{prayer.requestText}</p>
                </div>
                <MemoInclusionControl label={`إدراج الطلب ${prayer.requestText} في المذكرة`}
                  included={!excludedIds.includes(prayer.id)} readOnly={readOnly}
                  onToggle={() => onToggleRequest(prayer.id)} />
              </div>
            )}
          </ReviewList>
        ) : (
          <div className="office-panel">
            <h2>الطلبات الختامية</h2>
            <p className="office-memo-muted">{needsDefenses ? 'اختر دفعًا جاهزًا على الأقل لتجهيز الطلبات.' : 'لا توجد طلبات في هذه المذكرة.'}</p>
            {!readOnly && <OfficeButton secondary onClick={backToDefenses}>ارجع للدفوع</OfficeButton>}
          </div>
        )}
      </UnifiedStepShell>
      {confirmRetry && (
        <AiPointConfirmDialog isOpen repeatIntent={repeatIntent} pointCost={job?.charge?.pointCost ?? 1}
          balance={balance} onCancel={() => setConfirmRetry(false)} onConfirm={retry} />
      )}
    </>
  );
}
