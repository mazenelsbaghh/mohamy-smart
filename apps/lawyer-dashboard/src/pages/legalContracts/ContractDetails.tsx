import usePageTitle from '../../hooks/usePageTitle';
import OfficeReader from '../../components/office/OfficeReader';
import './OfficeContracts.css';
import { OfficeBackToList, OfficeButton, OfficeHeader } from '../../components/office/OfficeUI';
import ReadingTools from '../../components/office/ReadingTools';
import { useOfficeSectionNavigation } from '../../components/office/useOfficeSectionNavigation';
import { ArrowLeft } from 'lucide-react';
import React, { useCallback, useEffect, useId, useRef, useState } from'react';
import { Link, useLocation, useParams, useNavigate } from'react-router-dom';
import { useDispatch, useSelector } from'react-redux';
import api from '../../APIs/api';
import { axiosErrorHandler } from '@mohamy/shared-api';
import { isAxiosError } from 'axios';
import type { TLegalContractDetails } from '../../types/types';
import { ContractCost, ContractDraftError } from './ContractPoints';
import { API_ROUTES } from '../../APIs/routes';
import { lastOpenedContractKey } from './officeContractTemplates';
import { contractDirectoryPath } from './contractDirectoryPath';
import { findMatchingContractSection, hasPrintedHeading, isClauseHeading, isReviewSection, isSectionHeading, parseContractSections, replaceClauseBody, type ContractSection } from './contractSections';
import type { AppDispatch, RootState } from'../../redux/store';
import { createLegalContract, fetchContractDetails, clearCurrentContract, applyContractRevision } from'../../redux/legalContracts/legalContractsSlice';
import { motion } from'framer-motion';
import { sileo } from"sileo";

type ClauseReference = {
 index: number;
 expected: string;
};

type ClauseEdit = ClauseReference & {
 text: string;
 latestText?: string;
};

const draftRefreshInterval = 5000;
const draftRefreshWindow = 600000;

async function readLatestClause(contractId: string, reference: ClauseReference, signal?: AbortSignal) {
 const { data } = await api.get<{ data: TLegalContractDetails }>(API_ROUTES.GET_LEGAL_CONTRACT_DETAILS(contractId), { signal });
 const latest = data.data;
 const sections = parseContractSections(latest.generatedContent);
 const index = findMatchingContractSection(parseContractSections(reference.expected), reference.index, sections);
 return { latest, index, latestText: sections[index]?.lines.join('\n') };
}

const renderContractLine = (line: string, index: number) => {
 const trimmed = line.trim();
 if (!trimmed) return null;
 const isClause = isClauseHeading(trimmed);
 const isSignature = /^(?:الطرف|الاسـ|الاسم|التوقيـ|التوقيع|الرقم القومي|الشاهد|الشهـ|الشهود)/.test(trimmed);
 return (
 <p
 key={`${trimmed}-${index}`}
 className={[
 'whitespace-pre-wrap text-[1.32rem] font-bold leading-[2.15] text-black print:text-black md:text-[1.45rem]',
 isClause ?'mt-4 text-center underline underline-offset-4 leading-10' :'text-justify',
 isSignature ?'text-center leading-[1.9]' :'',
 ].filter(Boolean).join(' ')}
 >
 {trimmed}
 </p>
 );
};

const ContractDetails: React.FC = () => {
 const { id } = useParams<{ id: string }>();
 const navigate = useNavigate();
 const { state } = useLocation();
 const listPath = contractDirectoryPath(state);
 const directoryState = id && state?.contractDirectoryRowId === id ? { returnContractId: id } : undefined;
 const dispatch = useDispatch<AppDispatch>();

 const { currentContract: loadedContract, isFetchingDetail, isGenerating, detailError, detailRequest } =
   useSelector((state: RootState) => state.legalContracts);
 const currentContract = loadedContract?.contractId === id ? loadedContract : null;
 const isDrafting = currentContract?.status === 'DraftingRequested';
 const draftStartedAt = isDrafting ? Date.parse(currentContract.createdAtUtc) : NaN;
 const refreshUntil = draftStartedAt + draftRefreshWindow;
 const isDraftingDelayed = isDrafting && Date.now() >= refreshUntil;
 const latestReadScope = useRef<AbortController | null>(null);
 const refreshInFlight = useRef(false);

 const refreshContract = useCallback(async () => {
   const signal = latestReadScope.current?.signal;
   if (!id || !signal || signal.aborted || refreshInFlight.current) return;
   refreshInFlight.current = true;
   try {
     await dispatch(fetchContractDetails(id, { signal }));
   } finally {
     refreshInFlight.current = false;
   }
 }, [dispatch, id]);

 useEffect(() => {
 const controller = new AbortController();
 latestReadScope.current = controller;
 if (id) {
 dispatch(fetchContractDetails(id, { signal: controller.signal }));
 }
 return () => {
 controller.abort();
 dispatch(clearCurrentContract());
 };
 }, [id, dispatch]);

 useEffect(() => {
   const remaining = refreshUntil - Date.now();
   if (!detailRequest || !(remaining > 0) || isFetchingDetail) return;

   const refreshWhenVisible = () => {
     if (document.visibilityState === 'visible') void refreshContract();
   };
   const timer = window.setTimeout(refreshWhenVisible, Math.min(draftRefreshInterval, remaining));
   document.addEventListener('visibilitychange', refreshWhenVisible);
   return () => {
     window.clearTimeout(timer);
     document.removeEventListener('visibilitychange', refreshWhenVisible);
   };
 }, [detailRequest, isFetchingDetail, refreshContract, refreshUntil]);

 const userId = useSelector((state: RootState) => state.auth.user?.userId);
 const [selectedIndex, setSelectedIndex] = useState<number>();
 const clauseEditorId = useId();
 const clauseErrorId = useId();
 const savedClauseHeadingId = useId();
 const { reading, listHeadingRef, selectedItemRef, detailsHeadingRef, backButtonRef, showDetails, returnToList } = useOfficeSectionNavigation();
 const savedClauseHeading = useRef<HTMLHeadingElement>(null);
 const clauseEditorRef = useRef<HTMLTextAreaElement>(null);
 const loadLatestButtonRef = useRef<HTMLButtonElement>(null);
 const [editing, setEditing] = useState<ClauseEdit | null>(null);
 const [saving, setSaving] = useState(false);
 const [loadingLatest, setLoadingLatest] = useState(false);
 const [refreshFailed, setRefreshFailed] = useState(false);
 const [redraftError, setRedraftError] = useState<{ contractId: string; message: string }>();
 const [saveError, setSaveError] = useState<{ message: string; conflict?: boolean }>();
 const editorBusy = saving || loadingLatest;
 const comparingClause = editing?.latestText !== undefined && !saveError?.conflict;

 useEffect(() => {
   if (comparingClause) savedClauseHeading.current?.focus();
 }, [comparingClause]);

 useEffect(() => {
   if (editorBusy || !saveError) return;
   const target = saveError.conflict ? loadLatestButtonRef.current : clauseEditorRef.current;
   target?.focus();
 }, [editorBusy, saveError]);

 useEffect(() => {
   if (userId && id && currentContract?.contractId === id) {
     try { localStorage.setItem(lastOpenedContractKey(userId), id); } catch { /* Browser storage is optional. */ }
   }
 }, [userId, id, currentContract?.contractId]);

 function clauseKey(index:number) {
   return userId && id ? 'contract-edit:' + JSON.stringify([userId,id,index]) : '';
 }
 function savedEdit(index:number) {
   try {
     const value = JSON.parse(sessionStorage.getItem(clauseKey(index)) || 'null');
     return value && typeof value.text === 'string' && value.title === currentContract?.contractTypeName &&
       value.heading === reviewSections.find(s => s.index === index)?.title ? value.text as string : null;
   } catch { return null; }
 }
 function closeClauseEditor() {
   if (editing) {
     try { sessionStorage.removeItem(clauseKey(editing.index)); } catch { /* optional */ }
   }
   setEditing(null);
   setSaveError(undefined);
   requestAnimationFrame(() => {
     const heading = detailsHeadingRef.current;
     heading?.focus({ preventScroll: true });
     heading?.scrollIntoView({ block: 'nearest' });
   });
 }

 async function refreshAfterDiscard(reference: ClauseReference) {
   if (!id || editorBusy) return;
   const signal = latestReadScope.current?.signal;
   setLoadingLatest(true);
   try {
     const { latest, index } = await readLatestClause(id, reference, signal);
     if (signal?.aborted) return;
     dispatch(applyContractRevision(latest));
     setSelectedIndex(index >= 0 ? index : undefined);
     setRefreshFailed(false);
     if (index < 0) sileo.info({ title: 'البند غير متاح بنفس العنوان في أحدث نسخة.' });
   } catch {
     if (!signal?.aborted) setRefreshFailed(true);
   } finally {
     setLoadingLatest(false);
   }
 }

 function cancelClauseEdit() {
   const reference = saveError?.conflict ? editing : null;
   closeClauseEditor();
   if (reference) void refreshAfterDiscard(reference);
 }

 async function saveClause() {
   const signal = latestReadScope.current?.signal;
   if (!id || !signal || signal.aborted || !editing || !editing.text.trim() || editorBusy || saveError?.conflict) return;
   if (editing.text.split(/\r\n|\n|\r/).some(isSectionHeading)) {
     setSaveError({ message: 'اكتب نص البند من غير إضافة عنوان بند جديد.' });
     return;
   }

   const clause = parseContractSections(editing.expected)[editing.index];
   if (!clause) return;
   const content = replaceClauseBody(editing.expected, clause, editing.text);
   if (content.length > 50000) {
     setSaveError({ message: 'نص العقد بعد التعديل أطول من الحد المسموح به.' });
     return;
   }

   setSaving(true);
   setSaveError(undefined);
   try {
     const { data } = await api.put<{ data: TLegalContractDetails }>('/LegalContracts/' + id + '/content', {
       content, expectedContent: editing.expected,
     }, { signal });
     if (signal.aborted) return;
     dispatch(applyContractRevision(data.data));
     closeClauseEditor();
     sileo.success({ title: 'تم حفظ البند في العقد' });
   } catch (error) {
     if (signal.aborted) return;
     const conflict = isAxiosError(error) && error.response?.status === 409;
     setSaveError({
       conflict,
       message: conflict ? 'اتحفظت نسخة أحدث من العقد. حمّلها عشان تراجع البند قبل حفظ تعديلك.' : axiosErrorHandler(error),
     });
   } finally {
     if (!signal.aborted) setSaving(false);
   }
 }

 async function loadLatestClause() {
   if (!id || !editing || editorBusy) return;
   const signal = latestReadScope.current?.signal;
   setLoadingLatest(true);
   try {
     const { latest, index, latestText } = await readLatestClause(id, editing, signal);
     if (signal?.aborted) return;
     if (index === -1) {
       setSaveError({ conflict: true, message: 'تعذّر تحديد نفس البند في النسخة الأحدث. تعديلك لسه موجود وتقدر تنسخه قبل الإلغاء.' });
       return;
     }
     dispatch(applyContractRevision(latest));
     setSelectedIndex(index);
     setEditing({ ...editing, index, expected: latest.generatedContent, latestText });
     setSaveError(undefined);
   } catch {
     if (!signal?.aborted) setSaveError({ conflict: true, message: 'تعذّر تحميل أحدث نسخة. تعديلك لسه موجود. حاول مرة تانية.' });
   } finally {
     setLoadingLatest(false);
   }
 }

 if (id && !currentContract && (isFetchingDetail || !detailError)) {
 return (
 <section className="office-page office-reference-frame office-contract-detail office-contract-loading">
   <div className="office-contract-heading">
     <OfficeHeader title="ملف العقد" trail={<Link className="office-link" to={listPath} state={directoryState}>العقود</Link>}/>
   </div>
   <p role="status" className="sr-only">جارٍ تحميل العقد…</p>
   <div className="office-contract-reader" aria-hidden="true">
     <div className="office-context office-clause-index">
       <span className="office-loading-line"/>
       <span className="office-loading-line"/>
       <span className="office-loading-line"/>
     </div>
     <div className="office-panel office-clause-panel office-reference-fields">
       <span className="office-loading-line"/>
       <div className="office-field"><span className="office-field-preview"/></div>
       <div className="office-field"><span className="office-field-preview"/></div>
     </div>
   </div>
 </section>
 );
 }

 const failedDraft = currentContract?.status === 'Failed';
 const reviewSections = parseContractSections(currentContract?.generatedContent || '')
   .map((section, index) => ({ ...section, index })).filter(isReviewSection);
 const emptyDraft = currentContract?.status === 'Generated' && reviewSections.length === 0;
 if (detailError || !currentContract || isDrafting || failedDraft || emptyDraft) {
   const heading = failedDraft ? 'تعذّرت صياغة العقد'
     : isDraftingDelayed ? 'الصياغة تستغرق وقتًا أطول من المتوقع'
       : isDrafting ? 'جارٍ صياغة العقد'
         : emptyDraft ? 'مسودة العقد فارغة' : 'تعذّر تحميل العقد';
   return <section className="office-page office-reference-frame office-contract-detail">
     <div className="office-contract-heading">
       <OfficeHeader title={currentContract?.contractTypeName || 'ملف العقد'}
         trail={<Link className="office-link" to={listPath} state={directoryState}>العقود</Link>}/>
     </div>
     <div className="office-panel office-contract-status-panel">
       <div aria-live="polite">
         <h2>{heading}</h2>
         {detailError ? <p role="alert">{detailError}</p> : isDrafting ? <p>
           طلبك محفوظ في قائمة العقود.{Number.isFinite(refreshUntil) && !isDraftingDelayed && ' المسودة هتظهر هنا تلقائيًا.'}
         </p> : emptyDraft ? <p>لا يوجد نص محفوظ في المسودة. يمكنك تحديثها للتحقق من وجود نص جديد.</p> : null}
       </div>
       {failedDraft && <ContractCost />}
       {failedDraft && redraftError?.contractId === currentContract.contractId && <ContractDraftError message={redraftError.message} />}
       <div className="office-clause-actions">
         <OfficeButton secondary disabled={isFetchingDetail || isGenerating}
           onClick={() => void refreshContract()}>
           {emptyDraft ? (isFetchingDetail ? 'جارٍ تحديث المسودة…' : 'تحديث المسودة') : 'تحديث حالة هذا العقد'}
         </OfficeButton>
         {failedDraft && <OfficeButton disabled={isGenerating || isFetchingDetail} onClick={async () => {
       const signal = latestReadScope.current?.signal;
       setRedraftError(undefined);
       try {
         const next = await dispatch(createLegalContract({ clientId: currentContract.clientId, contractTypeCode: currentContract.contractTypeCode,
           details: currentContract.inputDetails, customClauses: currentContract.customClauses ?? undefined })).unwrap();
         if (!signal?.aborted) navigate('/legal-contracts/' + next.contractId, { state });
       } catch (error) {
         if (!signal?.aborted) setRedraftError({ contractId: currentContract.contractId,
           message: typeof error === 'string' && error ? error : 'تعذّرت إعادة الصياغة. بيانات العقد محفوظة.' });
       }
         }}>{isGenerating ? 'جارٍ طلب إعادة الصياغة…' : 'إعادة الصياغة بنفس البيانات'}</OfficeButton>}
         <Link className="office-link" to={listPath} state={directoryState}>العودة للعقود</Link>
       </div>
     </div>
   </section>;
 }

 const hasContractText = reviewSections.some(part => part.lines.length > 0);

 const section = reviewSections.find(part => part.index === selectedIndex)
   ?? reviewSections.find(part => part.title.includes('أطراف'))
   ?? reviewSections[0];
 const caption = (part: ContractSection) => part.title === 'افتتاحية وأطراف' ? 'الأطراف' : part.title;

 function selectClause(partIndex: number) {
   setSelectedIndex(partIndex);
   setSaveError(undefined);
   showDetails();
 }

 return (
   <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="office-page office-reference-frame office-contract-detail">
     <div className="office-contract-heading print:hidden">
       <OfficeHeader title={currentContract.contractTypeName} trail={
         <><Link className="office-link" to={listPath} state={directoryState}>العقود</Link>
           <span className="office-reference-divider" aria-hidden>{'　 /　'}</span>مسودة للمراجعة</>
       } action={<OfficeButton icon={ArrowLeft} disabled={editing !== null || loadingLatest || refreshFailed || !hasContractText}
         onClick={() => window.print()}>طباعة أو حفظ PDF</OfficeButton>}/>
     </div>

     {Boolean(currentContract.incompleteSections?.length) && <div className="office-clause-edit-alert print:hidden" role="alert">
       <b>العقد يحتاج إلى استكمال قبل استخدامه.</b> راجع الأقسام التالية:
       <ul className="list-disc ps-6">{currentContract.incompleteSections?.map(name => <li key={name}>{name}</li>)}</ul>
     </div>}
     <ReadingTools label="البحث في العقد" target=".office-clause-panel" description="راجع البنود وعدّل أي بند قبل الطباعة."
         storageKey={userId && id ? 'reading:' + userId + ':contract:' + id : undefined} />
     <div className="office-contract-reader print:hidden">
       <nav aria-label="فهرس البنود" className="office-context office-clause-index">
         <h2 ref={listHeadingRef} tabIndex={-1}>فهرس البنود</h2>
         <ol>{reviewSections.map((part, position) => (
           <li key={part.index}><button type="button" className="office-clause-link"
             data-reading-link={part.index} aria-current={(reading && !editing ? String(part.index) === reading : part === section) ? 'true' : undefined}
             ref={part === section ? selectedItemRef : undefined}
             onClick={() => selectClause(part.index)}
             disabled={editing !== null || loadingLatest}>
             <span className="office-clause-number" aria-hidden>{(position + 1).toLocaleString('ar-EG')}</span>
             <span>{caption(part)}{!part.lines.some(line => line.trim()) && <small className="block">بند فارغ</small>}</span>
           </button></li>
         ))}</ol>
       </nav>

       <section className="office-panel office-clause-panel office-reference-fields">
         {section && <>
           <div className="office-contract-reading-head">
             <h2>نص العقد</h2>
             {!editing && <OfficeReader title={currentContract.contractTypeName}
               read={() => reviewSections.map(part => [caption(part), ...part.lines].join('\n')).join('\n\n')}/>}
           </div>
           {!editing && <OfficeBackToList ref={backButtonRef} onClick={returnToList}>العودة لفهرس البنود</OfficeBackToList>}
           {reviewSections.map((part, position) => {
             const current = section.index === part.index;
             const backup = !editing && savedEdit(part.index);
             const paragraphs = part.lines.filter(line => line.trim());
             return <section key={part.index} className="office-clause-body" data-reading-id={part.index} data-current={current}>
               {typeof backup === 'string' && backup !== part.lines.join('\n') &&
                 <button type="button" className="office-link" disabled={editorBusy} onClick={()=>{
                   setSelectedIndex(part.index);
                   setEditing({index:part.index, text:backup, latestText:part.lines.join('\n'), expected:currentContract.generatedContent});
                 }}>قارن تعديلك غير المحفوظ بالنص الحالي</button>}
               <div className="office-clause-title">
                 <h3 ref={current ? detailsHeadingRef : undefined} tabIndex={-1}>
                   <span>{(position + 1).toLocaleString('ar-EG')}</span>{caption(part)}
                 </h3>
                 {!editing && <button type="button" className="office-link" disabled={loadingLatest || refreshFailed}
                   aria-label={'تعديل البند · ' + caption(part)} onClick={() => {
                     setSelectedIndex(part.index);
                     setEditing({ index: part.index, text: part.lines.join('\n'), expected: currentContract.generatedContent });
                   }}>تعديل البند</button>}
               </div>
           {editing && editing.index === part.index ? <form aria-busy={editorBusy} onSubmit={event => {
             event.preventDefault();
             void saveClause();
           }}>
             <div className="office-clause-editor-fields" data-comparing={comparingClause}>
               {comparingClause && <section className="office-field office-clause-latest" aria-labelledby={savedClauseHeadingId}>
                 <h3 id={savedClauseHeadingId} ref={savedClauseHeading} tabIndex={-1}>أحدث نص محفوظ</h3>
                 <p className="office-field-preview whitespace-pre-wrap" tabIndex={0}>{editing.latestText || 'البند بدون نص'}</p>
               </section>}
               <div className="office-field">
                 <label htmlFor={clauseEditorId}>{comparingClause ? 'نص البند بعد تعديلك' : 'نص البند'}</label>
                 <textarea ref={clauseEditorRef} id={clauseEditorId} rows={7} autoFocus value={editing.text} readOnly={editorBusy}
                   aria-describedby={saveError ? clauseErrorId : undefined}
                   onChange={event => {
                     const key = clauseKey(editing.index);
                     try {
                       if (key) sessionStorage.setItem(key, JSON.stringify({text:event.target.value,heading:part.title,title:currentContract.contractTypeName}));
                     } catch { /* The live editor and conflict checks remain available. */ }
                     setEditing({ ...editing, text: event.target.value });
                     if (saveError && !saveError.conflict) setSaveError(undefined);
                   }}
                   onKeyDown={event => {
                     if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
                     event.preventDefault();
                     if (!event.repeat && !editorBusy && !saveError?.conflict) event.currentTarget.form?.requestSubmit();
                   }}/>
               </div>
             </div>
             {saveError && <p id={clauseErrorId} className="office-clause-edit-alert" role="alert" data-conflict={saveError.conflict}>
               {saveError.message}
             </p>}
             <div className="office-clause-actions">
               {saveError?.conflict ? (
                 <OfficeButton ref={loadLatestButtonRef} disabled={editorBusy} onClick={() => void loadLatestClause()}>
                   {loadingLatest ? 'جارٍ تحميل أحدث نسخة…' : 'تحميل أحدث نسخة'}
                 </OfficeButton>
               ) : (
                 <OfficeButton type="submit" disabled={!editing.text.trim() || editorBusy} aria-keyshortcuts="Control+Enter Meta+Enter">
                   {saving ? 'جارٍ الحفظ…' : 'حفظ البند'}
                 </OfficeButton>
               )}
               <OfficeButton secondary disabled={editorBusy} onClick={cancelClauseEdit}>إلغاء</OfficeButton>
             </div>
           </form> : <>
             {current && loadingLatest && <p role="status">جارٍ تحديث نسخة العقد…</p>}
             {current && refreshFailed && !loadingLatest && <>
               <p role="alert">تعذّر تحديث العقد. ظاهر قدامك آخر نص تم تحميله.</p>
               <div className="office-clause-actions">
                 <OfficeButton secondary onClick={() => void refreshAfterDiscard({ index: section.index, expected: currentContract.generatedContent })}>
                   تحديث نسخة العقد
                 </OfficeButton>
               </div>
             </>}
             {paragraphs.length === 0 && <p className="office-clause-empty">البند فارغ. يمكنك إضافة نصه من «تعديل البند».</p>}
             {paragraphs.map((line, lineIndex) => {
               const party = line.match(/^\s*(الطرف (?:الأول|الثاني|الثالث|الرابع))\s*[:：]\s*(.+)/);
               return <div className="office-clause-text" key={lineIndex}>
                 {party && <b>{party[1]}</b>}<p className="whitespace-pre-wrap">{party?.[2] || line.trim()}</p>
               </div>;
             })}
           </>}
             </section>;
           })}
         </>}
         {!section && <p>لا يوجد نص جاهز للمراجعة.</p>}
       </section>
     </div>

     <article className="hidden print:block contract-print-page" dir="rtl">
       <style>{`
         @media print {
           @page { size: A4; margin: 12mm 18mm 14mm; }
         }
       `}</style>
       {reviewSections.map(part => <section key={part.index}>
         {hasPrintedHeading(part) && <h2 className="mb-3 text-center text-[1.35rem] font-bold">{part.title}</h2>}
         {part.lines.map(renderContractLine)}
       </section>)}
     </article>
   </motion.div>
 );
};

export default function ContractDetailsRoute() {
  usePageTitle('تفاصيل العقد');
 const { id } = useParams<{ id: string }>();
 return <ContractDetails key={id}/>;
}
