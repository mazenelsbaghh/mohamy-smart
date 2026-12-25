import WorkflowDraftReview from '../../../../../../components/analysisWorkflow/WorkflowDraftReview';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep, execRequestThunks } from'../../../../../../redux/execRequest/execRequestSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { UnifiedStepShell } from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';

type TExecStep3Props = {
 prevStep: () => void;
 selectedFacts: string[];
};

const ExecStep3Assembly = ({ selectedFacts, prevStep }: TExecStep3Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const workflow = useAppSelector(s => s.execRequest);
 const drafting = workflow.outputs[2];
 const finalAssembly = workflow.outputs[3];
 
 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'ExecRequestAssembly',
 autoSubmit: Boolean(drafting) && !finalAssembly && !workflow.isReadOnly,
 inputJson: buildAnalysisInput(caseId ||'', selectedFacts),
 onHydrate: finalAssembly ? undefined : (parsed) => dispatch(hydrateStep({ stepNumber: 3, result: parsed })),
 });

 const workflowId = workflow.workflowId;

 return (
 <UnifiedStepShell
 isLoading={isLoading && !finalAssembly}
 hasFailed={hasFailed && !finalAssembly}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 >
  {finalAssembly && (
   <WorkflowDraftReview run={workflow.runId ?? workflow.workflowId ?? caseId}
    key={workflow.snapshotId ?? workflow.runId ?? workflow.workflowId}
    title="المسودة النهائية للطلب التنفيذي"
    name="طلب تنفيذي"
    caseId={caseId}
    html={finalAssembly.documentText ?? ''}
    lastSavedAt={workflow.lastSavedAt}
    previousStage={workflow.isReadOnly ? undefined : { label: 'العودة إلى المبررات', onBack: prevStep }}
    onSave={!workflow.isReadOnly && workflowId != null ? async html => {
      await dispatch(execRequestThunks.saveDraftStep({
        routeId: workflowId,
        stepNumber: 3,
        payload: { ...finalAssembly, documentText: html },
      })).unwrap();
    } : undefined}
   />
  )}
 </UnifiedStepShell>
 );
};

export default ExecStep3Assembly;
