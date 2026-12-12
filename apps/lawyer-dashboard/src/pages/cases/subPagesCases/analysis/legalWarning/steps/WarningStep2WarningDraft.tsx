import { useEffect } from 'react';
import {  parseWorkflowJobResult  } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import {
 hydrateStep,
 legalWarningThunks,
} from'../../../../../../redux/legalWarning/legalWarningSlice';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageNumberedList,
 AnalysisStageSectionCard,
 AnalysisStageTextEditor,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { useAnalysisDraftText } from'../../../../../../components/analysisWorkflow/useAnalysisDraftText';
import { LEGAL_WARNING_STEPS } from '../../../../../../components/analysisWorkflow/workflowConstants';

type TWarningStep2Props = {
 nextStep: () => void;
 selectedFacts: string[];
};

const WarningStep2LegalWarningBodyDraft = ({ nextStep, selectedFacts }: TWarningStep2Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 const aiJobsState = useAppSelector((s) => s.aiJobs);
 const classification = useAppSelector((s) => s.legalWarning.outputs[1]);
 const warningDraft = useAppSelector((s) => s.legalWarning.outputs[2]);
 const stepType = 'LegalWarningBodyDraft';
 const job = aiJobsState.jobs[stepType];
 const submission = readAiJobSubmission(aiJobsState, caseId, stepType);

 const workflowId = useAppSelector(s => s.legalWarning.workflowId);
 const lastSavedAt = useAppSelector(s => s.legalWarning.lastSavedAt);
 const lastSaved = lastSavedAt
 ? new Date(lastSavedAt).toLocaleTimeString('ar-EG', { hour:'2-digit', minute:'2-digit' })
 : null;

 const isReadOnly = useAppSelector(s => s.legalWarning.isReadOnly);
 const { text, changeText, isSaving, saveFailed, retrySave } = useAnalysisDraftText(
   workflowId, warningDraft?.warningBody, async value => {
     if (!workflowId || !warningDraft) return;
     await dispatch(legalWarningThunks.saveDraftStep({
       routeId: workflowId,
       stepNumber: 2,
       payload: { ...warningDraft, warningBody: value },
     })).unwrap();
   },
 );
 const canAdvance = isReadOnly || (Boolean(text.trim()) && !isSaving && !saveFailed);

 const isProcessingJob = job?.status ==='Queued' || job?.status ==='Processing';
 const isWaitingForHydration = job?.status ==='Completed' && !warningDraft;
 const isLoading = !submission?.errorMessage && (Boolean(submission) || isProcessingJob || isWaitingForHydration || (!job && !warningDraft));

 useEffect(() => {
 if (job?.status ==='Completed' && job.resultJson && !warningDraft) {
 try {
 const parsed = parseWorkflowJobResult(job.resultJson);
 dispatch(hydrateStep({ stepNumber: 2, result: parsed }));
 } catch { /* ignore */ }
 }
 }, [job?.status, job?.resultJson, warningDraft, dispatch]);

 useEffect(() => {
 if (warningDraft || job || submission || !caseId || !classification) return;
 dispatch(thunkSubmitAiJob({
 caseId,
 stepType,
 inputJson: buildAnalysisInput(caseId, selectedFacts, {
 warningType: classification.warningType,
 legalBasis: classification.legalBasis,
 obligationDetails: classification.obligationDetails,
 }),
 }));
 }, [warningDraft, job, submission, caseId, classification, dispatch, selectedFacts]);

 const handleRetry = () => {
 if (!caseId || !classification) return;
 dispatch(thunkSubmitAiJob({
 caseId,
 stepType,
 inputJson: buildAnalysisInput(caseId, selectedFacts, {
 warningType: classification.warningType,
 legalBasis: classification.legalBasis,
 obligationDetails: classification.obligationDetails,
 }),
 }));
 };

 return (
 <UnifiedStepShell
 isLoading={isLoading}
 hasFailed={Boolean(submission?.errorMessage) || job?.status === 'Failed'}
 errorMessage={submission?.errorMessage || job?.errorMessage || 'تعذّر صياغة الإنذار. أعد المحاولة.'}
 onRetry={handleRetry}
 loadingTitle="جاري صياغة متن الإنذار الرسمي..."
 loadingSubtitle="يعمل النظام على صياغة نص الإنذار بأسلوب قانوني رسمي استنادًا إلى التصنيف والأساس القانوني."
 steps={LEGAL_WARNING_STEPS}
 currentStepIndex={1}
 title="صياغة متن الإنذار"
 sidebar={
 <>
 <AnalysisStageSidebarCard
 label={isSaving ? 'جارٍ الحفظ…' : 'النقاط المستخرجة'}
 value={warningDraft?.keyPoints?.length ?? 0}
 valueClassName="text-5xl"
 description={lastSaved ? `آخر حفظ ${lastSaved}` :"تمت صياغة متن الإنذار. يمكنك الانتقال لتجميع الوثيقة النهائية."}
 />
 <AnalysisStageActionButton
 label="الانتقال للإنذار النهائي"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 disabled={!canAdvance}
 />
 </>
 }
 >
 <AnalysisStageTextEditor label="متن الإنذار" value={text} readOnly={isReadOnly || !workflowId}
   saveFailed={saveFailed} onChange={changeText} retrySave={retrySave} />

	 {(warningDraft?.keyPoints ?? []).length > 0 && (
	 <AnalysisStageSectionCard label="النقاط الرئيسية">
	 <AnalysisStageNumberedList items={warningDraft?.keyPoints ?? []} />
	 </AnalysisStageSectionCard>
	 )}
 </UnifiedStepShell>
 );
};

export default WarningStep2LegalWarningBodyDraft;
