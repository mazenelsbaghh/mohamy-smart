import './FinalNote.css';
import OfficeReader from '../../../../../../components/office/OfficeReader';
import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent } from'react';
import { sileo } from 'sileo';
import { sanitizeHtml } from"@mohamy/shared-utils";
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

const stripHtmlTags = (html: string): string => {
 const tmp = document.createElement('div');
 tmp.innerHTML = html;
 return tmp.textContent || tmp.innerText ||'';
};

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

const FinalNote = ({ caseId, aiJob, onMemoSubmitted, excludedDefenseIds, excludedRequestIds, onEditDefenses, onEditRequests, showReview, setShowReview }: {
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
 const hasMemoText = useMemo(() => Boolean(stripHtmlTags(sanitizeHtml(memoHtml)).trim()), [memoHtml]);
 const { isReady: isDocxReady, error: docxError, download: downloadDocx, retry: retryDocx } = usePreparedDocx(
   hasMemoText ? memoHtml : '', buildDefenseMemoDocument,
 );

 const snapshotState = useAppSelector(state => state.smartAnalysis);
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
 const toolsSummaryRef = useRef<HTMLElement>(null);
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
 setSnapshots(readSnapshots(caseId));
 setPreviewSnapshot(null);
 }, [caseId]);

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
 caseNumber: factAnalysis?.caseNumber || singleCase?.number ||'',
 caseType: factAnalysis?.caseType ||'',
 courtName: normalizeMemoCourtName(factAnalysis?.courtName || singleCase?.court),
 clientName: singleCase?.clientName ||'',
 apponentName: singleCase?.apponentName ||'',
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

 useEffect(() => {
   const editor = editorRef.current;
   if (!editor) return;
   const content = sanitizeHtml(previewSnapshot?.memoHtml ?? memoHtml);
   if (editor.innerHTML !== content) editor.innerHTML = content;
 }, [memoHtml, previewSnapshot, showReview, isGenerating]);

 useEffect(() => {
   if (!caseId || caseId !== snapshotState.caseId || readOnly || !savedMemo) return;
   if (!stripHtmlTags(savedMemo.memoHtml).trim()) return;
   const current = readSnapshots(caseId);
   if (current[0]?.memoHtml === savedMemo.memoHtml) return;
   const previous = current.filter(snapshot => snapshot.memoHtml !== savedMemo.memoHtml);
   const next = [savedMemo, ...previous].slice(0, MAX_LOCAL_MEMO_SNAPSHOTS);
   writeSnapshots(caseId, next);
   setSnapshots(next);
 }, [caseId, readOnly, savedMemo, snapshotState.caseId]);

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
   if (approvalDate || readOnly) return;
   if (!caseId || !hasMemoText || approvalLock.current || isSaving || isGenerating) return;
   approvalLock.current = true;
   setApproving(true);
   setApprovalError(null);
   try {
     const receipt = await dispatch(smartAnalysisThunks.saveDraftStep({
       routeId: caseId, stepNumber: 5, payload: { memoHtml, isApproved: true, outputs: smartOutputs },
     })).unwrap();
     if (!receipt?.lastSavedAt) throw new Error('Missing approval receipt');
     dispatch(hydrateStep({ stepNumber: 5, result: { memoHtml, isApproved: true, approvedAt: receipt.lastSavedAt } }));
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
     <section className="office-panel office-memo-stage">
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
       {!readOnly && (
         <div className="office-memo-stage-footer">
           <p className="office-memo-muted">تكلفة الإنشاء حتى نقطة واحدة حسب حساب المسار.</p>
           <AnalysisStageActionButton label={isSubmitting ? 'جارٍ بدء الإنشاء…' : submitLabel}
             icon={IoSparklesOutline} disabled={!canGenerate || isSubmitting || isSaving} isBusy={isSubmitting}
             onClick={() => {
               if (generationFailed) confirmRepeat('RetryAfterFailure');
               else if (hasContent) confirmRepeat('RegenerateAfterSuccess');
               else void submitMemo();
             }} />
         </div>
       )}
       {confirmPoints}
     </section>
   );
 }

 const downloadAction = hasMemoText && (
   <AnalysisStageActionButton
     label={docxError ? 'إعادة تجهيز ملف Word' : isDocxReady ? 'تنزيل ' + versionLabel + ' Word' : 'جارٍ تجهيز ملف Word…'}
     icon={IoCloudDownloadOutline} onClick={docxError ? retryDocx : () => downloadDocx(fileName(versionLabel))}
     disabled={approving || (!docxError && !isDocxReady)}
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
         {hasMemoText && !readOnly && !approvalDate && (
           <AnalysisStageActionButton label={approving ? 'جارٍ اعتماد المذكرة…' : 'اعتماد المذكرة'}
             icon={IoCheckmarkCircleOutline} onClick={approveMemo} disabled={cannotSave} isBusy={approving} />
         )}
         {(approvalDate || readOnly) && downloadAction}
       </div>}
       {approvalDate && hasMemoText && !readOnly && !previewSnapshot && (
         <button type="button" className="office-link min-h-11" aria-controls={editorId}
           disabled={approving || isSaving}
           onClick={() => setApprovedEdit(isEditingApprovedMemo ? null : { caseId, approvedAt: approvalDate })}>
           {isEditingApprovedMemo ? 'رجوع للعرض' : 'تعديل كمسودة'}
         </button>
       )}
       {!readOnly && (
         <details className="office-memo-tools" hidden={!!previewSnapshot}>
           <summary ref={toolsSummaryRef}>أدوات المذكرة</summary>
           {!approvalDate && downloadAction}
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
         </details>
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
         <OfficeReader title="مذكرة الدفاع" read={() => editorRef.current?.innerText || ''}/>
       </div>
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
     </section>
     {confirmPoints}
   </section>
 );
};

export default FinalNote;
