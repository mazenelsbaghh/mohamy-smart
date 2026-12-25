import { useCallback } from 'react';
import { Container } from '@mohamy/shared-ui';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { sileo } from 'sileo';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { resetAdminComplaint, adminComplaintThunks, restoreAdminComplaintSnapshot } from '../../../../../redux/adminComplaint/adminComplaintSlice';
import ComplaintStep1Classification from './steps/ComplaintStep1Classification';
import ComplaintStep2FactsDraft from './steps/ComplaintStep2FactsDraft';
import ComplaintStep3ViolationAnalysis from './steps/ComplaintStep3ViolationAnalysis';
import ComplaintStep4RequestsDraft from './steps/ComplaintStep4RequestsDraft';
import ComplaintStep5FinalAssembly from './steps/ComplaintStep5FinalAssembly';
import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { KnowledgeReview } from '../../../../../components/analysisWorkflow/KnowledgeReview';
import { WorkflowDraftExitContext } from '../../../../../components/analysisWorkflow/workflowDraftExit';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import { ADMIN_COMPLAINT_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import type { RootState } from '../../../../../redux/store';

const COMPLAINT_JOB_STEP_MAP = {
  AdminComplaintClassification: 1,
  AdminComplaintFacts: 2,
  AdminComplaintViolation: 3,
  AdminComplaintRequests: 4,
  AdminComplaintAssembly: 5,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'AdminComplaintClassification',
  2: 'AdminComplaintFacts',
  3: 'AdminComplaintViolation',
  4: 'AdminComplaintRequests',
  5: 'AdminComplaintAssembly',
} as const;

const AdminComplaintPage = () => {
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
    sliceSelector: (s: RootState) => s.adminComplaint,
    thunks: adminComplaintThunks,
    restoreSnapshot: restoreAdminComplaintSnapshot,
    resetWorkflow: resetAdminComplaint,
    workflowPrefix: 'admin-complaint',
    maxSteps: 5,
    editorSavesFinalDraft: true,
    draftEditorStep: 2,
    steps: ADMIN_COMPLAINT_STEP_DEFS,
    jobStepMap: COMPLAINT_JOB_STEP_MAP,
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
      sidebarDescription="اختر الوقائع الأساسية للشكوى أو أضف وقائع جديدة، وسيتم استخدامها في التصنيف وصياغة كامل المسار."
      startLabel="بدء التصنيف"
      continueLabel={classification ? 'الانتقال إلى التصنيف' : 'بدء التصنيف'}
      onStart={nextStep}
      onRunAll={server.enabled && server.run?.state !== 'Completed' ? startAutoRun : undefined}
      isAutoRunning={isAutoRunning}
      outputs={workflowState.outputs} reviewed={server.run?.state === 'Completed'}
    />,
    <ComplaintStep1Classification key="step1" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ComplaintStep2FactsDraft key="step2" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ComplaintStep3ViolationAnalysis key="step3" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ComplaintStep4RequestsDraft key="step4" nextStep={advanceToNextStep} selectedFacts={selectedFacts} />,
    <ComplaintStep5FinalAssembly key="step5" selectedFacts={selectedFacts} prevStep={prevStep} />,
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
              versionLabel={isReadOnly ? (workflowState.snapshotLabel ?? 'نسخة سابقة — شكوى إدارية') : null}
            />
          )}

          {!showAutoRunOverlay && <WorkflowStepBar
            steps={ADMIN_COMPLAINT_STEP_DEFS}
            active={active}
            workflowTitle="الشكوى الإدارية"
            isAutoSaving={isAutoSaving}
            autoSaveError={autoSaveError}
            lastSavedAt={lastSavedAt}
            onManualSave={active === 2 || active === 5 || isReadOnly ? undefined : handleManualSave}
            isSavingStep={isSavingStep}
            currentAccessibleStep={workflowState.currentAccessibleStep}
            lastCompletedStep={workflowState.lastCompletedStep}

          />}

          <div className="w-full">
            <KnowledgeReview run={server.run} />
            {showAutoRunOverlay && (
              <AutoRunProgressOverlay steps={ADMIN_COMPLAINT_STEP_DEFS} server={server} />
            )}
            <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
              <WorkflowStagePicker flow={workflowState} steps={ADMIN_COMPLAINT_STEP_DEFS} active={active}
                canSelect={isClickableTab} onSelect={handleTabChange} />
              <WorkflowStageTabs server={server} flow={workflowState} label="مراحل الشكوى" steps={ADMIN_COMPLAINT_STEP_DEFS} active={active}
                content={showAutoRunOverlay ? [] : renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={handleTabChange} />
            </div>
          </div>
        </div>
      </Container>
    </section>
  </WorkflowDraftExitContext.Provider>;
};

export default AdminComplaintPage;
