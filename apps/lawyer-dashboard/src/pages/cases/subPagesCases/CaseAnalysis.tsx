import { ArrowLeft, ListChecks, Plus } from 'lucide-react';
import { useState, useEffect, useMemo } from 'react';

import { Link, useNavigate } from'react-router-dom';
import {
 IoDocumentTextOutline, IoFlash, IoList, IoBriefcaseOutline, IoPeopleOutline,
} from'react-icons/io5';

import { OfficeButton, OfficeContext } from '../../../components/office/OfficeUI';
import { useAppDispatch, useAppSelector } from'../../../hooks/reduxHooks';
import { WORKFLOW_CATALOG } from'./analysis/workflowCatalog';
import { resetAiJobs } from '../../../redux/aiJobs/aiJobsSlice';
import type { AiJob } from '../../../redux/aiJobs/aiJobsSlice';
import thunkGetAllAiJobs from '../../../redux/aiJobs/thunk/thunkGetAllAiJobs';
import { getAiJobProgressLabel, getWorkflowIdForAiJob, isActiveAiJob } from '../../../redux/aiJobs/workflowJobMetadata';
import { WORKFLOW_THUNKS_MAP, isWorkflowCompleted as sharedIsWorkflowCompleted, buildWorkflowHref as sharedBuildHref } from'../../../redux/shared/workflowUtils';
import { buildWorkflowSnapshotPayload, isSameWorkflowType } from '../../../redux/shared/workflowSnapshotUtils';

import api from '../../../APIs/api';
import type { DraftWorkflowState } from'../../../redux/shared/workflowTypes';
import { caseFilePath, type CaseWorkflowState } from '../caseFileNavigation';

type DbSnapshot = {
 id: number;
 caseId: string;
 workflowType: string;
 outputsJson: string;
 currentStep: number;
 label: string | null;
 createdAt: string;
};

async function createSnapshotInDb(workflowKey: string, caseId: string, state: DraftWorkflowState) {
 try {
 const payload = buildWorkflowSnapshotPayload(workflowKey, caseId, state);
 if (!payload) return;

 await api.post('/WorkflowSnapshots', payload);
 	} catch {
  import('sileo').then(({ sileo }) => sileo.error({ title: "فشل في حفظ مسودة التحليل مؤقتاً" }));
 	}
}



const CaseAnalysis = ({ caseId, workflowState }: { caseId: string; workflowState: CaseWorkflowState }) => {
 const dispatch = useAppDispatch();
 const navigate = useNavigate();
 const { facts, caseDirectorySearch, caseClientOrigin } = workflowState;
 const caseState = { caseDirectorySearch, caseClientOrigin };

 const [dbSnapshots, setDbSnapshots] = useState<DbSnapshot[]>([]);
 const aiJobsState = useAppSelector((s) => s.aiJobs);

 // Load snapshots from database
 useEffect(() => {
  if (!caseId) return;
  api.get(`/WorkflowSnapshots/case/${caseId}`)
   .then((res) => {
    const data = res?.data?.data;
    if (Array.isArray(data)) setDbSnapshots(data);
   })
	.catch(() => {});
 }, [caseId]);

 useEffect(() => {
  if (!caseId) return;
  dispatch(thunkGetAllAiJobs({ caseId }));
 }, [dispatch, caseId]);

 const smartAnalysis = useAppSelector((s) => s.smartAnalysis);
 const statementOfClaims = useAppSelector((s) => s.preparingStatementOfClaimsSlice);
 const appealBrief = useAppSelector((s) => s.appealBrief);
 const adminComplaint = useAppSelector((s) => s.adminComplaint);
 const rulingAnalysis = useAppSelector((s) => s.rulingAnalysis);
 const legalWarning = useAppSelector((s) => s.legalWarning);
 const execRequest = useAppSelector((s) => s.execRequest);

  const workflowThunks = WORKFLOW_THUNKS_MAP;

 const activeJobByWorkflow = useMemo(() => {
  const result: Record<string, AiJob> = {};
  for (const job of Object.values(aiJobsState.jobs)) {
   if (!job || job.caseId !== caseId || !isActiveAiJob(job)) continue;
   const workflowId = getWorkflowIdForAiJob(job);
   if (!workflowId) continue;
   const existing = result[workflowId];
   if (!existing || new Date(job.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
    result[workflowId] = job;
   }
  }
  return result;
 }, [aiJobsState.jobs, caseId]);

 // Workflow states are fetched by the parent CaseDetails page on mount

 const drafts = [
 { key:"defense-memo", state: smartAnalysis, isSaved: Boolean(smartAnalysis.workflowId || smartAnalysis.outputs[1]?.legalFactsSummary || smartAnalysis.outputs[2]?.defensesFormal || ((smartAnalysis.outputs[4] as { finalPrayers?: unknown[] } | null | undefined)?.finalPrayers?.length ?? 0) > 0 || smartAnalysis.outputs[5]) },
 { key:"preparing-statement-of-claims", state: statementOfClaims, isSaved: Boolean(statementOfClaims.workflowId || statementOfClaims.outputs[1]?.caseMainType || statementOfClaims.outputs[5]?.legalTexts || statementOfClaims.outputs[6] || statementOfClaims.outputs[7] || statementOfClaims.currentStep === 7 || statementOfClaims.status ==='Completed') },
 { key:"appeal-brief", state: appealBrief, isSaved: Boolean(appealBrief.workflowId || appealBrief.outputs[1] || appealBrief.outputs[6]) },
 { key:"admin-complaint", state: adminComplaint, isSaved: Boolean(adminComplaint.workflowId || adminComplaint.outputs[1] || adminComplaint.outputs[5]) },
 { key:"ruling-analysis", state: rulingAnalysis, isSaved: Boolean(rulingAnalysis.workflowId || rulingAnalysis.outputs[1] || rulingAnalysis.outputs[4]) },
 { key:"legal-warning", state: legalWarning, isSaved: Boolean(legalWarning.workflowId || legalWarning.outputs[1] || legalWarning.outputs[3]) },
 { key:"exec-request", state: execRequest, isSaved: Boolean(execRequest.workflowId || execRequest.outputs[1] || execRequest.outputs[3]) },
 ].filter(d => d.isSaved && d.state.caseId === caseId);

  const isWorkflowCompletedLocal = (draftKey: string, draftState: DraftWorkflowState) => {
  return sharedIsWorkflowCompleted(draftState.outputs, draftKey) || draftState.status === 'Completed';
  };

 const out = (draftState: DraftWorkflowState, n: number): Record<string, unknown> | null => draftState.outputs[n] as Record<string, unknown> | null;

 const getAnalysisStage = (draftKey: string, draftState: DraftWorkflowState) => {
 if (draftKey ==="defense-memo") {
 if (out(draftState, 5)) return { label:'المسودة النهائية', icon: <IoDocumentTextOutline className="text-lg" /> };
 const fp = (out(draftState, 4)?.finalPrayers as unknown[] | undefined) || [];
 if (fp.length > 0) return { label:'الطلبات الختامية', icon: <IoBriefcaseOutline className="text-lg" /> };
 const def = out(draftState, 2);
 if (def?.defensesFormal) {
 const total = ((def.defensesFormal as unknown[] | undefined)?.length || 0) + ((def.defensesSubstantive as unknown[] | undefined)?.length || 0) + ((def.defensesEvidentiary as unknown[] | undefined)?.length || 0);
 return { label: `${total} دفع`, icon: <IoList className="text-lg" /> };
 }
 if (out(draftState, 1)?.legalFactsSummary) return { label:'التحليل القانوني', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="preparing-statement-of-claims") {
 if (isWorkflowCompletedLocal(draftKey, draftState)) return { label:'المسودة النهائية', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (out(draftState, 6)) return { label:'الطلبات', icon: <IoBriefcaseOutline className="text-lg" /> };
 if (out(draftState, 5)?.legalTexts) return { label:'التأسيس القانوني', icon: <IoList className="text-lg" /> };
 if (out(draftState, 4)?.factsNarrative) return { label:'الوقائع', icon: <IoList className="text-lg" /> };
 if (out(draftState, 3)?.subjectTitle) return { label:'الموضوع', icon: <IoDocumentTextOutline className="text-lg" /> };
 if ((out(draftState, 2)?.parties as unknown[] | undefined)?.length) return { label:'الأطراف', icon: <IoPeopleOutline className="text-lg" /> };
 if (out(draftState, 1)?.caseMainType) return { label:'نوع الدعوى', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="appeal-brief") {
 if (draftState.outputs[6]) return { label:'التجميع النهائي', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (draftState.outputs[5]) return { label:'الأسس القانونية', icon: <IoList className="text-lg" /> };
 if (draftState.outputs[1]) return { label:'بيانات الحكم', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="admin-complaint") {
 if (draftState.outputs[5]) return { label:'الشكوى النهائية', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (draftState.outputs[3]) return { label:'تقييم المخالفات', icon: <IoList className="text-lg" /> };
 if (draftState.outputs[1]) return { label:'تصنيف الشكوى', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="ruling-analysis") {
 if (draftState.outputs[4]) return { label:'خلاصة الطعن', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (draftState.outputs[3]) return { label:'تقييم العيوب', icon: <IoList className="text-lg" /> };
 if (draftState.outputs[2]) return { label:'أسباب الحكم', icon: <IoList className="text-lg" /> };
 if (draftState.outputs[1]) return { label:'منطوق الحكم', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="legal-warning") {
 if (draftState.outputs[3]) return { label:'الإنذار النهائي', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (draftState.outputs[2]) return { label:'مسودة الإنذار', icon: <IoBriefcaseOutline className="text-lg" /> };
 if (draftState.outputs[1]) return { label:'تصنيف الإنذار', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 } else if (draftKey ==="exec-request") {
 if (draftState.outputs[3]) return { label:'الطلب النهائي', icon: <IoDocumentTextOutline className="text-lg" /> };
 if (draftState.outputs[2]) return { label:'مسودة الطلب', icon: <IoBriefcaseOutline className="text-lg" /> };
 if (draftState.outputs[1]) return { label:'تصنيف الطلب', icon: <IoFlash className="text-lg" /> };
 if (draftState.workflowId) return { label:'مراجعة الوقائع', icon: <IoFlash className="text-lg" /> };
 }
 return { label:'قيد التقدم', icon: <IoDocumentTextOutline className="text-lg" /> };
 };

 const factsCount = facts?.split(/\n+/).map(i => i.trim()).filter(Boolean).length ?? 0;
 const hasFacts = factsCount > 0;
 const canStartAnalysis = Boolean(caseId && hasFacts);

  const buildHref = (route: string, workflowId?: number | null) => sharedBuildHref(route, workflowId ?? null, caseId);

 const refreshSnapshots = async (): Promise<void> => {
 try {
 const res = await api.get(`/WorkflowSnapshots/case/${caseId}`);
 if (Array.isArray(res?.data?.data)) setDbSnapshots(res.data.data);
 } catch { /* ignore */ }
 };

  const handleStartNewVersion = async (workflowKey: string, route: string) => {
  if (!canStartAnalysis) return;

  dispatch(resetAiJobs());

  const draft = drafts.find(d => d.key === workflowKey);
  if (draft && workflowKey === 'defense-memo') {
  await createSnapshotInDb(workflowKey, caseId, draft.state);
  await refreshSnapshots();
  }

  if (workflowKey === 'defense-memo' || workflowKey === 'preparing-statement-of-claims') {
  navigate(`/cases/${caseId}/document-selection/${route}?fresh=1`, { state: workflowState });
  return;
  }

 const thunks = workflowThunks[workflowKey as keyof typeof workflowThunks];
 if (!thunks) {
 navigate(`/cases/${caseId}/document-selection/${route}`, { state: workflowState });
 return;
 }

 try {
 const created = await dispatch(thunks.startNewRun({ caseId })).unwrap();
 navigate(`/cases/${caseId}/document-selection/${route}?workflowId=${created.id}`, { state: workflowState });
 } catch (error) {
 import('sileo').then(({ sileo }) => sileo.error({ title: typeof error === 'string' ? error : 'تعذر بدء نسخة جديدة من المسار' }));
 }
 };

 if (!caseId) {
   return <section className="office-panel office-case-workflow-empty" role="alert">
     <h2>تعذّر فتح مسارات هذه القضية.</h2>
     <p>أعد تحميل الصفحة ثم حاول مرة أخرى.</p>
   </section>;
 }

 return (
   <div className="office-split office-case-workflow-split">
     <section className="office-panel" aria-labelledby="case-analysis-heading">
       <header className="office-case-workflow-head">
         <div className="office-case-workflow-details">
           <h2 id="case-analysis-heading">مسارات العمل</h2>
           {!hasFacts && <p className="office-case-workflow-meta">أضف الوقائع قبل بدء مسار جديد.</p>}
         </div>
         {canStartAnalysis ? <Link className="office-primary" to={`/cases/${caseId}/document-selection`} state={workflowState}>
           <Plus size={18} strokeWidth={1.65} aria-hidden />
           بدء مسار جديد
         </Link> : <Link className="office-primary" to={caseFilePath(caseId, 'facts')} state={caseState}>
           <ArrowLeft size={18} strokeWidth={1.65} aria-hidden />
           فتح الوقائع
         </Link>}
       </header>

       <ul className="office-case-workflow-list">
         {WORKFLOW_CATALOG.map(catalogItem => {
           const draft = drafts.find(entry => entry.key === catalogItem.id);
           const stage = draft ? getAnalysisStage(draft.key, draft.state) : null;
           const activeJob = activeJobByWorkflow[catalogItem.id];
           const activeJobLabel = activeJob ? getAiJobProgressLabel(activeJob) : null;
           const completed = draft ? isWorkflowCompletedLocal(draft.key, draft.state) : false;
           const inProgress = Boolean(draft && !completed);
           const snapshotCount = dbSnapshots.filter(snapshot =>
             isSameWorkflowType(snapshot.workflowType, catalogItem.id) && snapshot.caseId === caseId).length;
           const versionCount = snapshotCount + (draft ? 1 : 0);
           const status = activeJob ? 'جارٍ التنفيذ' : completed ? 'منجزة' : inProgress ? 'مسودة' : 'لم تبدأ';
           const actionLabel = activeJob ? activeJobLabel ?? 'جاري التنفيذ'
             : completed ? 'مراجعة النسخة الحالية' : inProgress ? 'استكمال النسخة الحالية' : 'ابدأ';

           return (
             <li key={catalogItem.id} className="office-case-workflow-head office-case-workflow-row">
               <div className="office-case-workflow-details">
                 <div className="office-case-workflow-title">
                   <span className="office-record-icon"><catalogItem.icon aria-hidden /></span>
                   <h3>{catalogItem.label}</h3>
                   <span className="office-status" data-status={draft || activeJob ? undefined : 'inactive'}>{status}</span>
                 </div>
                 {(stage || versionCount > 1) && <div className="office-case-workflow-meta">
                   {stage && <span>{stage.icon}{stage.label}</span>}
                   {versionCount > 1 && <span>{versionCount.toLocaleString('ar-EG')} نسخة</span>}
                 </div>}
               </div>
               <div className="office-case-workflow-actions">
                 {canStartAnalysis || draft || activeJob
                   ? <Link className="office-secondary" to={buildHref(catalogItem.route, draft?.state.workflowId)} state={workflowState}>
                     {actionLabel}<ArrowLeft size={17} strokeWidth={1.65} aria-hidden />
                   </Link>
                   : <OfficeButton secondary disabled>{actionLabel}</OfficeButton>}
                 {(inProgress || completed) && <button type="button" className="office-link"
                   onClick={() => void handleStartNewVersion(catalogItem.id, catalogItem.route)} disabled={!canStartAnalysis}>
                   بدء واحدة جديدة
                 </button>}
                 {snapshotCount > 0 && <Link className="office-link" to={caseFilePath(caseId, 'history')}
                   replace state={caseState}>
                   {snapshotCount.toLocaleString('ar-EG')} نسخة سابقة
                 </Link>}
               </div>
             </li>
           );
         })}
       </ul>
     </section>
     <OfficeContext title="وقائع القضية" icon={ListChecks} rows={[
       ['الوقائع المسجلة', factsCount.toLocaleString('ar-EG')],
     ]}>
       {hasFacts && <Link className="office-link min-h-11" to={caseFilePath(caseId, 'facts')} state={caseState}>
         مراجعة الوقائع<ArrowLeft size={16} strokeWidth={1.65} aria-hidden />
       </Link>}
     </OfficeContext>
   </div>
 );
};

export default CaseAnalysis;
