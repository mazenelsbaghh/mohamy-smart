import { parseWorkflowJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateRulingStep } from'../../../../../../redux/rulingAnalysis/rulingAnalysisWorkflowSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import type { TDefectsEvaluation } from'../../../../../../redux/shared/workflowTypes';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { readRulingDefects } from '../rulingResults';

type TRulingStep3Props = {
 nextStep: () => void;
 selectedFacts: string[];
};

const RulingStep3DefectsEvaluation = ({ nextStep, selectedFacts }: TRulingStep3Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 // Legacy Redux state
 const reasonsAnalysis = useAppSelector((s) => s.rulingAnalysis.outputs[2]);
 const defectsEvaluation = useAppSelector((s) => s.rulingAnalysis.outputs[3]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep<TDefectsEvaluation>({
 parseResult: parseWorkflowJobResult,
 caseId: caseId as string,
 stepType:'RulingAnalysisDefectEvaluation',
 autoSubmit: !defectsEvaluation && Boolean(reasonsAnalysis), // Only run if Phase 2 is done
 inputJson: buildAnalysisInput(caseId ||'', selectedFacts),
 onHydrate: (parsed) => dispatch(hydrateRulingStep({ stepNumber: 3, result: parsed })),
 });

 const { findings, hasEvaluation, emptyText } = readRulingDefects(defectsEvaluation?.defects);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !defectsEvaluation}
 hasFailed={hasFailed && !defectsEvaluation}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={defectsEvaluation ? "العيوب المحتملة في الحكم" : undefined}
 sidebar={defectsEvaluation ? (
 <>
 <AnalysisStageSidebarCard
 label="عدد العيوب المحتملة"
 value={hasEvaluation ? findings.length.toLocaleString('ar-EG') : 'التقييم غير متاح'}
 valueClassName={hasEvaluation ? 'text-5xl' : 'text-xl'}
 />
 <AnalysisStageActionButton
 label="تقييم جدوى الطعن"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 </>
 ) : undefined}
 >
  {defectsEvaluation && (
  <>
  {findings.length > 0 ? (
  <div className="flex flex-col gap-4">
  {findings.map((defect, idx) => (
  <AnalysisStageSectionCard key={idx} label={`العيب ${(idx + 1).toLocaleString('ar-EG')}`}>
    {defect.severity && <span className="office-analysis-result-tag" data-severity={defect.severity === 'خطير' ? 'critical' : undefined}>
      {defect.severity}
    </span>}
    <p>{defect.description}</p>
  </AnalysisStageSectionCard>
  ))}
  </div>
  ) : (
  <AnalysisStageSectionCard label="نتيجة التقييم">
    <p>{emptyText}</p>
  </AnalysisStageSectionCard>
  )}
  </>
  )}
 </UnifiedStepShell>
 );
};

export default RulingStep3DefectsEvaluation;
