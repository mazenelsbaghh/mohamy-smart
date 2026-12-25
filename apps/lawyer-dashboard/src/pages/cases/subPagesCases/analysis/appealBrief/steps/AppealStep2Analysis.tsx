import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline, IoArrowForwardOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/appealBrief/appealBriefSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import { firstAppealText, readAppealFindings } from '../appealResults';
import AppealResultList from './AppealResultList';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';

type TAppealStep2Props = {
 nextStep: () => void;
 prevStep: () => void;

 selectedFacts?: string[];};

const AppealStep2Analysis = ({ nextStep, prevStep , selectedFacts }: TAppealStep2Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const analysisData = useAppSelector((s) => s.appealBrief.outputs[2]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'AppealBriefReasoningAnalysis',
 autoSubmit: !analysisData,
 inputJson: buildAnalysisInput((caseId as string) || caseId ||"", selectedFacts || []), 
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 2, result: parsed })),
 });

 const findings = readAppealFindings(analysisData ?? null);
 const reasoning = firstAppealText(analysisData?.analysis, analysisData?.reasoningAnalysis, analysisData?.defectsSummary);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !analysisData}
 hasFailed={hasFailed && !analysisData}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={analysisData ? "تحليل الأسباب والعيوب" : undefined}
 sidebar={analysisData ? (
 <>
 <AnalysisStageSidebarCard
 label="العيوب المحتملة"
 value={findings.length.toLocaleString('ar-EG')}
 valueClassName="text-xl"
 description={findings.length ? 'راجع الملاحظات قبل الانتقال لأوجه الطعن.' : 'لم ترد عيوب قانونية في نتيجة التحليل.'}
 />
 <div className="flex flex-col gap-2">
 <AnalysisStageActionButton
 label="أوجه الطعن"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 <AnalysisStageActionButton
 label="العودة إلى بيانات الحكم"
 icon={IoArrowForwardOutline}
 onClick={prevStep}
 variant="secondary"
 />
 </div>
 </>
 ) : undefined}
 >
 {analysisData && (
 <>
 <AnalysisStageSectionCard label="التحليل الشامل للحيثيات">
 <p className="text-sm leading-relaxed app-text-muted">
 {reasoning ?? 'لم يرد شرح لأسباب الحكم في نتيجة التحليل.'}
 </p>
 </AnalysisStageSectionCard>

 <AnalysisStageSectionCard label="العيوب القانونية المحتملة">
 <AppealResultList items={findings} emptyText="لم ترد عيوب قانونية في نتيجة التحليل." />
 </AnalysisStageSectionCard>
 </>
 )}
 </UnifiedStepShell>
 );
};

export default AppealStep2Analysis;
