import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { resetExecRequest, execRequestThunks, restoreExecRequestSnapshot } from '../../../../../redux/execRequest/execRequestSlice';
import ExecStep1Classification from './steps/ExecStep1Classification';
import ExecStep2Drafting from './steps/ExecStep2Drafting';
import ExecStep3Assembly from './steps/ExecStep3Assembly';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { KnowledgeReview } from '../../../../../components/analysisWorkflow/KnowledgeReview';
import { WorkflowDraftExitContext } from '../../../../../components/analysisWorkflow/workflowDraftExit';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { EXEC_REQUEST_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';

const EXEC_JOB_STEP_MAP = {
  ExecRequestClassification: 1,
  ExecRequestDrafting: 2,
  ExecRequestAssembly: 3,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'ExecRequestClassification',
  2: 'ExecRequestDrafting',
  3: 'ExecRequestAssembly',
} as const;

const ExecRequestPage = () => {
  const {
    active,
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
    server,
  } = useWorkflowOrchestrator({
    sliceSelector: (s: RootState) => s.execRequest,
    thunks: execRequestThunks,
    restoreSnapshot: restoreExecRequestSnapshot,
    resetWorkflow: resetExecRequest,
    workflowPrefix: 'exec',
    maxSteps: 3,
    editorSavesFinalDraft: true,
    draftEditorStep: 2,
    steps: EXEC_REQUEST_STEP_DEFS,
    jobStepMap: EXEC_JOB_STEP_MAP,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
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
      sidebarDescription="اعتمد الوقائع أو المستندات التنفيذية الأقرب لموضوع السند حتى يكون التصنيف والصياغة أكثر دقة."
      startLabel="بدء تصنيف الطلب"
      continueLabel={classification ? 'الانتقال إلى التصنيف' : 'بدء تصنيف الطلب'}
      onStart={nextStep}
      onRunAll={server.enabled && server.run?.state !== 'Completed' ? startAutoRun : undefined}
      isAutoRunning={isAutoRunning}
      outputs={workflowState.outputs} reviewed={server.run?.state === 'Completed'}
    />,
    <ExecStep1Classification key="step1" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ExecStep2Drafting key="step2" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ExecStep3Assembly key="step3" selectedFacts={selectedFacts} prevStep={prevStep} />,
  ];

  const showAutoRunOverlay = isAutoRunning;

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
        <div className="office-workflow-frame">
          {singleCase && (
            <CaseHeaderBanner
              caseId={singleCase.id.toString()}
              caseNumber={singleCase.number}
              title={singleCase.title}
              status={singleCase.status}
              facts={singleCase.facts}
              hideDocsButton={true}
              versionLabel={isReadOnly ? (workflowState.snapshotLabel ?? 'نسخة سابقة — طلب تنفيذي') : null}
            />
          )}

          {!showAutoRunOverlay && <WorkflowStepBar
            steps={EXEC_REQUEST_STEP_DEFS}
            active={active}
            workflowTitle="الطلب التنفيذي"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={active === 2 || active === 3 || isReadOnly ? undefined : handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={workflowState.currentAccessibleStep}
            lastCompletedStep={workflowState.lastCompletedStep}

          />}

          <div className="w-full">
            <KnowledgeReview run={server.run} />
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay steps={EXEC_REQUEST_STEP_DEFS} server={server} />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker flow={workflowState} steps={EXEC_REQUEST_STEP_DEFS} active={active}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs server={server} flow={workflowState} label="مراحل الطلب التنفيذي" steps={EXEC_REQUEST_STEP_DEFS} active={active}
                content={showAutoRunOverlay ? [] : renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  </WorkflowDraftExitContext.Provider>;
};

export default ExecRequestPage;
