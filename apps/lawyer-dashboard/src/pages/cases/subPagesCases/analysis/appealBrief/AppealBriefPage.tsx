import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { resetAppealBrief, appealBriefThunks, restoreAppealBriefSnapshot } from '../../../../../redux/appealBrief/appealBriefSlice';
import AppealStep1JudgmentData from './steps/AppealStep1JudgmentData';
import AppealStep2Analysis from './steps/AppealStep2Analysis';
import AppealStep3Grounds from './steps/AppealStep3Grounds';
import AppealStep4Requests from './steps/AppealStep4Requests';
import AppealStep5LegalBasis from './steps/AppealStep5LegalBasis';
import AppealStep6Assembly from './steps/AppealStep6Assembly';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { WorkflowDraftExitContext } from '../../../../../components/analysisWorkflow/workflowDraftExit';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { APPEAL_BRIEF_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';

const APPEAL_JOB_STEP_MAP = {
  AppealBriefJudgmentData: 1,
  AppealBriefReasoningAnalysis: 2,
  AppealBriefGrounds: 3,
  AppealBriefRequests: 4,
  AppealBriefLegalBasis: 5,
  AppealBriefAssembly: 6,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'AppealBriefJudgmentData',
  2: 'AppealBriefReasoningAnalysis',
  3: 'AppealBriefGrounds',
  4: 'AppealBriefRequests',
  5: 'AppealBriefLegalBasis',
  6: 'AppealBriefAssembly',
} as const;

const AppealBriefPage = () => {
  const {
    active,
    openStageFromContent,
    draftExit,
    stageFocus,
    nextStep,
    prevStep,
    handleTabChange,
    caseId,
    isReadOnly,
    workflowState,
    singleCase,
    caseFacts,
    setCaseFacts,
    selectedFacts,
    setSelectedFacts,
    handleManualSave,
    isLoading,
    openingFailure,
    retryOpening,
    isSavingStep,
    isAutoSaving,
    autoSaveError,
    lastSavedAt,
    isClickableTab,
    handleAdvanceStage,
    isAutoRunning,
    startAutoRun,
    stopAutoRun,
    autoRunCompletedSteps,
    autoRunJustCompleted,
    autoRunFailedStep,
    dismissAutoRunOverlay,
  } = useWorkflowOrchestrator({
    sliceSelector: (s: RootState) => s.appealBrief,
    thunks: appealBriefThunks,
    restoreSnapshot: restoreAppealBriefSnapshot,
    resetWorkflow: resetAppealBrief,
    workflowPrefix: 'appeal',
    maxSteps: 6,
    editorSavesFinalDraft: true,
    steps: APPEAL_BRIEF_STEP_DEFS,
    jobStepMap: APPEAL_JOB_STEP_MAP,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
    onAutoRunComplete: () => { sileo.success({ title: 'اكتملت جميع مراحل صحيفة الاستئناف بنجاح' }); },
    onAutoRunError: (step, error) => { sileo.error({ title: error ?? `فشل التشغيل التلقائي في المرحلة ${step}` }); },
    onError: (error) => { sileo.error({ title: typeof error === 'string' ? error : 'تعذر إتمام العملية' }); },
  });

  const judgmentData = workflowState.outputs[1];

  const advanceToNextStep = useCallback(() => {
    handleAdvanceStage(active, active + 1);
  }, [active, handleAdvanceStage]);

  const renderedStep = [
    <AnalysisFactsSelectionStep
      key="facts"
      caseId={caseId}
      facts={caseFacts}
      setFacts={setCaseFacts}
      selectedFacts={selectedFacts}
      setSelectedFacts={setSelectedFacts}
      sidebarDescription="اعتمد الوقائع أو مقتطفات الحكم والأسباب الأكثر أهمية ليتم استخدامها كمرجع ثابت أثناء كتابة الطعن."
      startLabel="بدء استخراج بيانات الحكم"
      continueLabel={judgmentData ? 'الانتقال إلى بيانات الحكم' : 'بدء استخراج بيانات الحكم'}
      onStart={nextStep}
      onRunAll={() => startAutoRun(0)}
      isAutoRunning={isAutoRunning}
      estimatedSteps={6}
    />,
    <AppealStep1JudgmentData key="step1" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <AppealStep2Analysis key="step2" nextStep={advanceToNextStep} prevStep={prevStep} selectedFacts={selectedFacts} />,
    <AppealStep3Grounds key="step3" nextStep={advanceToNextStep} prevStep={prevStep} selectedFacts={selectedFacts} />,
    <AppealStep4Requests key="step4" nextStep={advanceToNextStep} prevStep={prevStep} selectedFacts={selectedFacts} />,
    <AppealStep5LegalBasis key="step5" nextStep={advanceToNextStep} prevStep={prevStep} selectedFacts={selectedFacts} />,
    <AppealStep6Assembly key="step6" selectedFacts={selectedFacts} prevStep={prevStep} />,
  ];

  const maxSteps = 6;
  const showAutoRunOverlay = isAutoRunning || autoRunJustCompleted || autoRunFailedStep !== null;

  if (isLoading || openingFailure) {
    return (
      <section dir="rtl" className="py-8 min-h-screen">
        <Container>
          <WorkflowOpeningLoader failure={openingFailure} onRetry={retryOpening} />
        </Container>
      </section>
    );
  }

  return <WorkflowDraftExitContext.Provider value={draftExit}>
    <section dir="rtl" className="py-8 min-h-screen">
      <Container>
        <div className="flex flex-col gap-6">
          {singleCase && (
            <CaseHeaderBanner
              caseId={singleCase.id.toString()}
              caseNumber={singleCase.number}
              title={singleCase.title}
              status={singleCase.status}
              facts={singleCase.facts}
              hideDocsButton={true}
              versionLabel={isReadOnly ? (workflowState.snapshotLabel ?? 'نسخة سابقة — صحيفة طعن') : null}
            />
          )}

          <WorkflowStepBar
            steps={APPEAL_BRIEF_STEP_DEFS}
            active={active}
            workflowTitle="صحيفة الاستئناف"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={active === 6 || isReadOnly ? undefined : handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={workflowState.currentAccessibleStep}
            lastCompletedStep={workflowState.lastCompletedStep}
            isAutoRunning={isAutoRunning}
          />

          <div className="w-full">
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay
                steps={APPEAL_BRIEF_STEP_DEFS}
                activeStep={active}
                completedSteps={autoRunCompletedSteps}
                failedStep={autoRunFailedStep}
                onStop={() => { stopAutoRun(); dismissAutoRunOverlay(); }}
                isComplete={autoRunJustCompleted}
                onViewResults={() => { dismissAutoRunOverlay(); openStageFromContent(maxSteps); }}
              />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker steps={APPEAL_BRIEF_STEP_DEFS} active={active}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs label="مراحل صحيفة الاستئناف" steps={APPEAL_BRIEF_STEP_DEFS} active={active}
                content={renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  </WorkflowDraftExitContext.Provider>;
};

export default AppealBriefPage;
