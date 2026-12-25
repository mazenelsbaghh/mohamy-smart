import WorkflowDraftReview from '../../../../../../components/analysisWorkflow/WorkflowDraftReview';
import { parseWorkflowJobResult } from "@mohamy/shared-utils";
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../../../../../hooks/reduxHooks';
import thunkSubmitAiJob from '../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import { hydrateStep, adminComplaintThunks } from '../../../../../../redux/adminComplaint/adminComplaintSlice';
import { UnifiedStepShell } from '../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from '../../../../../../components/analysisWorkflow/analysisFacts';
import { ADMIN_COMPLAINT_STEPS } from '../../../../../../components/analysisWorkflow/workflowConstants';

type TComplaintStep5Props = {
  prevStep: () => void;
  selectedFacts: string[];
};

const ComplaintStep5FinalAssembly = ({ selectedFacts, prevStep }: TComplaintStep5Props) => {
  const { id: caseId } = useParams<{ id: string }>();
  const dispatch = useAppDispatch();
  const aiJobsState = useAppSelector((s) => s.aiJobs);
  const workflow = useAppSelector(s => s.adminComplaint);
  const requestsDraft = workflow.outputs[4];
  const finalDocument = workflow.outputs[5];
  const stepType = 'AdminComplaintAssembly';
  const job = aiJobsState.jobs[stepType];
  const submission = readAiJobSubmission(aiJobsState, caseId, stepType);
  const isProcessingJob = job?.status === 'Queued' || job?.status === 'Processing';
  const isWaitingForHydration = job?.status === 'Completed' && !finalDocument;
  const isLoading = !submission?.errorMessage && (Boolean(submission) || isProcessingJob || isWaitingForHydration || (!job && !finalDocument));
  const hasFailed = Boolean(submission?.errorMessage) || job?.status === 'Failed';

  useEffect(() => {
    if (job?.status === 'Completed' && job.resultJson && !finalDocument) {
      try {
        const parsed = parseWorkflowJobResult(job.resultJson);
        dispatch(hydrateStep({ stepNumber: 5, result: parsed }));
      } catch { /* ignore */ }
    }
  }, [job?.status, job?.resultJson, finalDocument, dispatch]);

  useEffect(() => {
    if (workflow.isReadOnly || finalDocument || job || submission || !caseId || !requestsDraft) return;
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType,
      inputJson: buildAnalysisInput(caseId, selectedFacts),
    }));
  }, [finalDocument, job, submission, caseId, requestsDraft, dispatch, selectedFacts, workflow.isReadOnly]);

  const handleRetry = () => {
    if (!caseId || !requestsDraft) return;
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType,
      inputJson: buildAnalysisInput(caseId, selectedFacts),
    }));
  };

  const workflowId = workflow.workflowId;

 return (
    <UnifiedStepShell
      isLoading={isLoading && !finalDocument}
      hasFailed={hasFailed && !finalDocument}
      errorMessage={submission?.errorMessage || job?.errorMessage || 'تعذّر إعداد المسودة النهائية. أعد المحاولة.'}
      onRetry={handleRetry}
      loadingTitle="جاري تجميع مسودة الشكوى الذكية..."
      loadingSubtitle="يقوم النظام بكتابة وتنسيق المذكرة النهائية وتضمين الوقائع والمخالفات والطلبات."
      steps={ADMIN_COMPLAINT_STEPS}
      currentStepIndex={4}
 >
  {finalDocument && (
   <WorkflowDraftReview run={workflow.runId ?? workflow.workflowId ?? caseId}
    key={workflow.snapshotId ?? workflow.runId ?? workflow.workflowId}
    title="المسودة النهائية للشكوى"
    name="شكوى"
    caseId={caseId}
    html={finalDocument.documentText ?? ''}
    lastSavedAt={workflow.lastSavedAt}
    previousStage={workflow.isReadOnly ? undefined : { label: 'العودة إلى الطلبات', onBack: prevStep }}
    onSave={!workflow.isReadOnly && workflowId != null ? async html => {
      await dispatch(adminComplaintThunks.saveDraftStep({
        routeId: workflowId,
        stepNumber: 5,
        payload: { ...finalDocument, documentText: html },
      })).unwrap();
    } : undefined}
   />
  )}
 </UnifiedStepShell>
 );
};

export default ComplaintStep5FinalAssembly;
