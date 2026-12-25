import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline, IoArrowForwardOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { readAppealRequests } from '../appealResults';
import AppealResultList from './AppealResultList';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep4Props = {
 nextStep: () => void;
 prevStep: () => void;

 selectedFacts?: string[];};

const AppealStep4Requests = ({ nextStep, prevStep , selectedFacts }: TAppealStep4Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const requestsData = useAppSelector((s) => s.appealBrief.outputs[4]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefRequests',
 autoSubmit: !requestsData,
 inputJson: buildAnalysisInput((caseId as string) || caseId ||"", selectedFacts || []), 
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 4, result: parsed })),
 });

 const requests = readAppealRequests(requestsData ?? null);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !requestsData}
 hasFailed={hasFailed && !requestsData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={requestsData ? "الطلبات" : undefined}
 sidebar={requestsData ? (
 <>
 <AnalysisStageSidebarCard
 label="إجمالي الطلبات"
 value={requests.length.toLocaleString('ar-EG')}
 valueClassName="text-xl"
 description={requests.length ? 'تأكد إن كل طلب مرتبط بوجه من أوجه الطعن.' : 'لم ترد طلبات في هذه النتيجة.'}
 />
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="السند القانوني"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 <AnalysisStageActionButton
 label="العودة إلى أوجه الطعن"
 icon={IoArrowForwardOutline}
 onClick={prevStep}
 variant="secondary"
 />
 </div>
 </>
 ) : undefined}
 >
 {requestsData && (
 <AnalysisStageSectionCard label="الطلبات المقترحة">
 <AppealResultList items={requests} emptyText="لم ترد طلبات في هذه النتيجة." />
 </AnalysisStageSectionCard>
 )}
 </UnifiedStepShell>
 );
};

export default AppealStep4Requests;
