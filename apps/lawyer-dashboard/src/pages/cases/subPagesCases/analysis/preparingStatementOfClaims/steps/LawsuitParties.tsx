import { useMemo } from'react';
import { IoArrowBackOutline, IoArrowForwardOutline, IoPeople } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import {
 UnifiedStepShell,
 AnalysisStageSectionCard,
 AnalysisStageDataList,
 AnalysisStageSidebarCard,
 AnalysisStageActionButton,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { hydrateStatementStep } from'../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import { normalizeLawsuitParties } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitParties';
import type { TLawsuitParties } from'../../../../../../redux/shared/workflowTypes';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';

type TLawsuitPartiesProps = {
 nextStep: () => void;
 prevStep: () => void;
 caseId: string;
 caseType?: { caseMainType: string; caseSubType: string; courtType: string } | null;
 selectedFacts?: string[];
};

const LawsuitParties = ({ caseId, nextStep, prevStep, caseType, selectedFacts = [] }: TLawsuitPartiesProps) => {
 const dispatch = useAppDispatch();
 const savedParties = useAppSelector(state => state.preparingStatementOfClaimsSlice.outputs[2]);
 const lawsuitParties = useMemo(() => normalizeLawsuitParties(savedParties, caseId), [savedParties, caseId]);

 const inputJson = useMemo(
 () => buildAnalysisInput(caseId, selectedFacts, {
 caseMainType: caseType?.caseMainType,
 caseSubType: caseType?.caseSubType,
 courtType: caseType?.courtType,
 }),
 [caseId, selectedFacts, caseType?.caseMainType, caseType?.caseSubType, caseType?.courtType],
 );

	 const { isLoading, hasFailed, errorMessage, submit, retry, charge } = useAnalysisStep<TLawsuitParties>({
	 caseId,
	 stepType:'LawsuitParties',
	 autoSubmit: !lawsuitParties,
	 inputJson,
 onHydrate: (parsed) => {
 dispatch(hydrateStatementStep({ stepNumber: 2, result: parsed }));
 },
 });

 const handleAction = () => {
 if (lawsuitParties) {
 nextStep();
 return;
 }
 submit();
 };

 return (
 <UnifiedStepShell
 isLoading={isLoading && !lawsuitParties}
 hasFailed={hasFailed && !lawsuitParties}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 loadingTitle="جاري إعداد أطراف الدعوى..."
 loadingSubtitle="يقوم المحرك الذكي بتجميع الخصوم، تدقيق صفاتهم القانونية، وربط بياناتهم الأساسية بصياغة الصحيفة."
 title={lawsuitParties ? "أطراف الدعوى وصفاتهم" : undefined}
 actions={lawsuitParties && caseType?.caseMainType && <span className="office-analysis-result-tag">{caseType.caseMainType}</span>}
 sidebar={lawsuitParties ? (
 <>
 <AnalysisStageSidebarCard
 label="عدد الأطراف"
 value={lawsuitParties.parties.length.toLocaleString('ar-EG')}
 tone="accent"
 icon={<IoPeople />}
 />
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="موضوع الدعوى ووقائعها"
 icon={IoArrowBackOutline}
 onClick={handleAction}
 disabled={isLoading}
 />
 <AnalysisStageActionButton label="العودة إلى نوع الدعوى" icon={IoArrowForwardOutline} onClick={prevStep} variant="secondary" />
 </div>
 </>
 ) : undefined}
 >
 {lawsuitParties?.parties.length === 0 && <AnalysisStageSectionCard label="الأطراف">
   <p>لم ترد بيانات أطراف في نتيجة هذه المرحلة.</p>
 </AnalysisStageSectionCard>}
 {lawsuitParties?.parties.map(party => (
 <AnalysisStageSectionCard key={party.id} label={party.role || 'طرف في الدعوى'}>
   <h4 className="mb-1 text-lg font-bold">{party.name || 'الاسم غير وارد'}</h4>
   {party.type && <p className="mb-3">{({ individual: 'شخص طبيعي', company: 'شركة', organization: 'مؤسسة', entity: 'شخص اعتباري' } as Record<string, string>)[party.type.toLowerCase()] ?? party.type}</p>}
   <AnalysisStageDataList rows={[
     ['الصفة القانونية', party.legalCapacity],
     ['الرقم القومي', party.nationalId],
     ['العنوان', party.address],
   ]} />
 </AnalysisStageSectionCard>
 ))}
 </UnifiedStepShell>
 );
};

export default LawsuitParties;
