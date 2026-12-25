import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { readAppealJudgment } from '../appealResults';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep1Props = {
 nextStep: () => void;

 selectedFacts?: string[];
};

const AppealStep1JudgmentData = ({ nextStep, selectedFacts }: TAppealStep1Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();

 const judgmentData = useAppSelector((s) => s.appealBrief.outputs[1]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefJudgmentData',
 autoSubmit: !judgmentData,
 inputJson: buildAnalysisInput((caseId as string) || caseId ||"", selectedFacts || []), // Or buildAnalysisInput if facts are required
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 1, result: parsed })),
 });

 const { courtInformation, parties, verdict } = readAppealJudgment(judgmentData ?? null);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !judgmentData}
 hasFailed={hasFailed && !judgmentData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={judgmentData ? "بيانات الحكم المطعون فيه" : undefined}
 sidebar={judgmentData ? (
 <>
 <AnalysisStageSidebarCard
 label="منطوق الحكم"
 value={verdict ?? 'لم يرد في النتيجة'}
 valueClassName="text-xl"
 description={verdict ? 'راجع منطوق الحكم قبل تحليل أسبابه.' : 'راجع صورة الحكم للتأكد من منطوقه.'}
 />
 <AnalysisStageActionButton
 label="تحليل الأسباب"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 </>
 ) : undefined}
 >
 {judgmentData && (
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <AnalysisStageSectionCard label="معلومات المحكمة">
 <p className="text-sm leading-relaxed app-text-muted">
 {courtInformation ?? 'لم ترد بيانات المحكمة في نتيجة التحليل.'}
 </p>
 </AnalysisStageSectionCard>

 <AnalysisStageSectionCard label="أطراف الخصومة">
 <p className="text-sm leading-relaxed app-text-muted">
 {parties ?? 'لم ترد أسماء الأطراف في نتيجة التحليل.'}
 </p>
 </AnalysisStageSectionCard>
 </div>
 )}
 </UnifiedStepShell>
 );
};

export default AppealStep1JudgmentData;
