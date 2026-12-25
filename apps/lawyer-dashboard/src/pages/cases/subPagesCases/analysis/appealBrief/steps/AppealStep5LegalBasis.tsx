import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline, IoArrowForwardOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { readAppealSources } from '../appealResults';
import AppealResultList from './AppealResultList';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep5Props = {
 nextStep: () => void;
 prevStep: () => void;

 selectedFacts?: string[];};

const AppealStep5LegalBasis = ({ nextStep, prevStep , selectedFacts }: TAppealStep5Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const legalBasisData = useAppSelector((s) => s.appealBrief.outputs[5]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefLegalBasis',
 autoSubmit: !legalBasisData,
 inputJson: buildAnalysisInput((caseId as string) || caseId ||"", selectedFacts || []), 
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 5, result: parsed })),
 });

 const sources = readAppealSources(legalBasisData ?? null);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !legalBasisData}
 hasFailed={hasFailed && !legalBasisData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={legalBasisData ? "السند القانوني" : undefined}
 sidebar={legalBasisData ? (
 <>
 <AnalysisStageSidebarCard
 label="السند القانوني"
 value={sources.length ? 'بيانات متاحة' : 'لم يرد في النتيجة'}
 valueClassName="text-xl"
 />
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="انتقل لصحيفة الاستئناف"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 <AnalysisStageActionButton
 label="العودة إلى الطلبات"
 icon={IoArrowForwardOutline}
 onClick={prevStep}
 variant="secondary"
 />
 </div>
 </>
 ) : undefined}
 >
 {legalBasisData && (
   <AnalysisStageSectionCard label="المواد والسوابق ووجه الاستدلال">
     {sources.length ? sources.map(({ articles, principles, notes }, index) => (
       <div key={index} className="grid gap-4 border-b border-[var(--office-line)] py-4 first:pt-0 last:border-0 last:pb-0">
         {articles.length > 0 && <section>
           <h4 className="mb-2 font-bold">النصوص القانونية</h4>
           <AppealResultList items={articles} />
         </section>}
         {principles.length > 0 && <section>
           <h4 className="mb-2 font-bold">المبادئ القضائية</h4>
           <AppealResultList items={principles} />
         </section>}
         {notes && <section>
           <h4 className="mb-2 font-bold">وجه الاستدلال</h4>
           <p className="app-text-muted">{notes}</p>
         </section>}
       </div>
     )) : <p>لم يرد سند قانوني في نتيجة التحليل.</p>}
   </AnalysisStageSectionCard>
 )}
 </UnifiedStepShell>
  );
};

export default AppealStep5LegalBasis;
