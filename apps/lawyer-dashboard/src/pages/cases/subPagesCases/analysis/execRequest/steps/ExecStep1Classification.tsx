import { parseJobResult } from"@mohamy/shared-utils";
import { useParams } from'react-router-dom';
import { IoArrowBackOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateStep } from'../../../../../../redux/execRequest/execRequestSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import {
 UnifiedStepShell,
 AnalysisStageActionButton,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';

type TExecStep1Props = {
 nextStep: () => void;
 selectedFacts: string[];
};

const ExecStep1Classification = ({ nextStep, selectedFacts }: TExecStep1Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 const classification = useAppSelector((s) => s.execRequest.outputs[1]);


 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep({
 parseResult: parseJobResult,
 caseId: caseId as string,
 stepType:'ExecRequestClassification',
 autoSubmit: !classification,
 inputJson: buildAnalysisInput(caseId ||'', selectedFacts),
 onHydrate: (parsed) => dispatch(hydrateStep({ stepNumber: 1, result: parsed })),
 });

 return (
 <UnifiedStepShell
 isLoading={isLoading && !classification}
 hasFailed={hasFailed && !classification}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={classification ? "نوع الطلب وسند التنفيذ" : undefined}
 sidebar={classification ? (
 <>
 <AnalysisStageSidebarCard
 label="نوع الطلب المستخرج"
 value={classification.requestType}
 valueClassName="text-2xl"
 description="طابق المطلوب تنفيذه مع منطوق السند."
 />
 <AnalysisStageActionButton
 label="صياغة المبررات"
 icon={IoArrowBackOutline}
 onClick={nextStep}
 />
 </>
 ) : undefined}
 >
 {classification && (
 <>
 <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
 <AnalysisStageSectionCard label="نوع الطلب التنفيذي">
 <span className="office-analysis-result-tag">
 {classification.requestType}
 </span>
 </AnalysisStageSectionCard>

 <AnalysisStageSectionCard label="درجة الاستعجال">
 <span className="office-analysis-result-tag">
 {({ high: 'مرتفع', medium: 'متوسط', low: 'منخفض', urgent: 'عاجل' } as Record<string, string>)[classification.urgencyLevel?.toLowerCase() ?? ''] || classification.urgencyLevel || 'عادي'}
 </span>
 </AnalysisStageSectionCard>
 </div>

 <AnalysisStageSectionCard label="السند التنفيذي والأساس القانوني">
 <p className="text-sm leading-relaxed app-text-muted">
 {classification.legalBasis}
 </p>
 </AnalysisStageSectionCard>

 <AnalysisStageSectionCard label="أسباب التنفيذ">
 <p className="text-sm leading-relaxed app-text-muted">
 {classification.executionGrounds}
 </p>
 </AnalysisStageSectionCard>
 </>
 )}
 </UnifiedStepShell>
 );
};

export default ExecStep1Classification;

