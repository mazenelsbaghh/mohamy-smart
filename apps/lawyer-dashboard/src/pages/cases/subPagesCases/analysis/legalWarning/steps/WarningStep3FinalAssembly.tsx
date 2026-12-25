import WorkflowDraftReview from '../../../../../../components/analysisWorkflow/WorkflowDraftReview';
import {  parseWorkflowJobResult  } from"@mohamy/shared-utils";
import { useEffect } from'react';
import { useParams } from'react-router-dom';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import { hydrateStep } from'../../../../../../redux/legalWarning/legalWarningSlice';
import { UnifiedStepShell } from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { legalWarningThunks } from'../../../../../../redux/legalWarning/legalWarningSlice';
import { LEGAL_WARNING_STEPS } from '../../../../../../components/analysisWorkflow/workflowConstants';

type TWarningStep3Props = {
 prevStep: () => void;
 selectedFacts: string[];
};

const WarningStep3FinalAssembly = ({ selectedFacts, prevStep }: TWarningStep3Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 const aiJobsState = useAppSelector((s) => s.aiJobs);
 const workflow = useAppSelector(s => s.legalWarning);
 const warningDraft = workflow.outputs[2];
 const finalDocument = workflow.outputs[3];
 const stepType = 'LegalWarningAssembly';
 const job = aiJobsState.jobs[stepType];
 const submission = readAiJobSubmission(aiJobsState, caseId, stepType);
 const isProcessingJob = job?.status ==='Queued' || job?.status ==='Processing';
 const isWaitingForHydration = job?.status ==='Completed' && !finalDocument;
 const isLoading = !submission?.errorMessage && (Boolean(submission) || isProcessingJob || isWaitingForHydration || (!job && !finalDocument));

 useEffect(() => {
 if (job?.status ==='Completed' && job.resultJson && !finalDocument) {
 try {
 const parsed = parseWorkflowJobResult(job.resultJson);
 dispatch(hydrateStep({ stepNumber: 3, result: parsed }));
 } catch { /* ignore */ }
 }
 }, [job?.status, job?.resultJson, finalDocument, dispatch]);

 useEffect(() => {
 if (workflow.isReadOnly || finalDocument || job || submission || !caseId || !warningDraft) return;
 dispatch(thunkSubmitAiJob({
 caseId,
 stepType,
 inputJson: buildAnalysisInput(caseId, selectedFacts, { warningBody: warningDraft.warningBody }),
 }));
 }, [finalDocument, job, submission, caseId, warningDraft, dispatch, selectedFacts, workflow.isReadOnly]);

 const handleRetry = () => {
 if (!caseId || !warningDraft) return;
 dispatch(thunkSubmitAiJob({
 caseId,
 stepType,
 inputJson: buildAnalysisInput(caseId, selectedFacts, { warningBody: warningDraft.warningBody }),
 }));
 };

 const workflowId = workflow.workflowId;

 return (
 <UnifiedStepShell
 isLoading={isLoading && !finalDocument}
 hasFailed={(Boolean(submission?.errorMessage) || job?.status === 'Failed') && !finalDocument}
 errorMessage={submission?.errorMessage || job?.errorMessage || 'تعذّر تجميع الإنذار النهائي. أعد المحاولة.'}
 onRetry={handleRetry}
 loadingTitle="جاري تجميع الإنذار الرسمي النهائي..."
 loadingSubtitle="يقوم النظام بتجميع وتنسيق الإنذار في صيغته الرسمية النهائية الجاهزة للتسليم."
 steps={LEGAL_WARNING_STEPS}
 currentStepIndex={2}
 >
  {finalDocument && (
   <WorkflowDraftReview run={workflow.runId ?? workflow.workflowId ?? caseId}
    key={workflow.snapshotId ?? workflow.runId ?? workflow.workflowId}
    title="الإنذار الرسمي النهائي"
    name="إنذار"
    caseId={caseId}
    html={finalDocument.documentText ?? ''}
    lastSavedAt={workflow.lastSavedAt}
    previousStage={workflow.isReadOnly ? undefined : { label: 'العودة إلى صياغة المتن', onBack: prevStep }}
    onSave={!workflow.isReadOnly && workflowId != null ? async html => {
      await dispatch(legalWarningThunks.saveDraftStep({
        routeId: workflowId,
        stepNumber: 3,
        payload: { ...finalDocument, documentText: html },
      })).unwrap();
    } : undefined}
   />
  )}
 </UnifiedStepShell>
 );
};

export default WarningStep3FinalAssembly;
