import { parseWorkflowJobResult } from"@mohamy/shared-utils";
import WorkflowDraftDownload from '../../../../../../components/analysisWorkflow/WorkflowDraftDownload';
import { Link, useParams } from'react-router-dom';
import { IoCheckmarkCircleOutline, IoCloseCircleOutline } from'react-icons/io5';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { hydrateRulingStep } from'../../../../../../redux/rulingAnalysis/rulingAnalysisWorkflowSlice';
import { useAnalysisStep } from'../../../../../../hooks/useAnalysisStep';
import type { TAppealViability } from'../../../../../../redux/shared/workflowTypes';
import {
 UnifiedStepShell,
 AnalysisStageBanner,
 AnalysisStageNumberedList,
 AnalysisStageSectionCard,
 AnalysisStageSidebarCard,
} from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { buildAnalysisInput } from'../../../../../../components/analysisWorkflow/analysisFacts';
import { readRulingAppealResult } from '../rulingResults';

type TRulingStep4Props = {
 selectedFacts: string[];
};

const RulingStep4AppealViability = ({ selectedFacts }: TRulingStep4Props) => {
 const { id: caseId } = useParams<{ id: string }>();
 const dispatch = useAppDispatch();
 
 // Legacy Redux state
 const defectsEvaluation = useAppSelector((s) => s.rulingAnalysis.outputs[3]);
 const appealViability = useAppSelector((s) => s.rulingAnalysis.outputs[4]);

 const { isLoading, hasFailed, errorMessage, retry, charge } = useAnalysisStep<TAppealViability>({
 parseResult: parseWorkflowJobResult,
 caseId: caseId as string,
 stepType:'RulingAnalysisFeasibilityReport',
 autoSubmit: !appealViability && Boolean(defectsEvaluation), // Only run if Phase 3 exists
 inputJson: buildAnalysisInput(caseId ||'', selectedFacts),
 onHydrate: (parsed) => dispatch(hydrateRulingStep({ stepNumber: 4, result: parsed })),
 });

 const { viability, assessment, strength, grounds, conclusion } = readRulingAppealResult(appealViability);

 return (
 <UnifiedStepShell
 isLoading={isLoading && !appealViability}
 hasFailed={hasFailed && !appealViability}
 errorMessage={errorMessage}
 onRetry={retry}
 charge={charge}
 title={appealViability ? "خلاصة الطعن" : undefined}
 actions={appealViability && <>
   <WorkflowDraftDownload caseId={caseId} name="تقرير تحليل الحكم" label="تنزيل التقرير Word"
     text={['تقرير تحليل الحكم', assessment, strength, conclusion, ...grounds].filter(Boolean).join('\n\n')} />
   {caseId && <Link className="office-link" to={'/cases/' + caseId + '/document-selection/appeal-brief'}>فتح صحيفة الاستئناف</Link>}
 </>}
 sidebar={appealViability ? (
 <AnalysisStageSidebarCard
 label="قوة الطعن حسب التحليل"
 value={strength || 'لم ترد في النتيجة'}
 valueClassName={strength ? 'text-5xl' : 'text-xl'}
 />
 ) : undefined}
 >
  {appealViability && (
  <>
  {viability === undefined ? (
    <AnalysisStageSectionCard label="تقييم جدوى الطعن">
      <p>{assessment}</p>
    </AnalysisStageSectionCard>
  ) : (
    <AnalysisStageBanner label="تقييم جدوى الطعن" tone={viability ? 'success' : 'danger'}
      icon={viability ? <IoCheckmarkCircleOutline /> : <IoCloseCircleOutline />}>
      <strong className="text-xl font-extrabold">
        {assessment}
      </strong>
    </AnalysisStageBanner>
  )}

  <AnalysisStageSectionCard label="الخلاصة التحليلية">
  <p className="text-sm leading-[2.2] app-text-muted">
  {conclusion || 'لم ترد خلاصة مكتوبة في نتيجة التحليل.'}
  </p>
  </AnalysisStageSectionCard>

  {grounds.length > 0 && (
  <AnalysisStageSectionCard label="الأسباب المقترحة في النتيجة">
  <AnalysisStageNumberedList items={grounds} />
  </AnalysisStageSectionCard>
  )}
  </>
  )}
 </UnifiedStepShell>
 );
};

export default RulingStep4AppealViability;
