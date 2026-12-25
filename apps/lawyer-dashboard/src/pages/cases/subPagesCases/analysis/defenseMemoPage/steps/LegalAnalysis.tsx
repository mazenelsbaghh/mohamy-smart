import { useState } from 'react';
import { ArrowLeft, ClipboardList, FileText, Landmark, RotateCcw, Scale, ScanSearch, UsersRound } from 'lucide-react';
import { OfficeButton } from '../../../../../../components/office/OfficeUI';
import { AiPointConfirmDialog } from '../../../../../../components/aiPoints';
import type { AiRepeatIntent } from '../../../../../../redux/aiJobs/aiPointTypes';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import { readAiJobSubmission } from '../../../../../../redux/aiJobs/aiJobsSlice';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { hydrateStep } from'../../../../../../redux/analysis/smartAnalysisSlice';
import { UnifiedStepShell } from '../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { AnalysisStepFailure } from '../../../../../../components/analysisWorkflow/AnalysisStepShell';
import './LegalAnalysis.css';

function AnalysisLines({ items }: { items: string[] }) {
  if (items.length === 1) return <p>{items[0]}</p>;
  return <ol className="memo-analysis-lines">{items.map((item, index) => <li key={index}>{item}</li>)}</ol>;
}

type TLegalAnalysis = {
 factsText: string;
 onReviewFacts: () => void;
 goToDefenses: () => void;
 caseId: string;
 readOnly: boolean;
};

const LegalAnalysis = ({ factsText, onReviewFacts, goToDefenses, caseId, readOnly }: TLegalAnalysis) => {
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
 const displayFactSummary = analysis?.legalFactsSummary.length
   ? analysis.legalFactsSummary
   : factsText.split(/\n+/).map(item => item.trim()).filter(Boolean);

 const submitFactAnalysis = async (intent?: AiRepeatIntent) => {
   if (isFactPending || readOnly) return;
   if (!factsText.trim()) {
     setError('ارجع لمراجعة الوقائع واختر الوقائع قبل بدء التحليل.');
     return;
   }
   setError(null);
   setRepeatIntent(null);

   const submitted = await dispatch(thunkSubmitAiJob({
     caseId, stepType: 'FactAnalysis', inputJson: JSON.stringify({ caseId, caseFacts: factsText }),
     ...(intent && { repeatIntent: intent, confirmationAcceptedAt: new Date().toISOString() }),
   }));
   if (analysis && thunkSubmitAiJob.fulfilled.match(submitted)) {
     dispatch(hydrateStep({ stepNumber: 1, result: null }));
   }
 };

 const submitDefenses = async () => {
   if (isGeneratingDefenses || readOnly) return;
   if (!factsText.trim()) {
     setError('ارجع لمراجعة الوقائع واختر الوقائع قبل بدء التحليل.');
     return;
   }
   setError(null);
   const submitted = await dispatch(thunkSubmitAiJob({
     caseId, stepType: 'GenerateDefenses',
     inputJson: JSON.stringify({ caseId, caseFacts: factsText, legalAnalysis: analysis }),
   }));
   if (thunkSubmitAiJob.fulfilled.match(submitted)) goToDefenses();
 };

 const characterization = analysis?.potentialLegalCharacterization;
 const caseTitle = singleCase?.title?.trim() || 'خلاصة التحليل';
 const description = characterization?.chargeDescription?.trim();
 const basis = characterization?.elementsReliedUpon ?? [];
 const hasCharacterization = Boolean(description || basis.length);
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
       <section className="office-panel memo-analysis" aria-label="التحليل القانوني">
         {analysis ? (
           <>
             <header className="memo-analysis-heading">
               <div>
                 <h2>{caseTitle}</h2>
                 {court && <p><Landmark size={17} aria-hidden />{court}</p>}
               </div>
               {!readOnly && (
                 <div className="memo-analysis-actions">
                   <button type="button" className="office-link" title="إعادة تحليل الوقائع" disabled={busy || !factsText}
                     onClick={() => setRepeatIntent(hasFactFailed ? 'RetryAfterFailure' : 'RegenerateAfterSuccess')}>
                     <RotateCcw size={17} aria-hidden /> إعادة التحليل
                   </button>
                   {(!defensesError || defenses) && <OfficeButton icon={ArrowLeft} disabled={busy || (!defenses && !factsText)}
                     onClick={() => defenses ? goToDefenses() : void submitDefenses()}>
                     {isGeneratingDefenses ? 'جارٍ تجهيز الدفوع…' : defenses ? 'انتقل للدفوع' : 'إنشاء الدفوع والمتابعة'}
                   </OfficeButton>}
                 </div>
               )}
             </header>
             {reviewItems.length > 0 && (
               <section className="memo-analysis-review">
                 <h3><ScanSearch aria-hidden />نقاط تحتاج مراجعتك</h3>
                 <AnalysisLines items={reviewItems} />
               </section>
             )}
             <div className="memo-analysis-columns">
               <div>
                 <section>
                   <h3><ClipboardList aria-hidden />ملخص الوقائع</h3>
                   {displayFactSummary.length ? <AnalysisLines items={displayFactSummary} /> : <p>لا يوجد ملخص للوقائع.</p>}
                 </section>
                 <section>
                   <h3><FileText aria-hidden />الأدلة وما تثبته</h3>
                   {analysis.evidenceMap.length ? (
                     <ul className="memo-analysis-evidence">{analysis.evidenceMap.map((evidence, idx) => (
                       <li key={idx}>
                         {evidence.source && <strong>{evidence.source}</strong>}
                         {evidence.proves && <p>{evidence.proves}</p>}
                         {(evidence.doesNotProve || evidence.limitations) && (
                           <section className="memo-evidence-limits">
                             <h4>حدود الدليل</h4>
                             {evidence.doesNotProve && <p><strong>ما لا يثبته الدليل</strong> · {evidence.doesNotProve}</p>}
                             {evidence.limitations && <p>{evidence.limitations}</p>}
                           </section>
                         )}
                       </li>
                     ))}</ul>
                   ) : <p>لا توجد أدلة في نتيجة التحليل الحالية.</p>}
                 </section>
               </div>
               {(hasCharacterization || analysis.defendantsPositions.length > 0) && (
                 <div className="memo-analysis-law">
                   {hasCharacterization && (
                     <section className="memo-analysis-details">
                       <h3><Scale aria-hidden />التكييف القانوني المحتمل</h3>
                       {description && <p>{description}</p>}
                       {basis.length > 0 && (
                         <>
                           <h4>أساس التكييف</h4>
                           <AnalysisLines items={basis} />
                         </>
                       )}
                     </section>
                   )}
                   {analysis.defendantsPositions.length > 0 && (
                     <section>
                       <h3><UsersRound aria-hidden />مواقف الأطراف</h3>
                       <ul>{analysis.defendantsPositions.map((party, idx) => (
                         <li key={idx}>
                           {party.defendantName && <strong>{party.defendantName}</strong>}
                           {party.relationshipToClient && <span className="memo-analysis-role">{party.relationshipToClient}</span>}
                           {party.positionSummary && <p>{party.positionSummary}</p>}
                         </li>
                       ))}</ul>
                     </section>
                   )}
                 </div>
               )}
             </div>
             {!readOnly && factsText && (
               <section className="memo-analysis-original">
                 <h3>الوقائع المختارة حاليًا</h3>
                 <p className="whitespace-pre-wrap">{factsText}</p>
               </section>
             )}
           </>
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
         {!readOnly && !factsText && (
           <p>اختَر واقعة واحدة على الأقل لإعادة التحليل أو إنشاء الدفوع.{' '}
             <button type="button" className="office-link" onClick={onReviewFacts}>مراجعة الوقائع</button>
           </p>
         )}
         {!hasMissingAnalysis && (error || factSubmission?.errorMessage || (analysis && hasFactFailed)) && (
           <p className="office-memo-error" role="alert">{error || factSubmission?.errorMessage || factAnalysisJob?.errorMessage || 'تعذّرت إعادة التحليل.'}</p>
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
