import { useOfficeAccess } from '../office/useOfficeAccess';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import CaseRegister from '../office/CaseRegister';
import CaseTasks from '../office/CaseTasks';
import TaskDialog from '../office/TaskDialog';
import CaseFinder from './subPagesCases/CaseFinder';
import FactDictation from '../../components/forms/FactDictation';
import { readRecentWorkflow } from '../../hooks/recentWorkflow';
import { getWorkflowCatalogItem } from './subPagesCases/analysis/workflowCatalog';
import { OfficeHeader, OfficeButton, OfficeTabs } from '../../components/office/OfficeUI';
import { ArrowLeft, Calendar, FilePlus2, ContactRound, Landmark, PenLine, Files } from 'lucide-react';
import usePageTitle from '../../hooks/usePageTitle';
import { Container } from'@mohamy/shared-ui';
import'./CaseDetails.css';

import CaseDetailsComponent from"./subPagesCases/CaseDetailsComponent";
import CaseAnalysis from"./subPagesCases/CaseAnalysis";
import CaseSummary from"./subPagesCases/CaseSummary";
import SnapshotsHistory from"./subPagesCases/SnapshotsHistory";
import thunkGetSingleCase from"../../redux/cases/thunk/thunkGetSingleCase";
import { clearSingleCase, setSingleCase } from"../../redux/cases/casesSlice";
import type { TCase } from"../../redux/cases/casesSlice";
import { useAppDispatch, useAppSelector } from"../../hooks/reduxHooks";
import { useCallback, useEffect, useRef, useState } from"react";
import { Link, useParams, useNavigate, useLocation, useSearchParams } from"react-router-dom";
import api from '../../APIs/api';
import { axiosErrorHandler } from '@mohamy/shared-api';
import { sileo } from 'sileo';
import FormModal from '../../components/ui/form/FormModal';
import CaseDocuments, { CaseDocumentPreview, CaseDocumentRow } from './subPagesCases/CaseDocuments';
import { useCaseDocuments, type CaseDocument } from './subPagesCases/useCaseDocuments';

import { WORKFLOW_THUNKS_MAP } from '../../redux/shared/workflowUtils';
import { chooseCaseDraft, describeSavedDraft, isClosedCaseWorkflow, type CaseWorkflow, type SavedDraft } from './subPagesCases/analysis/caseDrafts';
import { caseOriginDestination, caseTabs, readCaseFileOrigin, readCaseFileTab, type CaseFileTab } from './caseFileNavigation';

const CaseDetails = () => {
 const { id } = useParams();
 const { canWrite } = useOfficeAccess();
 const [addingTask, setAddingTask] = useState(false);
 const [taskRevision, setTaskRevision] = useState(0);
 const reloadTasks = () => setTaskRevision(previous => previous + 1);
  usePageTitle('تفاصيل القضية');
 const navigate = useNavigate();
  const userId=useAppSelector(state=>state.auth.user?.userId);
  const recent = readRecentWorkflow(userId, id);
  const [draftLookup, setDraftLookup] = useState<{ latest?: SavedDraft; closedRoutes: string[] }>();
 const { state } = useLocation();
 const [documentFactsSaved, setDocumentFactsSaved] = useState(() => state?.documentFactsSaved === true);
 const pendingDocumentFactsFocus = useRef(state?.documentFactsSaved === true);
 const factsHeadingRef = useRef<HTMLHeadingElement>(null);
 const caseOpenRetryRef = useRef<HTMLButtonElement>(null);
 const [focusDocumentsOnOpen, setFocusDocumentsOnOpen] = useState(false);
 const [searchParams, setSearchParams] = useSearchParams();
 const caseHint = state?.caseItem as TCase | undefined;
 const origin = readCaseFileOrigin(state);
 const { label: originLabel, ...originLink } = caseOriginDestination(id, origin);
 const activeTab = readCaseFileTab(searchParams.get('tab') ?? state?.activeTab);
 const factsTabActive = activeTab === 'facts';
 const [factsTabOpened, setFactsTabOpened] = useState(factsTabActive);
 const documentsTabActive = activeTab === 'documents';
 const [documentsTabOpened, setDocumentsTabOpened] = useState(documentsTabActive);
 // Keep the case editor mounted after opening it so switching tabs preserves edits.
 if (factsTabActive && !factsTabOpened) setFactsTabOpened(true);
 if (documentsTabActive && !documentsTabOpened) setDocumentsTabOpened(true);
 const workflowParams = new URLSearchParams(searchParams);
 if (!workflowParams.has('tab') && activeTab !== 'details') workflowParams.set('tab', activeTab);
 const workflowOrigin = { ...origin, caseFileSearch: workflowParams.size ? '?' + workflowParams : '' };
 const openDocumentSelection = () => {
   if (id) navigate('/cases/' + id + '/document-selection', { state: workflowOrigin });
 };
 const requestedPage = Number(searchParams.get('documentsPage'));
 const documentPage = documentsTabActive && Number.isSafeInteger(requestedPage) && requestedPage > 0
   ? Math.min(requestedPage, 1_000_000) : 1;
 const updateCaseParams = useCallback((edit: (next: URLSearchParams) => void) => {
   const next = new URLSearchParams(searchParams);
   edit(next);
   if (next.toString() === searchParams.toString()) return;
   setSearchParams(next, { replace: true, state: state?.activeTab ? { ...state, activeTab: undefined } : state });
 }, [searchParams, setSearchParams, state]);
 const changeTab = (tab: CaseFileTab) => {
   if (tab === activeTab) return;
   setFocusDocumentsOnOpen(false);
   updateCaseParams(next => {
     if (tab === 'details') next.delete('tab');
     else next.set('tab', tab);
   });
 };
 const openDocuments = () => {
   changeTab('documents');
   setFocusDocumentsOnOpen(true);
 };
 const changeDocumentPage = useCallback((page: number) => {
   updateCaseParams(next => {
     next.set('tab', 'documents');
     if (page === 1) next.delete('documentsPage');
     else next.set('documentsPage', String(page));
   });
 }, [updateCaseParams]);
 const caseReadScope = useRef<AbortController | null>(null);
  const library = useCaseDocuments(id, documentPage);
  const refreshAfterAttachment = () => {
    library.refresh();
    updateCaseParams(next => {
      if (!next.has('documentsPage')) return;
      next.delete('documentsPage');
      if (activeTab !== 'details' && !next.has('tab')) next.set('tab', activeTab);
    });
  };
  useEffect(() => {
    if (!documentsTabActive || library.loading || library.failure) return;
    const lastPage = Math.max(1, library.totalPages);
    if (documentPage > lastPage) changeDocumentPage(lastPage);
  }, [documentsTabActive, changeDocumentPage, documentPage, library.failure, library.loading, library.totalPages]);
  const [documentPreview, setDocumentPreview] = useState<{ doc: CaseDocument; trigger: HTMLButtonElement }>();
  const [factDraft, setFactDraft] = useState<string | null>(null);
  const [savingFact, setSavingFact] = useState(false);
  const [factError, setFactError] = useState('');
  const [factRefresh, setFactRefresh] = useState<'idle' | 'pending' | 'failed'>('idle');

  function openDocument(doc: CaseDocument, trigger: HTMLButtonElement) {
    setDocumentPreview({ doc, trigger });
  }

  function closeDocument() {
    const trigger = documentPreview?.trigger;
    setDocumentPreview(undefined);
    requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
  }

  function openFactForm() {
    setFactError('');
    setFactDraft('');
  }

  async function refreshCaseFacts(signal = caseReadScope.current?.signal) {
    if (!id || signal?.aborted) return;
    setFactRefresh('pending');
    const result = await dispatch(thunkGetSingleCase({ id, keepCurrentOnFailure: true }, { signal }));
    if (signal?.aborted) return;
    if (thunkGetSingleCase.fulfilled.match(result)) {
      setFactRefresh('idle');
      sileo.success({ title: 'تم حفظ الواقعة' });
    } else {
      setFactRefresh('failed');
    }
  }

  async function saveFact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!id || !factDraft?.trim() || savingFact) return;
    const signal = caseReadScope.current?.signal;
    setSavingFact(true);
    setFactError('');
    try {
      await api.post('/Case/' + id + '/facts', { facts: factDraft.trim() });
    } catch (error) {
      if (!signal?.aborted) setFactError(axiosErrorHandler(error));
      return;
    } finally {
      setSavingFact(false);
    }
    if (signal?.aborted) return;
    setFactDraft(null);
    void refreshCaseFacts(signal);
  }

  const dispatch = useAppDispatch();
  const { singleCase: caseRecord, loading, error } = useAppSelector((state) => state.cases);
  const singleCase = caseRecord && String(caseRecord.id) === id ? caseRecord : null;
  const caseUpdateBlocked = loading === 'pending' || factRefresh !== 'idle';

  useEffect(() => {
    if (!pendingDocumentFactsFocus.current) return;
    const factsReady = loading === 'succeeded' && Boolean(singleCase);
    const caseFailedToOpen = loading === 'failed' && factsTabActive;
    if (!factsReady && !caseFailedToOpen) return;
    const destination = caseFailedToOpen ? caseOpenRetryRef.current : factsHeadingRef.current;

    const frame = requestAnimationFrame(() => {
      if (factsReady) {
        pendingDocumentFactsFocus.current = false;
        // Consume the arrival signal only after the saved facts are available.
        const nextState = { ...state };
        delete nextState.documentFactsSaved;
        setSearchParams(searchParams, { replace: true, state: nextState, preventScrollReset: true });
      }
      const active = document.activeElement;
      if (!factsTabActive || !destination?.isConnected || (active !== document.body && active?.id !== 'main-content')) return;
      destination.focus({ preventScroll: true });
      destination.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [factsTabActive, loading, searchParams, setSearchParams, singleCase, state]);

  const loadCaseFile = useCallback((caseId: string, signal?: AbortSignal) => {
    void dispatch(thunkGetSingleCase({ id: caseId }, { signal })).then(action => {
      if (!signal?.aborted && thunkGetSingleCase.fulfilled.match(action)) setDocumentFactsSaved(false);
    });
  }, [dispatch]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    caseReadScope.current = controller;
    if (caseHint && String(caseHint.id) === id) dispatch(setSingleCase(caseHint));
    loadCaseFile(id, controller.signal);
    return () => {
      controller.abort();
      dispatch(clearSingleCase());
    };
  }, [dispatch, id, caseHint, loadCaseFile]);

  // Load workflow status once per case, independently of tab and document navigation.
  useEffect(() => {
  if (id) {
   const controller = new AbortController();
   const { signal } = controller;
   const requests = Object.entries(WORKFLOW_THUNKS_MAP).map(async ([route, thunks]) => {
     const action = await dispatch(thunks.getWorkflow({ caseId: id }, { signal }));
     if (signal.aborted) return undefined;
     if (thunks.getWorkflowVersions) void dispatch(thunks.getWorkflowVersions({ caseId: id }, { signal }));
     if (!thunks.getWorkflow.fulfilled.match(action)) return undefined;
     const workflow: CaseWorkflow = action.payload;
     if (!workflow || String(workflow.caseId) !== id) return;
     if (isClosedCaseWorkflow(route, workflow)) {
       return { closedRoute: route };
     }
     return { draft: describeSavedDraft(route, workflow) };
   });

   void Promise.all(requests).then(results => {
     if (signal.aborted) return;
     const drafts = results.flatMap(result => result?.draft ? [result.draft] : []);
     setDraftLookup({
       latest: drafts.sort((a, b) => b.timestamp - a.timestamp)[0],
       closedRoutes: results.flatMap(result => result?.closedRoute ? [result.closedRoute] : []),
     });
   });
   return () => controller.abort();
  }
  setDraftLookup({ closedRoutes: [] });
  }, [dispatch, id]);

  const facts = (singleCase?.facts ?? '').split(/\n\s*\n/).map(fact => fact.trim()).filter(Boolean);
  const draft = draftLookup && chooseCaseDraft(recent, draftLookup.latest, draftLookup.closedRoutes);
  const lastDraft = draft && getWorkflowCatalogItem(draft.route);
  const newestDocument = library.documents[0];
  const workflowState = { ...workflowOrigin, facts: singleCase?.facts ?? '' };

 return (
 <div className="case-details-page office-reference-frame pb-12">
 <Container>
 {!singleCase && <OfficeHeader title="ملف القضية" trail={<Link className="office-link" {...originLink}>{originLabel}</Link>}/>}
 
 {loading ==='pending' && !singleCase && (
 <div className="office-case-file office-case-loading">
   <p role="status" className="sr-only">جارٍ تحميل ملف القضية…</p>
   <div aria-hidden="true">
     <div className="office-case-strip"><span className="office-loading-line"/></div>
     <div className="office-tabs"/>
     <div className="office-home-grid office-case-overview">
       <div className="office-panel"><span className="office-loading-line"/><span className="office-loading-line"/></div>
       <div className="office-panel"><span className="office-loading-line"/><span className="office-loading-line"/></div>
     </div>
     <div className="office-panel"><span className="office-loading-line"/><span className="office-loading-line"/></div>
   </div>
 </div>
 )}

 {loading ==='failed' && (
 <section className="office-panel office-case-load-error">
   {documentFactsSaved && <p role="status">تم حفظ الوقائع.</p>}
   <p role="alert">{documentFactsSaved ? 'تعذّر فتح ملف القضية لعرض الوقائع.' : error || 'تعذّر تحميل ملف القضية.'}</p>
   <div>
     <OfficeButton ref={caseOpenRetryRef} secondary onClick={() => {
       if (id) loadCaseFile(id, caseReadScope.current?.signal);
     }}>{documentFactsSaved ? 'فتح ملف القضية' : 'إعادة المحاولة'}</OfficeButton>
     <Link className="office-link" {...originLink}>{origin.caseClientOrigin ? `العودة إلى ${originLabel}` : 'العودة للقضايا'}</Link>
   </div>
 </section>
 )}
 
 {singleCase && loading !=='failed' && id && (
 <div className="office-case-file office-reference-tabs">
   <OfficeHeader title={singleCase.title} trail={<><Link className="office-link" {...originLink}>{originLabel}</Link>
     <span className="office-reference-divider" aria-hidden>{'　 /　'}</span>ملف {singleCase.number}</>} />
   {addingTask && <TaskDialog seed={{ file: { id: String(singleCase.id), label: singleCase.title } }} onClose={() => setAddingTask(false)} onSaved={() => { setAddingTask(false); reloadTasks(); }}/>}
   <div className="office-case-strip">
     <span className="office-status" data-status={singleCase.isActive === false ? 'inactive' : undefined}>
       {singleCase.isActive === false ? 'مؤرشفة' : singleCase.status === 0 || singleCase.status === 'Open' ? 'متداولة' : 'منتهية'}
     </span>
     {singleCase.court && <span><Landmark size={20} strokeWidth={1.65} aria-hidden/>{singleCase.court}</span>}
     {singleCase.clientName && <span><ContactRound size={20} strokeWidth={1.65} aria-hidden/>الموكل {singleCase.clientName}</span>}
   </div>

   <div className="office-case-actions" role="group" aria-label="إجراءات القضية">
     <OfficeButton className="office-case-prepare" icon={FilePlus2} onClick={openDocumentSelection}>
       إعداد مستند <ArrowLeft size={20} aria-hidden />
     </OfficeButton>
     {canWrite && singleCase.isActive !== false && (
       <OfficeButton secondary onClick={() => setAddingTask(true)}>إضافة مهمة</OfficeButton>
     )}
   </div>
   <CaseFinder key={id} caseId={id} facts={facts} onOpen={openDocument}/>
   <OfficeTabs labels={caseTabs.map(tab => tab.label)} active={caseTabs.findIndex(tab => tab.key === activeTab)}
     onChange={index => changeTab(caseTabs[index].key)}/>

   {factRefresh !== 'idle' && <div className="office-panel office-choice-notice office-case-fact-refresh">
     {factRefresh === 'pending' ? <p role="status">تم حفظ الواقعة. جارٍ تحديث ملف القضية…</p> : <>
       <p role="alert">تم حفظ الواقعة. تعذّر تحديث ملف القضية.</p>
       <OfficeButton secondary onClick={() => void refreshCaseFacts()}>تحديث ملف القضية</OfficeButton>
     </>}
   </div>}

   {activeTab === 'details' && <>
     <div className="office-home-grid office-case-overview">
       <section className="office-panel">
         <div className="office-panel-head"><h2>آخر مسودة</h2><PenLine size={20} strokeWidth={1.65} aria-hidden/></div>
         {!draftLookup ? <OfficePlaceholder label="جارٍ تحميل المسودة المحفوظة…" /> : draft && lastDraft ? <>
           <h3 className="office-draft-title">{lastDraft.label.replace(/^إعداد /, '')}</h3>
           <p>آخر خطوة محفوظة · {draft.stepName}</p>
           <OfficeButton icon={ArrowLeft} className="office-case-resume" onClick={() => navigate(draft.href, { state: workflowOrigin })}>
             {draft.route === 'defense-memo' ? 'استكمل المذكرة' : 'استكمل المسودة'}
           </OfficeButton>
         </> : <button type="button" className="office-link" onClick={openDocumentSelection}>عرض مسارات القضية <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></button>}
       </section>
       <section className="office-panel">
         <div className="office-panel-head"><h2>مستندات القضية</h2><Files size={20} strokeWidth={1.65} aria-hidden/></div>
         {newestDocument && <CaseDocumentRow doc={newestDocument} onOpen={openDocument}/>}
         {library.loading && <OfficePlaceholder label="جارٍ تحميل المستندات…" />}
         {library.failure && <p>تعذّر تحميل المستندات.</p>}
         {!newestDocument && !library.loading && !library.failure && <p>لا توجد مستندات مرفقة.</p>}
         <button type="button" className="office-link" onClick={openDocuments}>عرض المستندات <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></button>
       </section>
     </div>
     {singleCase.isActive !== false && <CaseTasks caseId={id} revision={taskRevision} refresh={reloadTasks}/>}
     <section className="office-panel office-case-facts">
       <div className="office-panel-head"><h2>وقائع القضية</h2>
         <button type="button" className="office-link" onClick={openFactForm} disabled={caseUpdateBlocked}>إضافة واقعة <ArrowLeft size={16} strokeWidth={1.65} aria-hidden/></button>
       </div>
       {facts.length ? facts.slice(-2).map((fact, index) => {
         const date = fact.match(/[0-9٠-٩۰-۹]{1,2} (?:يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)/)?.[0];
         return <div className="office-record-row" key={index}>
           <span className="office-record-icon"><Calendar size={20} strokeWidth={1.65} aria-hidden/></span>
           <div><b>{date || 'واقعة مسجلة'}</b><small className="whitespace-pre-wrap">
             {date && fact.startsWith(date + '\n') ? fact.slice(date.length).trimStart() : fact}
           </small></div>
         </div>;
       }) : <p>لا توجد وقائع مسجّلة.</p>}
     </section>
     {singleCase.clientId && singleCase.isActive !== false && <CaseRegister key={id} changed={reloadTasks}
       file={{ id, title: singleCase.title }} client={{ clientId:singleCase.clientId, clientName:singleCase.clientName }}/>}
   </>}

   {factsTabOpened && <div hidden={!factsTabActive} data-compact-guidance={factsTabActive || undefined}>
     <CaseDetailsComponent singleCase={singleCase} factsHeadingRef={factsHeadingRef}
       onAddFact={openFactForm} caseUpdateBlocked={caseUpdateBlocked}/>
     <section className="office-case-tools">
       <h3>أدوات القضية</h3>
       <div className="flex flex-wrap gap-3 mt-3">
         <OfficeButton secondary onClick={() => changeTab('summary')}>ملخص القضية الذكي</OfficeButton>
       </div>
     </section>
   </div>}
   {documentsTabOpened && <div hidden={!documentsTabActive}>
     <CaseDocuments caseId={id} library={library} focusOnOpen={focusDocumentsOnOpen}
       onPageChange={changeDocumentPage} onAttached={refreshAfterAttachment} onOpen={openDocument}/>
   </div>}
   {activeTab === 'analysis' && <CaseAnalysis caseId={id} workflowState={workflowState}/>}
   {activeTab === 'summary' && <CaseSummary caseId={id} workflowState={workflowState} loading={!draftLookup}/>}
   {activeTab === 'history' && <SnapshotsHistory key={id} caseId={id} workflowOrigin={workflowOrigin}/>}
   {documentPreview && <CaseDocumentPreview key={documentPreview.doc.documentId} doc={documentPreview.doc} onClose={closeDocument}/>}
   {factDraft !== null && <FormModal isOpen appearance="office" isDismissable={!savingFact} onClose={() => setFactDraft(null)} title="إضافة واقعة">
     <form dir="rtl" className="office-save-facts office-case-fact-form office-reference-fields" onSubmit={saveFact}>
       <label className="office-field">نص الواقعة
         <textarea autoFocus rows={5} required disabled={savingFact} value={factDraft} onChange={event => setFactDraft(event.target.value)}/>
       </label>
       <FactDictation disabled={savingFact} append={text=>setFactDraft(value=>[value,text].filter(Boolean).join(' '))}/>
       {factError && <p role="alert">{factError}</p>}
       <OfficeButton type="submit" disabled={!factDraft.trim() || savingFact}>{savingFact ? 'جارٍ الحفظ…' : 'حفظ الواقعة'}</OfficeButton>
     </form>
   </FormModal>}
 </div>
 )}
 </Container>
 </div>
 )
}

export default function CaseDetailsRoute() {
 const { id } = useParams();
 return <CaseDetails key={id}/>;
}
