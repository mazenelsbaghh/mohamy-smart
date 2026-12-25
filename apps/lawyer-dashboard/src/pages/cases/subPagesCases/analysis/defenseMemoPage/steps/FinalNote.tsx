import { memoSource, reviewedHtml } from '../../../../../../components/analysisWorkflow/memoReview';
import { draftWarnings } from '../../../../../../components/analysisWorkflow/draftChecks';
import DraftTools from '../../../../../../components/office/DraftTools';
import DraftComparison from '../../../../../../components/office/DraftComparison';
import { clearSaved, draftKey, renderDocument, storeDraft } from '../../../../../../components/office/draftMemory';
import { PencilLine } from 'lucide-react';
import './FinalNote.css';
import OfficeReader from '../../../../../../components/office/OfficeReader';
import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type ClipboardEvent } from'react';
import { sileo } from 'sileo';
import { sanitizeHtml } from"@mohamy/shared-utils";
import { useReviewedText } from '../../../../../../components/analysisWorkflow/useReviewedText';
import { buildDefenseMemoDocument } from '../../../../../../components/analysisWorkflow/workflowDraftDocuments';
import { IoCloudDownloadOutline, IoCheckmarkCircleOutline, IoSparklesOutline, IoRefreshOutline } from'react-icons/io5';
import SmartAnalysisLoader from'../../../../../../components/skeleton/SmartAnalysisLoader';
import { AnalysisStageActionButton } from'../../../../../../components/analysisWorkflow/UnifiedStepShell';
import { SanitizedContentEmpty } from '../../../../../../components/ui/SanitizedContentEmpty';
import { usePreparedDocx } from '../../../../../../hooks/usePreparedDocx';
import { hydrateStep, smartAnalysisThunks } from'../../../../../../redux/analysis/smartAnalysisSlice';
import { useAppDispatch, useAppSelector } from'../../../../../../hooks/reduxHooks';
import thunkSubmitAiJob from'../../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import { readAiJobSubmission, type AiJob } from '../../../../../../redux/aiJobs/aiJobsSlice';
import type { AiRepeatIntent } from '../../../../../../redux/aiJobs/aiPointTypes';
import { AiPointConfirmDialog } from '../../../../../../components/aiPoints';
import { listMemoDefenses, selectMemoDefenses } from '../memoDefenses';

type DefenseMemoSnapshot = {
 id: string;
 createdAt: string;
 memoHtml: string;
};

const stripHtmlTags = (html: string) => memoSource(html).text;

const normalizeMemoCourtName = (value: string | undefined | null) => {
 const trimmed = (value ||'').trim();
 return trimmed ==='بدون محكمة' ?'' : trimmed;
};

const MAX_LOCAL_MEMO_SNAPSHOTS = 5;

const snapshotsKey = (caseId?: string) => `defense-memo:snapshots:${caseId || 'unknown'}`;

const readSnapshots = (caseId?: string): DefenseMemoSnapshot[] => {
 try {
 const raw = window.localStorage.getItem(snapshotsKey(caseId));
 const parsed = raw ? JSON.parse(raw) : [];
 if (!Array.isArray(parsed)) return [];

 return parsed
 .filter((snapshot): snapshot is DefenseMemoSnapshot =>
 typeof snapshot?.id === 'string'
 && typeof snapshot.createdAt === 'string'
 && typeof snapshot.memoHtml === 'string')
 .slice(0, MAX_LOCAL_MEMO_SNAPSHOTS);
 } catch {
 return [];
 }
};

const writeSnapshots = (caseId: string | undefined, snapshots: DefenseMemoSnapshot[]) => {
 try {
 window.localStorage.setItem(snapshotsKey(caseId), JSON.stringify(snapshots.slice(0, MAX_LOCAL_MEMO_SNAPSHOTS)));
 } catch {
 // Local history is optional; the authoritative memo is already saved on the server.
 }
};

function confirmed(facts: string, label: string, fallback: string) {
 const value = facts.split('\n').find(line => line.startsWith(label + ': '))?.slice(label.length + 2);
 return value === 'غير معلوم' ? '........' : value || fallback;
}

const FinalNote = ({ factsText = '', caseId, aiJob, onMemoSubmitted, excludedDefenseIds, excludedRequestIds, onEditDefenses, onEditRequests, showReview, setShowReview }: {
 factsText?: string;
 caseId?: string;
 aiJob?: AiJob;
 onMemoSubmitted: (jobId: string) => void;
 excludedDefenseIds: string[];
 excludedRequestIds: string[];
 onEditDefenses: () => void;
 onEditRequests: () => void;
 showReview: boolean;
 setShowReview: (show: boolean) => void;
}) => {
 const dispatch = useAppDispatch();
 const smartOutputs = useAppSelector((state) => state.smartAnalysis.outputs);
 const loadingState = useAppSelector((state) => state.smartAnalysis.loadingState);
 const singleCase = useAppSelector((state) => state.cases.singleCase);
 const aiPointBalance = useAppSelector((state) => state.subscription.aiPointBalance);

 const factAnalysis = smartOutputs[1];
 const defenses = smartOutputs[2];
 const explanationsCache = useMemo(() => smartOutputs[3] || {}, [smartOutputs]);
 const finalRequirements = smartOutputs[4];
 const memoHtml = typeof smartOutputs[5] === 'string' ? smartOutputs[5] : '';
 const snapshotState = useAppSelector(state => state.smartAnalysis);
 const reviewed = useReviewedText(stripHtmlTags(memoHtml), !!smartOutputs.approvedAt || snapshotState.isReadOnly, smartOutputs.appliedReview);
 const corrected = reviewedHtml(memoHtml, reviewed.passes, reviewed.text);
 const warnings = draftWarnings(corrected);
 if (!smartOutputs.approvedAt && !snapshotState.isReadOnly && /\.{4,}/.test(reviewed.text)) warnings.push('راجع الفراغات المنقطة قبل الاعتماد.');
 const hasMemoText = Boolean(stripHtmlTags(memoHtml).trim());
 const { isReady: isDocxReady, error: docxError, download: downloadDocx, retry: retryDocx } = usePreparedDocx(
   hasMemoText && !reviewed.locked ? corrected : '', buildDefenseMemoDocument,
 );


 const owner = useAppSelector(s => s.auth?.user?.userId);
 const memory = draftKey(owner,caseId,snapshotState.runId ?? caseId,'memo');
 const historyScope = owner && caseId ? JSON.stringify([owner, caseId]) : undefined;
 const [approving, setApproving] = useState(false);
 const [approvalError, setApprovalError] = useState<string | null>(null);
 const approvalLock = useRef(false);
 const readOnly = snapshotState.isReadOnly;
 const memoSubmission = useAppSelector(state => readOnly ? undefined : readAiJobSubmission(state.aiJobs, caseId, 'DefenseMemoDraft'));
 const approvalDate = smartOutputs.approvedAt;
 const versionLabel = approvalDate ? 'نسخة معتمدة' : readOnly ? 'نسخة سابقة' : 'مسودة';
 const fileName = (version: string) => [version, 'مذكرة دفاع', singleCase?.number || caseId].filter(Boolean).join(' - ') + '.docx';
 const editorRef = useRef<HTMLDivElement>(null);
 const editorId = useId();
 const emptyHintId = useId();
 const approvedEditHintId = useId();
 const [approvedEdit, setApprovedEdit] = useState<{ caseId?: string; approvedAt: string } | null>(null);
 const viewHeadingRef = useRef<HTMLHeadingElement>(null);
 const focusViewHeading = useRef(false);
 const [snapshots, setSnapshots] = useState<DefenseMemoSnapshot[]>([]);
 const [previewSnapshot, setPreviewSnapshot] = useState<DefenseMemoSnapshot | null>(null);
 const historyHeadingRef = useRef<HTMLHeadingElement>(null);
 const toolsSummaryRef = useRef<HTMLHeadingElement>(null);
 const [isRegenConfirmOpen, setIsRegenConfirmOpen] = useState(false);
 const [repeatIntent, setRepeatIntent] = useState<AiRepeatIntent>('RegenerateAfterSuccess');
 const submissionLock = useRef(false);

 const isSubmitting = Boolean(memoSubmission && !memoSubmission.errorMessage);
 const isGenerating = aiJob?.status ==='Queued' || aiJob?.status ==='Processing';
 const isEditingApprovedMemo = Boolean(approvedEdit && approvedEdit.caseId === caseId && approvedEdit.approvedAt === approvalDate);
 const isEditorReadOnly = readOnly || approving || isGenerating || !!previewSnapshot
   || Boolean(approvalDate && !isEditingApprovedMemo);
 const generationFailed = aiJob?.status === 'Failed';
 const generationError = memoSubmission?.errorMessage ?? (generationFailed ? aiJob.errorMessage || 'تعذّر إنشاء المذكرة. حاول مرة أخرى.' : null);
 const hasContent = !!memoHtml;
 const isReviewingContent = !hasContent || (showReview && !isGenerating);
 const memoPointCost = aiJob?.charge?.pointCost ?? 1;

 const selectedDefenses = useMemo(() => selectMemoDefenses(listMemoDefenses(defenses), explanationsCache, excludedDefenseIds),
 [defenses, explanationsCache, excludedDefenseIds]);
 const selectedRequests = useMemo(() => (finalRequirements?.finalPrayers || [])
   .filter(request => !excludedRequestIds.includes(request.id)), [finalRequirements, excludedRequestIds]);
 const canGenerate = selectedDefenses.length > 0 && selectedRequests.length > 0 && !readOnly;
 const { savedMemo } = snapshotState;

 const isSaving = loadingState.isAutoSaving || loadingState.isSavingStep;

 useEffect(() => {
 setSnapshots(historyScope ? readSnapshots(historyScope) : []);
 setPreviewSnapshot(null);
 }, [historyScope]);

 const buildAiInputJson = () => {
 const approvedDefenses = selectedDefenses.map(d => {
 const exp = explanationsCache[d.id];
 return {
 defenseTitle: d.defenseTitle,
 basisFromCase: d.basisFromCase,
 type: d.type,
 explanation: {
 introduction: exp.introduction ||'',
 factualBasis: exp.factualBasis ||'',
 legalTexts: (exp.legalTextsFull || []).map(t => ({
 lawName: t.lawName,
 articleNumber: t.articleNumber,
 fullText: t.fullText,
 })),
 linkingTextsToFacts: exp.linkingTextsToFacts ||'',
 cassationPrecedents: (exp.cassationPrecedentsFull || []).map(p => ({
 appealNumber: p.appealNumber,
 judicialYear: p.judicialYear,
 sessionDate: p.sessionDate,
 fullText: p.fullText,
 })),
 legalApplication: exp.legalApplication ||'',
 counterArguments: exp.counterArgumentsAndResponse ||'',
 legalEffectOfAcceptance: exp.legalEffectOfAcceptance ||'',
 },
 };
 });

 const input = {
 caseId,
 caseNumber: confirmed(factsText, 'رقم القضية المعتمد', factAnalysis?.caseNumber || singleCase?.number ||''),
 caseType: factAnalysis?.caseType ||'',
 courtName: normalizeMemoCourtName(factAnalysis?.courtName || singleCase?.court),
 clientName: confirmed(factsText, 'اسم الموكل المعتمد', singleCase?.clientName ||''),
 apponentName: confirmed(factsText, 'اسم الخصم المعتمد', singleCase?.apponentName ||''),
 defendingParty: (singleCase as unknown as { defendingParty?: string })?.defendingParty ||'client',
 legalFactsSummary: factAnalysis?.legalFactsSummary || [],
 defendantsPositions: (factAnalysis?.defendantsPositions || []).map(p => ({
 defendantName: p.defendantName,
 relationshipToClient: p.relationshipToClient,
 positionSummary: p.positionSummary,
 })),
 approvedDefenses,
 finalRequests: selectedRequests.map(r => ({
 requestLevel: r.requestLevel,
 requestText: r.requestText,
 })),
 };

 return JSON.stringify(input);
 };

 const submitMemo = async (repeat?: AiRepeatIntent) => {
   if (!caseId || !canGenerate || isGenerating || isSaving || isSubmitting || submissionLock.current) return;
   if (hasContent && historyScope) {
     const previous = [{id: 'manual-' + Date.now(),createdAt:new Date().toISOString(),memoHtml},
       ...readSnapshots(historyScope).filter(item => item.memoHtml !== memoHtml)].slice(0,MAX_LOCAL_MEMO_SNAPSHOTS);
     writeSnapshots(historyScope,previous);
     setSnapshots(previous);
     if (readSnapshots(historyScope)[0]?.memoHtml !== memoHtml && !storeDraft(memory + ':previous',memoHtml)) {
       sileo.error({title:'تعذّر الاحتفاظ بنسخة. نزّل المسودة قبل إعادة المحاولة.'});
       return;
     }
   }
   submissionLock.current = true;
   setIsRegenConfirmOpen(false);
   try {
     const submitted = await dispatch(thunkSubmitAiJob({
       caseId,
       stepType: 'DefenseMemoDraft',
       inputJson: buildAiInputJson(),
       ...(repeat && { repeatIntent: repeat, confirmationAcceptedAt: new Date().toISOString() }),
     }));
     if (thunkSubmitAiJob.fulfilled.match(submitted)) {
       onMemoSubmitted(submitted.payload.id);
       setShowReview(false);
     }
   } finally {
     submissionLock.current = false;
   }
 };

 const confirmRepeat = (intent: AiRepeatIntent) => {
   setRepeatIntent(intent);
   setIsRegenConfirmOpen(true);
 };

 useLayoutEffect(() => {
   const editor = editorRef.current;
   if (!editor) return;
   const value = previewSnapshot?.memoHtml ?? memoHtml;
   const content = document.activeElement === editor && !previewSnapshot ? sanitizeHtml(value) : renderDocument(value);
   if (editor.innerHTML !== content) editor.innerHTML = content;
 }, [memoHtml, previewSnapshot, showReview, isGenerating]);

 useEffect(() => {
   if (!caseId || caseId !== snapshotState.caseId || readOnly || !savedMemo) return;
   if (!stripHtmlTags(savedMemo.memoHtml).trim()) return;
   if (!historyScope) return;
 clearSaved(memory,savedMemo.memoHtml);
 const current = readSnapshots(historyScope);
   if (current[0]?.memoHtml === savedMemo.memoHtml) return;
   const previous = current.filter(snapshot => snapshot.memoHtml !== savedMemo.memoHtml);
   const next = [savedMemo, ...previous].slice(0, MAX_LOCAL_MEMO_SNAPSHOTS);
   writeSnapshots(historyScope, next);
   setSnapshots(next);
 }, [caseId, historyScope, memory, readOnly, savedMemo, snapshotState.caseId]);

 useEffect(() => {
   if (previewSnapshot) historyHeadingRef.current?.focus();
 }, [previewSnapshot]);

 useEffect(() => {
   if (isEditingApprovedMemo && !isEditorReadOnly) editorRef.current?.focus();
 }, [isEditingApprovedMemo, isEditorReadOnly]);

 useEffect(() => {
   const heading = viewHeadingRef.current;
   if (!focusViewHeading.current || !heading) return;
   focusViewHeading.current = false;
   heading.focus({ preventScroll: true });
   heading.scrollIntoView({ block: 'start' });
 }, [isReviewingContent]);

 const changeMemoView = (review: boolean) => {
   setApprovedEdit(null);
   focusViewHeading.current = true;
   setShowReview(review);
 };

 const handleInput = () => {
   if (!editorRef.current || isEditorReadOnly || approvalLock.current) return;
   const editedHtml = sanitizeHtml(editorRef.current.innerHTML) || '<p><br></p>';
   if (isEditingApprovedMemo) {
     if (editedHtml === sanitizeHtml(memoHtml)) return;
     setApprovedEdit(null);
   }
   setApprovalError(null);
   dispatch(hydrateStep({ stepNumber: 5, result: editedHtml }));
 };

 const pasteIntoMemo = (event: ClipboardEvent<HTMLDivElement>) => {
   const editor = event.currentTarget;
   const editorDocument = editor.ownerDocument;
   if (isEditorReadOnly || approvalLock.current || editorDocument.activeElement !== editor) return;

   const clipboardHtml = event.clipboardData.getData('text/html');
   if (!clipboardHtml) return;
   const cleanHtml = sanitizeHtml(clipboardHtml);
   const content = cleanHtml || event.clipboardData.getData('text/plain');

   // Native insertion preserves the caret and undo history after filtering clipboard markup.
   if (content && editorDocument.execCommand(cleanHtml ? 'insertHTML' : 'insertText', false, content)) {
     event.preventDefault();
   }
 };

 const approveMemo = async () => {
   if (approvalDate || readOnly || reviewed.locked) return;
   if (!caseId || !hasMemoText || approvalLock.current || isSaving || isGenerating) return;
   approvalLock.current = true;
   setApproving(true);
   setApprovalError(null);
   try {
     const receipt = await dispatch(smartAnalysisThunks.saveDraftStep({
       routeId: caseId, stepNumber: 5, payload: { memoHtml: corrected, appliedReview: reviewed.reviewId, isApproved: true, outputs: { ...smartOutputs, 5: corrected, appliedReview: reviewed.reviewId } },
     })).unwrap();
     if (!receipt?.lastSavedAt) throw new Error('Missing approval receipt');
     dispatch(hydrateStep({ stepNumber: 5, result: { memoHtml: corrected, appliedReview: reviewed.reviewId, isApproved: true, approvedAt: receipt.lastSavedAt } }));
     sileo.success({ title: 'تم اعتماد المذكرة وحفظ نسخة في سجل القضية.' });
   } catch {
     setApprovalError('تعذّر تأكيد اعتماد المذكرة. أعد المحاولة.');
   } finally {
     approvalLock.current = false;
     setApproving(false);
   }
 };

 const cannotSave = approving || isSaving || !hasMemoText;

 if (isGenerating && !hasMemoText) {
 return (
 <SmartAnalysisLoader
 title="جاري إنشاء مذكرة الدفاع بالذكاء الاصطناعي..."
 subtitle="يقوم النظام بتحليل الدفوع والطلبات وصياغة مذكرة دفاع شاملة ومفصلة. قد تستغرق هذه العملية دقيقة أو أكثر."
 steps={[]}
 />
 );
 }

 const confirmPoints = (
   <AiPointConfirmDialog isOpen={isRegenConfirmOpen} onCancel={() => setIsRegenConfirmOpen(false)}
     onConfirm={() => { void submitMemo(repeatIntent); }} repeatIntent={repeatIntent}
     pointCost={memoPointCost} balance={aiPointBalance} isSubmitting={isSubmitting || isGenerating} />
 );

 if (isReviewingContent) {
   const submitLabel = generationFailed ? 'إعادة المحاولة' : hasContent ? 'أعد إنشاء المسودة' : 'أنشئ المسودة';
   return (
     <div className="office-analysis-stage-columns">
       <section className="office-panel office-memo-stage office-analysis-stage-content">
       <div className="office-panel-head">
         <h2 ref={viewHeadingRef} tabIndex={-1} className="office-memo-view-heading">راجع محتوى المذكرة</h2>
         {hasContent && <button className="office-link" type="button" onClick={() => changeMemoView(false)}>العودة للمذكرة المحفوظة</button>}
       </div>
       <div className="office-memo-review">
         <section>
           <div className="office-panel-head">
             <h3>الدفوع المختارة ({selectedDefenses.length.toLocaleString('ar-EG')})</h3>
             {!readOnly && <button type="button" className="office-link" onClick={onEditDefenses}>تعديل الدفوع</button>}
           </div>
           {selectedDefenses.length ? <ul>{selectedDefenses.map(defense => <li key={defense.id}>{defense.defenseTitle}</li>)}</ul>
             : <p className="office-memo-muted">حلّل واختر دفعًا واحدًا على الأقل.</p>}
         </section>
         <section>
           <div className="office-panel-head">
             <h3>الطلبات المختارة ({selectedRequests.length.toLocaleString('ar-EG')})</h3>
             {!readOnly && <button type="button" className="office-link" onClick={onEditRequests}>تعديل الطلبات</button>}
           </div>
           {selectedRequests.length ? <ul>{selectedRequests.map(request => (
             <li key={request.id}>{request.requestLevel && <strong>{request.requestLevel} · </strong>}{request.requestText}</li>
           ))}</ul> : <p className="office-memo-muted">اختر طلبًا واحدًا على الأقل.</p>}
         </section>
       </div>
       {generationError && <p role="alert" className="office-memo-error">{generationError}</p>}
       </section>
       {!readOnly && (
         <section className="office-analysis-stage-summary" aria-label="ملخص المذكرة">
           <div className="review-summary">
             <h3>محتوى المذكرة</h3>
             <p>عدد الدفوع · {selectedDefenses.length.toLocaleString('ar-EG')}</p>
             <p>عدد الطلبات · {selectedRequests.length.toLocaleString('ar-EG')}</p>
           </div>
           {hasContent && <p>عند النجاح هتظهر المسودة الجديدة، وهتلاقي النص الحالي ضمن النسخ السابقة على المتصفح ده.</p>}
           <p>إنشاء المذكرة أو إعادة توليدها بنقطة عند النجاح.</p>
           <AnalysisStageActionButton label={isSubmitting ? 'جارٍ بدء الإنشاء…' : submitLabel}
             icon={IoSparklesOutline} disabled={!canGenerate || isSubmitting || isSaving} isBusy={isSubmitting}
             onClick={() => {
               if (generationFailed) confirmRepeat('RetryAfterFailure');
               else if (hasContent) confirmRepeat('RegenerateAfterSuccess');
               else void submitMemo();
             }} />
         </section>
       )}
       {confirmPoints}
     </div>
   );
 }

 const downloadAction = hasMemoText && (
   <AnalysisStageActionButton
     label={reviewed.locked ? 'راجع الملاحظات قبل التنزيل' : docxError ? 'إعادة تجهيز ملف Word' : isDocxReady ? 'تنزيل ' + versionLabel + ' Word' : 'جارٍ تجهيز ملف Word…'}
     icon={IoCloudDownloadOutline} onClick={docxError ? retryDocx : () => downloadDocx(fileName(versionLabel))}
     disabled={reviewed.locked || approving || (!docxError && !isDocxReady)}
     variant={approvalDate || readOnly ? 'primary' : 'secondary'} />
 );
 const localHistory = snapshots.filter(item => item.memoHtml !== memoHtml);
 const isVisibleMemoEmpty = previewSnapshot
   ? !stripHtmlTags(sanitizeHtml(previewSnapshot.memoHtml)).trim()
   : !hasMemoText;

 const closePreview = () => {
   setPreviewSnapshot(null);
   requestAnimationFrame(() => toolsSummaryRef.current?.focus());
 };

 const restorePreview = () => {
   if (!previewSnapshot || readOnly || isSaving || approvalLock.current) return;
   setApprovalError(null);
   dispatch(hydrateStep({ stepNumber: 5, result: sanitizeHtml(previewSnapshot.memoHtml) }));
   closePreview();
 };

 return (
   <section className="office-memo-work" aria-label="المذكرة الختامية">
     {!previewSnapshot && reviewed.preview}
     {!isGenerating && warnings.map(warning => <p key={warning} role="alert" className="stage-warning">{warning}</p>)}
     {!isGenerating && generationError && (
       <div className="office-memo-regeneration">
         <p role="alert" className="office-memo-error">{generationError}</p>
         {hasMemoText && <p className="office-memo-muted">المسودة الحالية لسه موجودة.</p>}
         {generationFailed && canGenerate && !previewSnapshot && (
           <button type="button" className="office-link min-h-11" onClick={() => changeMemoView(true)}>راجع الاختيارات وأعد المحاولة</button>
         )}
       </div>
     )}
     {isGenerating ? (
       <p role="status" className="office-memo-regeneration">جارٍ إنشاء نسخة جديدة. المسودة الحالية متاحة للقراءة.</p>
     ) : <div className="office-memo-actions" aria-label="إجراءات المذكرة">
       {previewSnapshot ? (
         <>
           <div className="office-memo-primary">
             <AnalysisStageActionButton label="استرجاع كمسودة" icon={IoRefreshOutline}
               onClick={restorePreview} disabled={readOnly || approving || isSaving} />
           </div>
           <button type="button" className="office-link min-h-11 self-center" onClick={closePreview}>العودة للمذكرة الحالية</button>
         </>
       ) : <div className="office-memo-primary">
         {(approvalDate || readOnly) && downloadAction}
       </div>}
       {approvalDate && hasMemoText && !readOnly && !previewSnapshot && (
         <button type="button" className="office-link min-h-11" aria-controls={editorId}
           disabled={approving || isSaving}
           onClick={() => setApprovedEdit(isEditingApprovedMemo ? null : { caseId, approvedAt: approvalDate })}>
           {isEditingApprovedMemo ? 'رجوع للعرض' : 'تعديل كمسودة'}
         </button>
       )}
       {!readOnly && !approvalDate && !previewSnapshot && downloadAction}
       {!readOnly && (canGenerate || localHistory.length > 0) && (
         <section className="office-memo-tools" hidden={!!previewSnapshot}>
           <h2 ref={toolsSummaryRef} tabIndex={-1}>أدوات المذكرة</h2>
           {canGenerate && (
             <AnalysisStageActionButton label="إعادة إنشاء المذكرة" icon={IoRefreshOutline}
               onClick={() => changeMemoView(true)}
               disabled={approving || isSaving || isSubmitting} variant="secondary" />
           )}
           {localHistory.map((snapshot, index) => (
             <button key={snapshot.id} type="button" className="office-link" disabled={approving || isSaving}
               onClick={() => {
                 setApprovedEdit(null);
                 setPreviewSnapshot(snapshot);
               }}>
               {`مسودة سابقة ${(index + 1).toLocaleString('ar-EG')} · ${new Date(snapshot.createdAt).toLocaleString('ar-EG')}`}
             </button>
           ))}
         </section>
       )}
     </div>}
     {approvalError && <p role="alert" className="office-memo-error">{approvalError}</p>}
     {docxError && <p role="alert" className="office-memo-error">{docxError}</p>}
     <section className="office-panel office-memo-document">
       <div className="office-panel-head">
         {previewSnapshot ? (
           <>
             <h2 ref={historyHeadingRef} tabIndex={-1}>معاينة مسودة سابقة</h2>
             <span>{new Date(previewSnapshot.createdAt).toLocaleString('ar-EG')}</span>
           </>
         ) : (
           <>
             <h2 ref={viewHeadingRef} tabIndex={-1} className="office-memo-view-heading">
               {isGenerating ? 'المسودة الحالية' : 'المذكرة الختامية'}
             </h2>
             {approvalDate && <span>اعتمدت في {new Date(approvalDate).toLocaleString('ar-EG')}</span>}
           </>
         )}
         {!isEditorReadOnly && <button type="button" className="office-link office-draft-edit" aria-controls={editorId}
           onClick={() => editorRef.current?.focus()}>
           <PencilLine size={17} aria-hidden /> تعديل النص
         </button>}
         <OfficeReader title="مذكرة الدفاع" read={() => previewSnapshot ? stripHtmlTags(previewSnapshot.memoHtml) : reviewed.text}/>
       </div>
       <DraftTools key={memory} memory={memory} editor={editorRef} editable={!isEditorReadOnly} rich printLocked={!previewSnapshot && reviewed.locked} printHtml={previewSnapshot?.memoHtml ?? corrected} />
       {previewSnapshot && <DraftComparison before={previewSnapshot.memoHtml} after={memoHtml}/>}
       {isEditingApprovedMemo && !isEditorReadOnly && (
         <p id={approvedEditHintId} className="office-memo-muted office-memo-edit-hint">
           تعديلاتك هتتحفظ كمسودة. النسخة المعتمدة موجودة في سجل القضية.
         </p>
       )}
       {isVisibleMemoEmpty && (isEditorReadOnly ? <SanitizedContentEmpty /> : (
         <p className="office-draft-empty" id={emptyHintId}>المذكرة فارغة. اكتب النص في المساحة بالأسفل.</p>
       ))}
       <div ref={editorRef} id={editorId} className="memo-editor office-memo-editor" contentEditable={!isEditorReadOnly}
         hidden={isEditorReadOnly && isVisibleMemoEmpty} data-empty={isVisibleMemoEmpty}
         role="textbox" aria-label="نص مذكرة الدفاع" aria-multiline="true" aria-readonly={isEditorReadOnly}
         aria-describedby={isEditorReadOnly ? undefined : isEditingApprovedMemo ? approvedEditHintId :
           isVisibleMemoEmpty ? emptyHintId : undefined}
         suppressContentEditableWarning dir="rtl" spellCheck={false} onInput={handleInput} onPaste={pasteIntoMemo} />
       <div className="office-memo-approve">{hasMemoText && !readOnly && !approvalDate && !previewSnapshot && !isGenerating && (
           <AnalysisStageActionButton label={approving ? 'جارٍ اعتماد المذكرة…' : 'اعتماد المذكرة'}
             icon={IoCheckmarkCircleOutline} onClick={approveMemo} disabled={reviewed.locked || cannotSave || warnings.some(w => w.includes("غير مكتملة"))} isBusy={approving} />
         )}</div>
     </section>
     {confirmPoints}
   </section>
 );
};

export default FinalNote;
