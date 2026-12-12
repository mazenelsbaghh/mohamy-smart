import { useCallback, useMemo } from"react";
import {
 UnifiedStepShell,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
 AnalysisStageActionButton,
 AnalysisStageListItem,
} from"../../../../../../components/analysisWorkflow/UnifiedStepShell";
import { useAnalysisStep } from"../../../../../../hooks/useAnalysisStep";
import { hydrateStatementStep } from"../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice";
import { normalizeLawsuitRequests } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitRequests';
import type { TLawsuitRequests } from"../../../../../../redux/shared/workflowTypes";
import { buildAnalysisInput } from"../../../../../../components/analysisWorkflow/analysisFacts";
import { IoArrowBackOutline, IoArrowForwardOutline } from"react-icons/io5";
import { useAppDispatch, useAppSelector } from"../../../../../../hooks/reduxHooks";

type LawsuitRequestsProps = {
 nextStep: () => void;
 prevStep: () => void;
 caseId: string;
 caseType?: { caseMainType: string; caseSubType: string; courtType: string } | null;
 selectedFacts?: string[];
};

const LawsuitRequests = ({ caseId, nextStep, prevStep, caseType, selectedFacts = [] }: LawsuitRequestsProps) => {
	 const dispatch = useAppDispatch();
	 const rawHydratedData = useAppSelector(
	 (state) => state.preparingStatementOfClaimsSlice.outputs[6],
	 );
 const hydratedData = useMemo(
 () => normalizeLawsuitRequests(rawHydratedData, caseId),
 [rawHydratedData, caseId],
 );

 const inputJson = useMemo(
 () =>
 buildAnalysisInput(caseId, selectedFacts, {
 caseMainType: caseType?.caseMainType ??'',
 caseSubType: caseType?.caseSubType ??'',
 courtType: caseType?.courtType ??'',
 }),
 [caseId, selectedFacts, caseType?.caseMainType, caseType?.caseSubType, caseType?.courtType],
 );

 const onHydrate = useCallback(
 (parsed: TLawsuitRequests) => {
 dispatch(hydrateStatementStep({ stepNumber: 6, result: parsed }));
 },
 [dispatch],
 );

 const {
 isLoading,
	 hasFailed,
	 errorMessage,
	 result,
	 submit,
	 retry, charge,
	 } = useAnalysisStep<TLawsuitRequests>({
	 caseId,
	 stepType:'LawsuitRequests',
	 autoSubmit: !hydratedData,
	 inputJson,
	 onHydrate,
	 });

 const normalizedRequests = hydratedData ?? normalizeLawsuitRequests(result, caseId);

 const requestGroups = normalizedRequests
 ? [
 { title:'الطلبات الأصلية', items: normalizedRequests.principalRequests },
 { title:'الطلبات الاحتياطية', items: normalizedRequests.subsidiaryRequests },
 { title:'الطلبات الإجرائية', items: normalizedRequests.proceduralRequests },
 ].filter((g) => g.items.length > 0)
 : [];

 return (
 <UnifiedStepShell
	 isLoading={isLoading && !normalizedRequests}
	 hasFailed={hasFailed && !normalizedRequests}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 loadingTitle="جاري تنسيق الطلبات الختامية..."
 loadingSubtitle="يقوم النظام الاستدلالي ببناء الطلبات الأصلية والاحتياطية والإجرائية اعتمادًا على الوقائع والأساس القانوني المعتمد."
 title="تنسيق الطلبات الختامية للدعوى"
 actions={
 caseType?.caseMainType && <span className="office-analysis-result-tag">{caseType.caseMainType}</span>
 }
 sidebar={
 <>
 <AnalysisStageSidebarCard
 label="إجمالي الطلبات"
 value={requestGroups.reduce((count, group) => count + group.items.length, 0).toLocaleString('ar-EG')}
 />

 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label={
 normalizedRequests
 ?'الانتقال إلى الصحيفة'
 : isLoading
 ?'جاري إعداد المرحلة...'
 :'إعداد الطلبات'
 }
 icon={IoArrowBackOutline}
 onClick={() => (normalizedRequests ? nextStep() : submit())}
 disabled={isLoading}
 />
 <AnalysisStageActionButton label="العودة إلى الأساس القانوني" icon={IoArrowForwardOutline} onClick={prevStep} variant="secondary" />
 </div>
 </>
 }
 >
 {normalizedRequests && requestGroups.length === 0 && <AnalysisStageSectionCard label="الطلبات الختامية">
   <p>لم ترد طلبات ختامية في النتيجة.</p>
 </AnalysisStageSectionCard>}
 {requestGroups.map((group) => (
 <AnalysisStageSectionCard key={group.title} label={group.title}>
 <ol className="flex flex-col gap-3" role="list">
 {group.items.map((item) => (
 <AnalysisStageListItem key={item.id} index={item.requestNumber}>
   <strong className="whitespace-pre-wrap text-[var(--office-text)]">{item.requestText}</strong>
   {item.legalReference && <p className="whitespace-pre-wrap">{item.legalReference}</p>}
 </AnalysisStageListItem>
 ))}
 </ol>
 </AnalysisStageSectionCard>
 ))}
 </UnifiedStepShell>
 );
};

export default LawsuitRequests;
