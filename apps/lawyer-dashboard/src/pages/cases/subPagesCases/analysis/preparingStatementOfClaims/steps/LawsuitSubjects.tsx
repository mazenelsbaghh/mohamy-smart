import { useMemo } from 'react';
import { IoArrowBackOutline, IoArrowForwardOutline, IoRefreshOutline } from'react-icons/io5';
import {
 UnifiedStepShell,
 AnalysisStageSectionCard,
 AnalysisStageActionButton,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { hydrateStatementStep } from'../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import type { TLawsuitSubjects } from'../../../../../../redux/shared/workflowTypes';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';

type TLawsuitSubjectsProps = {
 nextStep: () => void;
 prevStep: () => void;
 caseId: string;
 caseType?: { caseMainType: string; caseSubType: string; courtType: string } | null;
 selectedFacts?: string[];
};

const LawsuitSubjects = ({ caseId, nextStep, prevStep, caseType, selectedFacts = [] }: TLawsuitSubjectsProps) => {
 const dispatch = useAppDispatch();
 const hydratedData = useAppSelector((state) => state.preparingStatementOfClaimsSlice.outputs[3]) as TLawsuitSubjects | undefined | null;

  const inputJson = useMemo(() => buildAnalysisInput(caseId, selectedFacts, {
  caseMainType: caseType?.caseMainType,
  caseSubType: caseType?.caseSubType,
  courtType: caseType?.courtType,
  }), [caseId, selectedFacts, caseType?.caseMainType, caseType?.caseSubType, caseType?.courtType]);

 const { isLoading, hasFailed, errorMessage, retry, charge, submit } = useAnalysisStep<TLawsuitSubjects>({
 caseId,
 stepType:'LawsuitSubjects',
 autoSubmit: !hydratedData,
 inputJson,
 onHydrate: (parsed) => {
 dispatch(hydrateStatementStep({ stepNumber: 3, result: parsed }));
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
 dispatch(hydrateStatementStep({ stepNumber: 3, result: null }));
 submit();
 };

 return (
 <UnifiedStepShell
 isLoading={isLoading && !data}
 hasFailed={hasFailed && !data}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 loadingTitle="جاري صياغة موضوع الدعوى ووقائعها..."
 loadingSubtitle="يقوم النظام بصياغة السرد الواقعي المعتمد للصحيفة باعتباره موضوع الدعوى ووقائعها في قسم واحد."
 title={data ? "موضوع الدعوى ووقائعها" : undefined}
 actions={data && caseType?.caseMainType && <span className="office-analysis-result-tag">{caseType.caseMainType}</span>}
 sidebar={data ? (
 <>
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="الانتقال إلى الأساس القانوني"
 icon={IoArrowBackOutline}
 onClick={handlePrimaryAction}
 disabled={isLoading}
 />
 <AnalysisStageActionButton label="العودة إلى الأطراف" icon={IoArrowForwardOutline} onClick={prevStep} variant="secondary" />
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
    <AnalysisStageSectionCard label="نص الموضوع">
      {data.subjectTitle && <h4 className="mb-2 text-lg font-bold">{data.subjectTitle}</h4>}
      <p className="whitespace-pre-wrap">{data.subjectFullText || 'لم يرد نص للموضوع في النتيجة.'}</p>
    </AnalysisStageSectionCard>
  )}
 </UnifiedStepShell>
 );
};

export default LawsuitSubjects;
