import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { abandonStatementOfClaimsWorkflow, resetStatementOfClaims, restoreStatementSnapshot, statementOfClaimsThunks } from '../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import LawsuitCaseType from './steps/LawsuitCaseType';
import LawsuitParties from './steps/LawsuitParties';
import LawsuitSubjects from './steps/LawsuitSubjects';
import LawsuitLegalBasis from './steps/LawsuitLegalBasis';
import LawsuitRequests from './steps/LawsuitRequests';
import FinalStatementOfClaims from './steps/FinalStatementOfClaims';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { WorkflowDraftExitContext } from '../../../../../components/analysisWorkflow/workflowDraftExit';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { STATEMENT_OF_CLAIMS_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';
import type { TCaseDetails, TStatementOfClaimsOutputs } from '../../../../../redux/shared/workflowTypes';

const STATEMENT_JOB_STEP_MAP = {
  LawsuitCaseType: 1,
  LawsuitParties: 2,
  LawsuitSubjects: 3,
  LawsuitFacts: 4,
  LawsuitLegalBasis: 5,
  LawsuitRequests: 6,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'LawsuitCaseType',
  2: 'LawsuitParties',
  3: 'LawsuitSubjects',
  // Step 4 (LawsuitFacts) is hidden/null — skipped by orchestrator
  5: 'LawsuitLegalBasis',
  6: 'LawsuitRequests',
} as const;

const STATEMENT_COMPUTE_MAX_STEP = (
  outputs: TStatementOfClaimsOutputs,
  jobs: Record<string, { status?: string } | undefined>,
) => {
  const isActive = (job: { status?: string } | undefined | null) =>
    job?.status === 'Completed' || job?.status === 'Processing' || job?.status === 'Queued';

  if (outputs[7]) return 7;
  if (outputs[6]) return 6;
  if (outputs[5]) return 5;
  if (outputs[4]) return 4;
  if (outputs[3]) return 3;
  if (outputs[2]) return 2;
  if (outputs[1]) return 1;

  if (isActive(jobs.LawsuitRequests)) return 6;
  if (isActive(jobs.LawsuitLegalBasis)) return 5;
  if (isActive(jobs.LawsuitFacts)) return 4;
  if (isActive(jobs.LawsuitSubjects)) return 3;
  if (isActive(jobs.LawsuitParties)) return 2;
  if (isActive(jobs.LawsuitCaseType)) return 1;

  return 0;
};

const STATEMENT_VISIBLE_STEP_INDEXES = [0, 1, 2, 3, 5, 6, 7] as const;
const STATEMENT_VISIBLE_STEP_DEFS = STATEMENT_VISIBLE_STEP_INDEXES.map((stepIndex) => {
  const step = STATEMENT_OF_CLAIMS_STEP_DEFS[stepIndex];
  return stepIndex === 3 ? { ...step, label: 'موضوع الدعوى ووقائعها' } : step;
});

const mapStatementStepToVisibleIndex = (step: number) => {
  if (step <= 3) return step;
  if (step === 4) return 3;
  return step - 1;
};

const mapStatementStepToVisibleStep = (step: number) => {
  if (step === 4) return 3;
  return step;
};

const PreparingStatementOfClaims = () => {
  const {
    active,
    openStageFromContent,
    draftExit,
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
    sliceSelector: (s: RootState) => s.preparingStatementOfClaimsSlice,
    thunks: statementOfClaimsThunks,
    restoreSnapshot: restoreStatementSnapshot,
    resetWorkflow: resetStatementOfClaims,
    workflowPrefix: 'statement',
    maxSteps: 7,
    editorSavesFinalDraft: true,
    steps: STATEMENT_OF_CLAIMS_STEP_DEFS,
    isCaseIdBased: true,
    abandonThunk: abandonStatementOfClaimsWorkflow,
    computeMaxStepAllowed: STATEMENT_COMPUTE_MAX_STEP,
    jobStepMap: STATEMENT_JOB_STEP_MAP,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
    autoRunSkipSteps: [4], // Step 4 (LawsuitFacts) is hidden — auto-advance skips it
    onAutoRunComplete: () => { sileo.success({ title: 'اكتملت جميع مراحل إعداد الصحيفة بنجاح' }); },
    onAutoRunError: (step, error) => { sileo.error({ title: error ?? `فشل التشغيل التلقائي في المرحلة ${step}` }); },
    onError: (error) => { sileo.error({ title: typeof error === 'string' ? error : 'تعذر إتمام العملية' }); },
  });

  const caseType = workflowState.outputs[1] as TCaseDetails | null | undefined;
  const safeCaseId = caseId ?? '';

  const advanceToNextStep = useCallback(() => {
    handleAdvanceStage(active, active + 1);
  }, [active, handleAdvanceStage]);

  const advanceToNextVisibleStep = useCallback(
    () => handleAdvanceStage(active, active === 3 ? 5 : active + 1),
    [active, handleAdvanceStage],
  );

  const visibleActive = mapStatementStepToVisibleIndex(active);
  const selectedVisibleStep = mapStatementStepToVisibleStep(active);
  const visibleCurrentAccessibleStep = mapStatementStepToVisibleIndex(workflowState.currentAccessibleStep);
  const visibleLastCompletedStep = mapStatementStepToVisibleIndex(workflowState.lastCompletedStep ?? 0);

  const renderedSteps = [
      <AnalysisFactsSelectionStep
      key="facts"
      caseId={safeCaseId}
      facts={caseFacts}
      setFacts={setCaseFacts}
      selectedFacts={selectedFacts}
      setSelectedFacts={setSelectedFacts}
      sidebarDescription="اختر الوقائع الأكثر صلة حتى تكون نتيجة إعداد الصحيفة أدق وأشمل."
      startLabel="إعداد نوع الدعوى"
      continueLabel={workflowState.outputs[1] ? 'الانتقال إلى نوع الدعوى' : 'إعداد نوع الدعوى'}
      onStart={nextStep}
      onRunAll={() => startAutoRun(0)}
      isAutoRunning={isAutoRunning}
      estimatedSteps={6}
    />,
    <LawsuitCaseType key="lawsuit-case-type" caseId={safeCaseId} nextStep={advanceToNextStep}
      prevStep={() => openStageFromContent(0)} selectedFacts={selectedFacts} />,
    <LawsuitParties key="lawsuit-parties" caseId={safeCaseId} nextStep={advanceToNextStep}
      prevStep={() => openStageFromContent(1)} caseType={caseType} selectedFacts={selectedFacts} />,
    <LawsuitSubjects key="lawsuit-subjects" caseId={safeCaseId} nextStep={advanceToNextVisibleStep}
      prevStep={() => openStageFromContent(2)} caseType={caseType} selectedFacts={selectedFacts} />,
    null,
    <LawsuitLegalBasis key="lawsuit-legal-basis" caseId={safeCaseId} nextStep={advanceToNextStep}
      prevStep={() => openStageFromContent(3)} caseType={caseType} selectedFacts={selectedFacts} />,
    <LawsuitRequests key="lawsuit-requests" caseId={safeCaseId} nextStep={advanceToNextStep}
      prevStep={() => openStageFromContent(5)} caseType={caseType} selectedFacts={selectedFacts} />,
    <FinalStatementOfClaims key="final-statement-of-claims" caseId={safeCaseId}
      prevStep={() => openStageFromContent(6)} />,
  ];

  const maxSteps = 7;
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
              versionLabel={workflowState.snapshotLabel || (isReadOnly ? 'نسخة سابقة — صحيفة دعوى' : null)}
            />
          )}

          <WorkflowStepBar
            steps={STATEMENT_VISIBLE_STEP_DEFS}
            active={visibleActive}
            workflowTitle="إعداد الصحيفة"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={active === 7 || isReadOnly ? undefined : handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={visibleCurrentAccessibleStep}
            lastCompletedStep={visibleLastCompletedStep}
            isAutoRunning={isAutoRunning}
          />

          <div className="w-full">
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay
                steps={STATEMENT_VISIBLE_STEP_DEFS}
                activeStep={mapStatementStepToVisibleIndex(active)}
                completedSteps={autoRunCompletedSteps.map(mapStatementStepToVisibleIndex)}
                failedStep={autoRunFailedStep != null ? mapStatementStepToVisibleIndex(autoRunFailedStep) : null}
                onStop={() => { stopAutoRun(); dismissAutoRunOverlay(); }}
                isComplete={autoRunJustCompleted}
                onViewResults={() => { dismissAutoRunOverlay(); openStageFromContent(maxSteps); }}
              />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker steps={STATEMENT_VISIBLE_STEP_DEFS} active={selectedVisibleStep}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs label="مراحل إعداد صحيفة الدعوى" steps={STATEMENT_VISIBLE_STEP_DEFS} active={selectedVisibleStep}
                content={renderedSteps} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  </WorkflowDraftExitContext.Provider>;
};

export default PreparingStatementOfClaims;
