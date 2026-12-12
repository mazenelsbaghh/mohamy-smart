import { useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { OfficeButton } from '../../../../../../components/office/OfficeUI';
import { AiPointConfirmDialog } from '../../../../../../components/aiPoints';
import type { AiRepeatIntent } from '../../../../../../redux/aiJobs/aiPointTypes';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { hydrateStep } from'../../../../../../redux/analysis/smartAnalysisSlice';
import { UnifiedStepShell, AnalysisStageNumberedList } from '../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { AnalysisStepFailure } from '../../../../../../components/analysisWorkflow/AnalysisStepShell';

type TLegalAnalysis = {
 finalFacts: string;
 caseFacts: string;
 goToDefenses: () => void;
 caseId: string;
 readOnly: boolean;
};

const LegalAnalysis = ({ finalFacts, caseFacts, goToDefenses, caseId, readOnly }: TLegalAnalysis) => {
 const dispatch = useAppDispatch();
 const outputs = useAppSelector((state) => state.smartAnalysis.outputs);
 const singleCase = useAppSelector((state) => state.cases.singleCase);
 const analysis = outputs[1];
 const defenses = outputs[2];
 const currentJob = useAppSelector(state => state.aiJobs.jobs.FactAnalysis);
 const factAnalysisJob = !readOnly && currentJob?.caseId === caseId ? currentJob : undefined;
 const factSubmission = useAppSelector(state => readOnly ? undefined : readAiJobSubmission(state.aiJobs, caseId, 'FactAnalysis'));
 const defensesSubmission = useAppSelector(state => readOnly ? undefined : readAiJobSubmission(state.aiJobs, caseId, 'GenerateDefenses'));

 const balance = useAppSelector(state => state.subscription.aiPointBalance);
 const [error, setError] = useState<string | null>(null);
 const [repeatIntent, setRepeatIntent] = useState<AiRepeatIntent | null>(null);

 const isFactJobActive = factAnalysisJob?.status === 'Queued' || factAnalysisJob?.status === 'Processing';
 const isFactPending = isFactJobActive || Boolean(factSubmission && !factSubmission.errorMessage);
 const isGeneratingDefenses = Boolean(defensesSubmission && !defensesSubmission.errorMessage);
 const defensesError = defensesSubmission?.errorMessage;
 const hasFactFailed = factAnalysisJob?.status === 'Failed';
 const hasMissingAnalysis = !analysis && factAnalysisJob?.status === 'Completed';
 const effectiveFacts = finalFacts || caseFacts || analysis?.legalFactsSummary.join('\n') || '';
 const displayFactSummary = analysis?.legalFactsSummary.length
   ? analysis.legalFactsSummary
   : effectiveFacts.split(/\n+/).map(item => item.trim()).filter(Boolean);

 const submitFactAnalysis = async (intent?: AiRepeatIntent) => {
   if (isFactPending || readOnly) return;
   if (!effectiveFacts.trim()) {
     setError('ارجع لمراجعة الوقائع واختر الوقائع قبل بدء التحليل.');
     return;
   }
   setError(null);
   setRepeatIntent(null);

   const submitted = await dispatch(thunkSubmitAiJob({
     caseId, stepType: 'FactAnalysis', inputJson: JSON.stringify({ caseId, caseFacts: effectiveFacts }),
     ...(intent && { repeatIntent: intent, confirmationAcceptedAt: new Date().toISOString() }),
   }));
   if (analysis && thunkSubmitAiJob.fulfilled.match(submitted)) {
     dispatch(hydrateStep({ stepNumber: 1, result: null }));
   }
 };

 const submitDefenses = async () => {
   if (isGeneratingDefenses || readOnly) return;
   if (!effectiveFacts.trim()) {
     setError('ارجع لمراجعة الوقائع واختر الوقائع قبل بدء التحليل.');
     return;
   }
   setError(null);
   const submitted = await dispatch(thunkSubmitAiJob({
     caseId, stepType: 'GenerateDefenses',
     inputJson: JSON.stringify({ caseId, caseFacts: effectiveFacts, legalAnalysis: analysis }),
   }));
   if (thunkSubmitAiJob.fulfilled.match(submitted)) goToDefenses();
 };

 const characterization = analysis?.potentialLegalCharacterization;
 const reviewItems = [...new Set([
   ...(analysis?.legalAndTechnicalReviewPoints ?? []),
   ...(characterization?.elementsLackingProof ?? []),
 ])];
 const court = analysis ? [analysis.caseType || singleCase?.caseTypeName, analysis.courtName || singleCase?.court]
   .filter(Boolean).join(' · ') : '';
 const busy = isGeneratingDefenses || isFactPending;
 return (
   <>
     <UnifiedStepShell
       isLoading={isFactJobActive || (!analysis && isFactPending)}
       hasFailed={!analysis && (hasFactFailed || Boolean(factSubmission?.errorMessage))}
       errorMessage={error || factSubmission?.errorMessage || factAnalysisJob?.errorMessage || 'تعذّر تحليل الوقائع.'}
       onRetry={readOnly ? undefined : () => {
         if (!factAnalysisJob) {
           void submitFactAnalysis();
         } else {
           setRepeatIntent(hasFactFailed ? 'RetryAfterFailure' : 'RegenerateAfterSuccess');
         }
       }}
       charge={factAnalysisJob?.charge}
       loadingTitle="جارٍ تحليل الوقائع…"
       loadingSubtitle="ستظهر هنا خلاصة الوقائع والأدلة والنقاط التي تحتاج مراجعتك."
       steps={[]}
     >
       <section className="office-panel office-memo-stage">
         <div className="office-panel-head">
           <h2>التحليل القانوني</h2>
           {court && <span className="office-memo-muted">{court}</span>}
         </div>
         {analysis ? (
           <div className="office-memo-review">
             <section>
               <h3>ملخص الوقائع</h3>
               <AnalysisStageNumberedList items={displayFactSummary} emptyText="لا يوجد ملخص للوقائع." />
             </section>
             <section>
               <h3>الأدلة وما تثبته</h3>
               {analysis.evidenceMap.length ? (
                 <ul>{analysis.evidenceMap.map((evidence, idx) => (
                   <li key={idx}>
                     <strong>{evidence.source}</strong>
                     {evidence.proves && <p>{evidence.proves}</p>}
                     {(evidence.doesNotProve || evidence.limitations) && (
                       <details><summary>حدود الدليل</summary>
                         {evidence.doesNotProve && <p>{evidence.doesNotProve}</p>}
                         {evidence.limitations && <p>{evidence.limitations}</p>}
                       </details>
                     )}
                   </li>
                 ))}</ul>
               ) : <p className="office-memo-muted">لا توجد أدلة في نتيجة التحليل الحالية.</p>}
             </section>
             <section>
               <h3>نقاط تحتاج مراجعتك</h3>
               <AnalysisStageNumberedList items={reviewItems} emptyText="لا توجد نقاط إضافية في نتيجة التحليل." />
             </section>
             <details className="office-memo-details">
               <summary>تفاصيل التحليل</summary>
               <h3>التوصيف القانوني المحتمل</h3>
               <p>{characterization?.chargeDescription || 'غير محدد'}</p>
               {characterization?.elementsReliedUpon.length ? (
                 <AnalysisStageNumberedList items={characterization.elementsReliedUpon} />
               ) : null}
               {analysis.defendantsPositions.length > 0 && (
                 <>
                   <h3>موقف الخصم</h3>
                   <ul>{analysis.defendantsPositions.map((party, idx) => (
                     <li key={idx}><strong>{party.defendantName}</strong> {party.relationshipToClient}
                       <p>{party.positionSummary}</p></li>
                   ))}</ul>
                 </>
               )}
               {effectiveFacts && <><h3>نص الوقائع المستخدم</h3><p className="whitespace-pre-wrap">{effectiveFacts}</p></>}
             </details>
           </div>
         ) : hasMissingAnalysis ? (
           <>
             <p className="office-memo-muted" role="alert">
               {error || 'تعذّر تحميل نتيجة التحليل القانوني. أعد التحليل للمتابعة.'}
             </p>
             <div className="office-memo-stage-footer">
               <OfficeButton secondary icon={RotateCcw} onClick={() => setRepeatIntent('RegenerateAfterSuccess')}>
                 إعادة المحاولة
               </OfficeButton>
             </div>
           </>
         ) : <p className="office-memo-muted">ابدأ بتحليل الوقائع من المرحلة الأولى.</p>}
         {!hasMissingAnalysis && (error || factSubmission?.errorMessage || (analysis && hasFactFailed)) && (
           <p className="office-memo-error" role="alert">{error || factSubmission?.errorMessage || factAnalysisJob?.errorMessage || 'تعذّرت إعادة التحليل.'}</p>
         )}
         {analysis && !readOnly && (
           <div className="office-memo-stage-footer">
             <button className="office-link" type="button" disabled={busy}
               onClick={() => setRepeatIntent(hasFactFailed ? 'RetryAfterFailure' : 'RegenerateAfterSuccess')}>إعادة تحليل الوقائع</button>
             {(!defensesError || defenses) && <OfficeButton icon={ArrowLeft} disabled={busy}
               onClick={() => defenses ? goToDefenses() : void submitDefenses()}>
               {isGeneratingDefenses ? 'جارٍ تجهيز الدفوع…' : 'انتقل للدفوع'}
             </OfficeButton>}
           </div>
         )}
       </section>
       {analysis && !defenses && defensesError && (
         <AnalysisStepFailure errorMessage={defensesError} onRetry={() => { void submitDefenses(); }} />
       )}
     </UnifiedStepShell>
     {repeatIntent && (
       <AiPointConfirmDialog isOpen onCancel={() => setRepeatIntent(null)}
         onConfirm={() => { void submitFactAnalysis(repeatIntent); }} repeatIntent={repeatIntent}
         pointCost={factAnalysisJob?.charge?.pointCost ?? 1} balance={balance} isSubmitting={isFactPending} />
     )}
   </>
 );
};

export default LegalAnalysis;
