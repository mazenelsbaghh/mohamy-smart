import { useEffect } from 'react';
import { parseWorkflowJobResult } from "@mohamy/shared-utils";
import { useParams } from 'react-router-dom';
import { IoArrowBackOutline } from 'react-icons/io5';
import { useAppDispatch, useAppSelector } from '../../../../../../hooks/reduxHooks';
import thunkSubmitAiJob from '../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import {
  adminComplaintThunks,
  hydrateStep,
} from '../../../../../../redux/adminComplaint/adminComplaintSlice';
import {
  UnifiedStepShell,
  AnalysisStageActionButton,
  AnalysisStageNumberedList,
  AnalysisStageSectionCard,
  AnalysisStageTextEditor,
  AnalysisStageSidebarCard,
} from '../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from '../../../../../../components/analysisWorkflow/analysisFacts';
import { useAnalysisDraftText } from '../../../../../../components/analysisWorkflow/useAnalysisDraftText';
import { ADMIN_COMPLAINT_STEPS } from '../../../../../../components/analysisWorkflow/workflowConstants';

type TComplaintStep2Props = {
  nextStep: () => void;
  selectedFacts: string[];
};

const ComplaintStep2FactsDraft = ({ nextStep, selectedFacts }: TComplaintStep2Props) => {
  const { id: caseId } = useParams<{ id: string }>();
  const dispatch = useAppDispatch();
  const aiJobsState = useAppSelector((s) => s.aiJobs);
  const { outputs } = useAppSelector((s) => s.adminComplaint);
  const classification = outputs[1];
  const factsDraft = outputs[2];
  const keyFacts = factsDraft?.keyFacts ?? [];
  const stepType = 'AdminComplaintFacts';
  const job = aiJobsState.jobs[stepType];
  const submission = readAiJobSubmission(aiJobsState, caseId, stepType);

  const workflowId = useAppSelector(s => s.adminComplaint.workflowId);
  const lastSavedAt = useAppSelector(s => s.adminComplaint.lastSavedAt);
  const lastSaved = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
    : null;

  const isReadOnly = useAppSelector(s => s.adminComplaint.isReadOnly);
  const { text, changeText, isSaving, saveFailed, retrySave } = useAnalysisDraftText(
    workflowId, factsDraft?.factsSummary, async value => {
      if (!workflowId || !factsDraft) return;
      await dispatch(adminComplaintThunks.saveDraftStep({
        routeId: workflowId,
        stepNumber: 2,
        payload: { ...factsDraft, factsSummary: value },
      })).unwrap();
    },
  );
  const canAdvance = isReadOnly || (Boolean(text.trim()) && !isSaving && !saveFailed);

  const isProcessingJob = job?.status === 'Queued' || job?.status === 'Processing';
  const isWaitingForHydration = job?.status === 'Completed' && !factsDraft;
  const isLoading = !submission?.errorMessage && (Boolean(submission) || isProcessingJob || isWaitingForHydration || (!job && !factsDraft));
  const hasFailed = Boolean(submission?.errorMessage) || job?.status === 'Failed';

  useEffect(() => {
    if (job?.status === 'Completed' && job.resultJson && !factsDraft) {
      try {
        const parsed = parseWorkflowJobResult(job.resultJson);
        dispatch(hydrateStep({ stepNumber: 2, result: parsed }));
      } catch { /* ignore */ }
    }
  }, [job?.status, job?.resultJson, factsDraft, dispatch]);

  useEffect(() => {
    if (factsDraft || job || submission || !caseId || !classification) return;
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType,
      inputJson: buildAnalysisInput(caseId, selectedFacts),
    }));
  }, [factsDraft, job, submission, caseId, classification, dispatch, selectedFacts]);

  const handleRetry = () => {
    if (!caseId || !classification) return;
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType,
      inputJson: buildAnalysisInput(caseId, selectedFacts),
    }));
  };

  return (
    <UnifiedStepShell
      isLoading={isLoading}
      hasFailed={hasFailed}
      errorMessage={submission?.errorMessage || job?.errorMessage || 'تعذّر صياغة الوقائع. أعد المحاولة أو راجع الوقائع المُدخلة.'}
      onRetry={handleRetry}
      loadingTitle="جاري صياغة وتسلسل الوقائع..."
      loadingSubtitle="يتم استخراج الوقائع من المستندات وصياغتها بترتيب زمني يتناسب مع الجهة الإدارية."
      steps={ADMIN_COMPLAINT_STEPS}
      currentStepIndex={1}
      title="صياغة وقائع الشكوى"
      sidebar={
        <>
          <AnalysisStageSidebarCard
            label={isSaving ? 'جارٍ الحفظ…' : 'وقائع مستخرجة'}
            value={keyFacts.length}
            valueClassName="text-5xl"
            description={lastSaved ? `آخر حفظ ${lastSaved}` : "تمت صياغة الوقائع. الخطوة التالية هي ربط هذه الوقائع بالمخالفات والأضرار الواقعة."}
          />
          <AnalysisStageActionButton
            label="تحليل المخالفات الإدارية"
            icon={IoArrowBackOutline}
            onClick={nextStep}
            disabled={!canAdvance}
          />
        </>
      }
    >
      <AnalysisStageTextEditor label="سرد وقائع الشكوى" value={text} readOnly={isReadOnly || !workflowId}
        saveFailed={saveFailed} onChange={changeText} retrySave={retrySave} />

      {keyFacts.length > 0 && (
        <AnalysisStageSectionCard label="النقاط الزمنية والمحورية في الوقائع">
          <AnalysisStageNumberedList items={keyFacts} />
        </AnalysisStageSectionCard>
      )}
    </UnifiedStepShell>
  );
};

export default ComplaintStep2FactsDraft;
