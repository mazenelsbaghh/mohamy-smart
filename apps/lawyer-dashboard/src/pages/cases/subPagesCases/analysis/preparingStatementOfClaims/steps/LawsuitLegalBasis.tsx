import { useCallback, useMemo } from'react';
import { IoArrowBackOutline, IoArrowForwardOutline } from'react-icons/io5';
import {
 UnifiedStepShell,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
 AnalysisStageActionButton,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { hydrateStatementStep } from'../../../../../../redux/analysis/preparingStatementOfClaims/preparingStatementOfClaimsUnifiedSlice';
import { normalizeLawsuitLegalBasis } from '../../../../../../redux/analysis/preparingStatementOfClaims/normalizeLawsuitLegalBasis';
import type { TLawsuitLegalBasis } from'../../../../../../redux/shared/workflowTypes';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';

type LawsuitLegalBasisProps = {
 nextStep: () => void;
 prevStep: () => void;
 caseId: string;
 caseType?: { caseMainType: string; caseSubType: string; courtType: string } | null;
 selectedFacts?: string[];
};

function LegalReferenceEntry({ title, text, applicationNotes, sessionDate }: {
 title: string;
 text: string;
 applicationNotes: string;
 sessionDate?: string;
}) {
 return <li className="grid gap-2 py-4 first:pt-0 last:pb-0">
   <h4 className="text-lg font-bold text-[var(--office-text)]">{title}</h4>
   {sessionDate && <p className="text-sm text-[var(--office-muted)]">تاريخ الجلسة · {sessionDate}</p>}
   {text && <p className="whitespace-pre-wrap text-base leading-relaxed text-[var(--office-text)]">{text}</p>}
   {applicationNotes && <p className="whitespace-pre-wrap rounded-[9px] bg-[var(--office-soft)] px-3 py-2 text-base leading-relaxed text-[var(--office-muted)]">
     <strong className="block text-[var(--office-text)]">وجه الاستدلال</strong>
     {applicationNotes}
   </p>}
 </li>;
}

const LawsuitLegalBasis = ({ caseId, nextStep, prevStep, caseType, selectedFacts = [] }: LawsuitLegalBasisProps) => {
	 const dispatch = useAppDispatch();
	 const rawHydratedData = useAppSelector(
	 (state) => state.preparingStatementOfClaimsSlice.outputs[5],
	 );
 const hydratedData = useMemo(
 () => normalizeLawsuitLegalBasis(rawHydratedData, caseId),
 [rawHydratedData, caseId],
 );

 const inputJson = useMemo(
 () => buildAnalysisInput(caseId, selectedFacts, {
 caseMainType: caseType?.caseMainType,
 caseSubType: caseType?.caseSubType,
 courtType: caseType?.courtType,
 }),
 [caseId, selectedFacts, caseType?.caseMainType, caseType?.caseSubType, caseType?.courtType],
 );

  const parseResult = useCallback((json: string): TLawsuitLegalBasis => {
 const normalized = normalizeLawsuitLegalBasis(JSON.parse(json), caseId);
 return normalized ?? { caseId, legalTexts: [], cassationRulings: [] };
  }, [caseId]);

	  const {
	  isLoading,
	 hasFailed,
	 errorMessage,
	 result,
	 retry, charge,
	 } = useAnalysisStep<TLawsuitLegalBasis>({
	 caseId,
	 stepType:'LawsuitLegalBasis',
	 autoSubmit: !hydratedData,
	 inputJson,
 parseResult,
 onHydrate: (parsed) => {
 dispatch(hydrateStatementStep({ stepNumber: 5, result: parsed }));
 },
	 });

	 const data = hydratedData ?? result;

 const totalReferences = data
 ? data.legalTexts.length + data.cassationRulings.length
 : 0;

 return (
 <UnifiedStepShell
	 isLoading={isLoading && !data}
	 hasFailed={hasFailed && !data}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 loadingTitle="جاري تأسيس الأساس القانوني للدعوى..."
 loadingSubtitle="يقوم المحرك الذكي باستخراج النصوص القانونية وأحكام النقض ذات الصلة وربطها مباشرة بوقائع الدعوى."
 title="الأساس القانوني"
 actions={
 caseType?.caseMainType && <span className="office-analysis-result-tag">{caseType.caseMainType}</span>
 }
 sidebar={
 <>
 <AnalysisStageSidebarCard
 label="المراجع الواردة"
 value={totalReferences.toLocaleString('ar-EG')}
 />

 {data && (
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton label="راجع الطلبات" icon={IoArrowBackOutline} onClick={nextStep} />
 <AnalysisStageActionButton label="العودة إلى موضوع الدعوى" icon={IoArrowForwardOutline} onClick={prevStep} variant="secondary" />
 </div>
 )}
 </>
 }
 >
 {data && (
 <>
 <AnalysisStageSectionCard label="النصوص القانونية">
 {data.legalTexts.length ? <ul className="divide-y divide-[var(--office-line)]" role="list">
 {data.legalTexts.map(text => (
   <LegalReferenceEntry key={text.id}
     title={[text.lawName, text.articleNumber && `المادة ${text.articleNumber}`].filter(Boolean).join(' · ') || 'نص قانوني'}
     text={text.articleText} applicationNotes={text.applicationNotes} />
 ))}
 </ul> : <p>لم ترد نصوص قانونية في النتيجة.</p>}
 </AnalysisStageSectionCard>

 <AnalysisStageSectionCard label="الأحكام القضائية">
 {data.cassationRulings.length ? <ul className="divide-y divide-[var(--office-line)]" role="list">
 {data.cassationRulings.map(ruling => (
   <LegalReferenceEntry key={ruling.id}
     title={[ruling.court, ruling.appealNumber && `${ruling.court?.includes('الدستورية') ? 'القضية' : 'الطعن'} رقم ${ruling.appealNumber}`,
       ruling.judicialYear && `السنة القضائية ${ruling.judicialYear}`].filter(Boolean).join(' · ') || 'حكم قضائي'}
     text={ruling.rulingText} sessionDate={ruling.sessionDate} applicationNotes={ruling.applicationNotes} />
 ))}
 </ul> : <p>لم ترد أحكام قضائية في النتيجة.</p>}
 </AnalysisStageSectionCard>
 </>
 )}
 </UnifiedStepShell>
 );
};

export default LawsuitLegalBasis;
