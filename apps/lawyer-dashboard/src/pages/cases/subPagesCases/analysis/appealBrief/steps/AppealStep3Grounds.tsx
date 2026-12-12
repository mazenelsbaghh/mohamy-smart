import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline, IoArrowForwardOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { readAppealItems } from '../appealResults';
import AppealResultList from './AppealResultList';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep3Props = {
 nextStep: () => void;
 prevStep: () => void;

 selectedFacts?: string[];};

const AppealStep3Grounds = ({ nextStep, prevStep , selectedFacts }: TAppealStep3Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const groundsData = useAppSelector((s) => s.appealBrief.outputs[3]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefGrounds',
 autoSubmit: true,
 inputJson: buildAnalysisInput((caseId as string) || caseId ||"", selectedFacts || []), 
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 3, result: parsed })),
 });

 const grounds = readAppealItems(groundsData?.grounds);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !groundsData}
 hasFailed={hasFailed && !groundsData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={groundsData ? "أوجه الطعن" : undefined}
 sidebar={groundsData ? (
 <>
 <AnalysisStageSidebarCard
 label="عدد أوجه الطعن"
 value={grounds.length.toLocaleString('ar-EG')}
 valueClassName="text-xl"
 description={grounds.length ? 'راجع الأوجه المقترحة قبل الانتقال للطلبات.' : 'لم ترد أوجه طعن في هذه النتيجة.'}
 />
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="الطلبات المقترحة"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 <AnalysisStageActionButton
 label="العودة"
 icon={IoArrowForwardOutline}
 onClick={prevStep}
 variant="secondary"
 />
 </div>
 </>
 ) : undefined}
 >
 {groundsData && (
 <AnalysisStageSectionCard label="أوجه الطعن الجوهرية المُصاغة">
 <AppealResultList items={grounds} emptyText="لم ترد أوجه طعن في هذه النتيجة." />
 </AnalysisStageSectionCard>
 )}
 </UnifiedStepShell>
 );
};

export default AppealStep3Grounds;
