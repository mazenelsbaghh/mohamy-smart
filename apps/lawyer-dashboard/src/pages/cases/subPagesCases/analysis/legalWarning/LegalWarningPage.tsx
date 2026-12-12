import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { resetLegalWarning, legalWarningThunks, restoreLegalWarningSnapshot } from '../../../../../redux/legalWarning/legalWarningSlice';
import WarningStep1Classification from './steps/WarningStep1Classification';
import WarningStep2WarningDraft from './steps/WarningStep2WarningDraft';
import WarningStep3FinalAssembly from './steps/WarningStep3FinalAssembly';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { WorkflowDraftExitContext } from '../../../../../components/analysisWorkflow/workflowDraftExit';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { LEGAL_WARNING_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';

const WARNING_JOB_STEP_MAP = {
  LegalWarningClassification: 1,
  LegalWarningBodyDraft: 2,
  LegalWarningAssembly: 3,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'LegalWarningClassification',
  2: 'LegalWarningBodyDraft',
  3: 'LegalWarningAssembly',
} as const;

const LegalWarningPage = () => {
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
    sliceSelector: (s: RootState) => s.legalWarning,
    thunks: legalWarningThunks,
    restoreSnapshot: restoreLegalWarningSnapshot,
    resetWorkflow: resetLegalWarning,
    workflowPrefix: 'warning',
    maxSteps: 3,
    editorSavesFinalDraft: true,
    draftEditorStep: 2,
    steps: LEGAL_WARNING_STEP_DEFS,
    jobStepMap: WARNING_JOB_STEP_MAP,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
    onAutoRunComplete: () => { sileo.success({ title: 'اكتملت جميع مراحل الإنذار الرسمي بنجاح' }); },
    onAutoRunError: (step, error) => { sileo.error({ title: error ?? `فشل التشغيل التلقائي في المرحلة ${step}` }); },
    onError: (error) => { sileo.error({ title: typeof error === 'string' ? error : 'تعذر إتمام العملية' }); },
  });

  const classification = workflowState.outputs[1];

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
      sidebarDescription="اختر الوقائع الأكثر صلة حتى تكون صياغة الإنذار وربط الالتزام والامتناع أدق وأكثر اتساقًا."
      startLabel="بدء تصنيف الإنذار"
      continueLabel={classification ? 'الانتقال إلى التصنيف' : 'بدء تصنيف الإنذار'}
      onStart={nextStep}
      onRunAll={() => startAutoRun(0)}
      isAutoRunning={isAutoRunning}
      estimatedSteps={3}
    />,
    <WarningStep1Classification key="step1" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <WarningStep2WarningDraft key="step2" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <WarningStep3FinalAssembly key="step3" selectedFacts={selectedFacts} prevStep={prevStep} />,
  ];

  const maxSteps = 3;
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
              versionLabel={isReadOnly ? (workflowState.snapshotLabel ?? 'نسخة سابقة — إنذار رسمي') : null}
            />
          )}

          <WorkflowStepBar
            steps={LEGAL_WARNING_STEP_DEFS}
            active={active}
            workflowTitle="الإنذار الرسمي"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={active === 2 || active === 3 || isReadOnly ? undefined : handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={workflowState.currentAccessibleStep}
            lastCompletedStep={workflowState.lastCompletedStep}
            isAutoRunning={isAutoRunning}
          />

          <div className="w-full">
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay
                steps={LEGAL_WARNING_STEP_DEFS}
                activeStep={active}
                completedSteps={autoRunCompletedSteps}
                failedStep={autoRunFailedStep}
                onStop={() => { stopAutoRun(); dismissAutoRunOverlay(); }}
                isComplete={autoRunJustCompleted}
                onViewResults={() => { dismissAutoRunOverlay(); openStageFromContent(maxSteps); }}
              />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker steps={LEGAL_WARNING_STEP_DEFS} active={active}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs label="مراحل الإنذار الرسمي" steps={LEGAL_WARNING_STEP_DEFS} active={active}
                content={renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  </WorkflowDraftExitContext.Provider>;
};

export default LegalWarningPage;
