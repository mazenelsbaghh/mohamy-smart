import { parseWorkflowJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateRulingStep } from'../../../../../../redux/rulingAnalysis/rulingAnalysisWorkflowSlice';
import type { TVerdictAnalysis } from'../../../../../../redux/shared/workflowTypes';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageNumberedList,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { rulingResultLines, rulingResultText } from '../rulingResults';

type TRulingStep1Props = {
 nextStep: () => void;
 selectedFacts: string[];
};

const RulingStep1VerdictAnalysis = ({ nextStep, selectedFacts }: TRulingStep1Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 // Legacy mapping or Redux
 const verdictAnalysis = useAppSelector((s) => s.rulingAnalysis.outputs[1]);

 const { isLoading, hasFailed, errorMessage, retry, charge: pointCharge } = useAnalysisStep<TVerdictAnalysis>({
 parseResult: parseWorkflowJobResult,
 caseId: caseId as string,
 stepType:'RulingAnalysisOperative',
 autoSubmit: true,
 inputJson: buildAnalysisInput(caseId ||'', selectedFacts),
 onHydrate: (parsed) => dispatch(hydrateRulingStep({ stepNumber: 1, result: parsed })),
 });

 const charges = rulingResultLines(verdictAnalysis?.charges);
 const points = rulingResultLines(verdictAnalysis?.verdictPoints);
 const summary = rulingResultText(verdictAnalysis?.verdictSummary);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !verdictAnalysis}
 hasFailed={hasFailed && !verdictAnalysis}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={pointCharge}
 title={verdictAnalysis ? "تحليل منطوق الحكم" : undefined}
 sidebar={verdictAnalysis ? (
 <>
 <AnalysisStageSidebarCard
 label="التهم المذكورة في النتيجة"
 value={charges.length.toLocaleString('ar-EG')}
 valueClassName="text-5xl"
 />
 <AnalysisStageActionButton
 label="تحليل الأسباب"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 </>
 ) : undefined}
 >
  {verdictAnalysis && (
  <>
  <AnalysisStageSectionCard label="ملخص المنطوق">
  <p className="text-sm leading-relaxed app-text-muted">
  {summary || 'لم يرد ملخص لمنطوق الحكم في نتيجة التحليل.'}
  </p>
  </AnalysisStageSectionCard>

  {charges.length > 0 && (
  <AnalysisStageSectionCard label="التهم الموجهة">
  <div className="flex flex-wrap gap-2">
  {charges.map((charge, idx) => (
  <span key={idx} className="office-analysis-result-tag">
  {charge}
  </span>
  ))}
  </div>
  </AnalysisStageSectionCard>
  )}

  {points.length > 0 && (
  <AnalysisStageSectionCard label="نقاط الحكم الأساسية">
  <AnalysisStageNumberedList items={points} />
  </AnalysisStageSectionCard>
  )}
  </>
  )}
 </UnifiedStepShell>
 );
};

export default RulingStep1VerdictAnalysis;
