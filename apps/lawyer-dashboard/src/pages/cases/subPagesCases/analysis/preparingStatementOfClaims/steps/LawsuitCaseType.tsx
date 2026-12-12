import { useMemo } from'react';
import { IoArrowBackOutline, IoArrowForwardOutline, IoRefreshOutline } from'react-icons/io5';
import {
 UnifiedStepShell,
 AnalysisStageSectionCard,
 AnalysisStageDataList,
 AnalysisStageActionButton,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { hydrateStatementStep } from'../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import type { TCaseDetails } from'../../../../../../redux/shared/workflowTypes';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';

type TLawsuitCaseType = {
 nextStep: () => void;
 prevStep: () => void;
 caseId: string;
 selectedFacts?: string[];
};

const LawsuitCaseType = ({ caseId, nextStep, prevStep, selectedFacts }: TLawsuitCaseType) => {
 const dispatch = useAppDispatch();
 const hydratedData = useAppSelector((state) => state.preparingStatementOfClaimsSlice.outputs[1]) as TCaseDetails | undefined | null;

  const inputJson = useMemo(() => selectedFacts && selectedFacts.length > 0
  ? JSON.stringify({ caseId, facts: selectedFacts.join('\n\n') })
  : JSON.stringify({ caseId }), [caseId, selectedFacts]);

	 const { isLoading, hasFailed, errorMessage, retry, charge, submit } = useAnalysisStep<TCaseDetails>({
	 caseId,
	 stepType:'LawsuitCaseType',
	 autoSubmit: !hydratedData,
	 inputJson,
 onHydrate: (parsed) => {
 dispatch(hydrateStatementStep({ stepNumber: 1, result: parsed }));
 },
 });

 const data = hydratedData;

 const handlePrimaryAction = () => {
 if (data) {
 nextStep();
 return;
 }
 submit();
 };

 const handleRegenerate = () => {
 dispatch(hydrateStatementStep({ stepNumber: 1, result: null }));
 submit();
 };

 return (
 <UnifiedStepShell
 isLoading={isLoading && !data}
 hasFailed={hasFailed && !data}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 loadingTitle="جاري تحديد نوع الدعوى والاختصاص..."
 loadingSubtitle="يقوم النظام بتحليل وقائع القضية وتكييفها قانونيًا لتحديد نوع الدعوى، المحكمة المختصة، والطبيعة الإجرائية المناسبة."
 title={data ? "تصنيف القضية وتحديد نطاقها القضائي" : undefined}
 sidebar={data ? (
 <>
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="الانتقال إلى الأطراف"
 icon={IoArrowBackOutline}
 onClick={handlePrimaryAction}
 disabled={isLoading}
 />
 <AnalysisStageActionButton label="العودة إلى الوقائع" icon={IoArrowForwardOutline} onClick={prevStep} variant="secondary" />
 </div>
 <AnalysisStageActionButton
 label="إعادة الإعداد"
 icon={IoRefreshOutline}
 onClick={handleRegenerate}
 disabled={isLoading}
 variant="secondary"
 />
 </>
 ) : undefined}
 >
 {data && (
 <>
 <AnalysisStageSectionCard label="بيانات التصنيف الأساسية">
 <AnalysisStageDataList rows={[
   ['نوع القضية الرئيسي', data.caseMainType],
   ['النوع الفرعي', data.caseSubType],
   ['المحكمة المختصة', data.courtType],
   ['الطبيعة الإجرائية', data.proceduralNature],
   ['مستعجلة؟', data.isUrgentOrSummary],
 ]} />
 </AnalysisStageSectionCard>

 {data.justificationSummary && <details className="office-panel office-analysis-stage-section office-analysis-stage-disclosure">
   <summary>ملخص التبرير</summary>
   <p>{data.justificationSummary}</p>
 </details>}
 </>
 )}
 </UnifiedStepShell>
 );
};

export default LawsuitCaseType;
