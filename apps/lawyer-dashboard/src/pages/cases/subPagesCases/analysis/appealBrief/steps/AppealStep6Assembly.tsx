import WorkflowDraftReview from '../../../../../../components/analysisWorkflow/WorkflowDraftReview';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep, appealBriefThunks } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { UnifiedStepShell } from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep6Props = {
 prevStep: () => void;
 selectedFacts?: string[];
};

const AppealStep6Assembly = ({ selectedFacts, prevStep }: TAppealStep6Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 const workflow = useAppSelector(s => s.appealBrief);
 const finalAssemblyData = workflow.outputs[6];

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefAssembly',
 autoSubmit: !finalAssemblyData && !workflow.isReadOnly,
 inputJson: buildAnalysisInput(caseId ?? '', selectedFacts || []),
 onHydrate: finalAssemblyData ? undefined : (parsed) => dispatch(hydrateStep({ stepNumber: 6, result: parsed })),
 });

 const workflowId = workflow.workflowId;

 return (
 <UnifiedStepShell
 isLoading={isLoading && !finalAssemblyData}
 hasFailed={hasFailed && !finalAssemblyData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 >
  {finalAssemblyData && (
   <WorkflowDraftReview run={workflow.runId ?? workflow.workflowId ?? caseId}
    key={workflow.snapshotId ?? workflow.runId ?? workflow.workflowId}
    title="المسودة النهائية لصحيفة الطعن"
    name="صحيفة الاستئناف"
    caseId={caseId}
    html={finalAssemblyData.fullAppealText ?? ''}
    lastSavedAt={workflow.lastSavedAt}
    previousStage={workflow.isReadOnly ? undefined : { label: 'العودة إلى السند القانوني', onBack: prevStep }}
    onSave={!workflow.isReadOnly && workflowId != null ? async html => {
      await dispatch(appealBriefThunks.saveDraftStep({
        routeId: workflowId,
        stepNumber: 6,
        payload: { ...finalAssemblyData, fullAppealText: html },
      })).unwrap();
    } : undefined}
   />
  )}
 </UnifiedStepShell>
 );
};

export default AppealStep6Assembly;
