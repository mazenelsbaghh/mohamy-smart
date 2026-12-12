import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { resetRulingAnalysis, rulingAnalysisThunks, restoreRulingAnalysisSnapshot } from '../../../../../redux/rulingAnalysis/rulingAnalysisWorkflowSlice';
import RulingStep1VerdictAnalysis from './steps/RulingStep1VerdictAnalysis';
import RulingStep2ReasonsAnalysis from './steps/RulingStep2ReasonsAnalysis';
import RulingStep3DefectsEvaluation from './steps/RulingStep3DefectsEvaluation';
import RulingStep4AppealViability from './steps/RulingStep4AppealViability';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { RULING_ANALYSIS_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';

const RULING_JOB_STEP_MAP = {
  RulingAnalysisOperative: 1,
  RulingAnalysisReasoning: 2,
  RulingAnalysisDefectEvaluation: 3,
  RulingAnalysisFeasibilityReport: 4,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'RulingAnalysisOperative',
  2: 'RulingAnalysisReasoning',
  3: 'RulingAnalysisDefectEvaluation',
  4: 'RulingAnalysisFeasibilityReport',
} as const;

const RulingAnalysisPage = () => {
  const {
    active,
    openStageFromContent,
    stageFocus,
    nextStep,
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
    sliceSelector: (s: RootState) => s.rulingAnalysis,
    thunks: rulingAnalysisThunks,
    restoreSnapshot: restoreRulingAnalysisSnapshot,
    resetWorkflow: resetRulingAnalysis,
    workflowPrefix: 'ruling',
    maxSteps: 4,
    steps: RULING_ANALYSIS_STEP_DEFS,
    jobStepMap: RULING_JOB_STEP_MAP,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
    onAutoRunComplete: () => { sileo.success({ title: 'اكتمل تحليل الحكم بجميع مراحله بنجاح' }); },
    onAutoRunError: (step, error) => { sileo.error({ title: error ?? `فشل التشغيل التلقائي في المرحلة ${step}` }); },
    onError: (error) => { sileo.error({ title: typeof error === 'string' ? error : 'تعذر إتمام العملية' }); },
  });

  const verdictAnalysis = workflowState.outputs[1];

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
      sidebarDescription="اعتمد الوقائع أو مقتطفات الحكم الأكثر أهمية حتى تكون قراءة المنطوق والأسباب والعيوب أدق."
      startLabel="بدء تحليل الحكم"
      continueLabel={verdictAnalysis ? 'الانتقال إلى تحليل المنطوق' : 'بدء تحليل الحكم'}
      onStart={nextStep}
      onRunAll={() => startAutoRun(0)}
      isAutoRunning={isAutoRunning}
      estimatedSteps={4}
    />,
    <RulingStep1VerdictAnalysis key="step1" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <RulingStep2ReasonsAnalysis key="step2" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <RulingStep3DefectsEvaluation key="step3" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <RulingStep4AppealViability key="step4" selectedFacts={selectedFacts} />,
  ];

  const maxSteps = 4;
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

  return (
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
              versionLabel={isReadOnly ? (workflowState.snapshotLabel ?? 'نسخة سابقة — تحليل حكم') : null}
            />
          )}

          <WorkflowStepBar
            steps={RULING_ANALYSIS_STEP_DEFS}
            active={active}
            workflowTitle="تحليل الحكم"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={workflowState.currentAccessibleStep}
            lastCompletedStep={workflowState.lastCompletedStep}
            isAutoRunning={isAutoRunning}
          />

          <div className="w-full">
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay
                steps={RULING_ANALYSIS_STEP_DEFS}
                activeStep={active}
                completedSteps={autoRunCompletedSteps}
                failedStep={autoRunFailedStep}
                onStop={() => { stopAutoRun(); dismissAutoRunOverlay(); }}
                isComplete={autoRunJustCompleted}
                onViewResults={() => { dismissAutoRunOverlay(); openStageFromContent(maxSteps); }}
              />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker steps={RULING_ANALYSIS_STEP_DEFS} active={active}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs label="مراحل تحليل الحكم" steps={RULING_ANALYSIS_STEP_DEFS} active={active}
                content={renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
};

export default RulingAnalysisPage;
