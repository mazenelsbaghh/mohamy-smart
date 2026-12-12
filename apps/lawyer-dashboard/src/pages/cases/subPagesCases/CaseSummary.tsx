import { ArrowLeft, CalendarDays, ChevronDown, FileText } from 'lucide-react';
import { useState } from'react';
import { Link } from'react-router-dom';
import { useAppSelector } from'../../../hooks/reduxHooks';
import type { DraftWorkflowState } from'../../../redux/shared/workflowTypes';
import { isWorkflowCompleted as sharedIsWorkflowCompleted } from'../../../redux/shared/workflowUtils';
import type { CaseWorkflowState } from '../caseFileNavigation';

import { OfficeButton } from '../../../components/office/OfficeUI';
import { WORKFLOW_CATALOG } from'./analysis/workflowCatalog';
import { WORKFLOW_STAGES, extractSnippet } from'./analysis/workflowSummaryHelpers';

type TCaseSummary = {
 caseId: string;
 workflowState: CaseWorkflowState;
 loading: boolean;
}

function isWorkflowCompleted(draftKey: string, draftState: DraftWorkflowState): boolean {
 return sharedIsWorkflowCompleted(draftState.outputs, draftKey) || draftState.status === 'Completed';
}

function getVersionTime(version: { createdAt?: string | null; updatedAt?: string | null }) {
 return Date.parse(version.updatedAt ?? version.createdAt ??"");
}

function buildVersionLabels(versions: Array<{ id?: number | string; createdAt?: string | null; updatedAt?: string | null }>) {
 const ascending = [...versions].sort((a, b) => getVersionTime(a) - getVersionTime(b));
 return new Map(ascending.map((version, index) => [String(version.id), `نسخة ${index + 1}`]));
}

const CaseSummary = ({ caseId, workflowState, loading }: TCaseSummary) => {
 const [expandedWorkflowStages, setExpandedWorkflowStages] = useState<Record<string, boolean>>({});
 const [expandedStep, setExpandedStep] = useState<Record<string, number | null>>({});

 const smartAnalysis = useAppSelector((s) => s.smartAnalysis);
 const statementOfClaims = useAppSelector((s) => s.preparingStatementOfClaimsSlice);
 const appealBrief = useAppSelector((s) => s.appealBrief);
 const adminComplaint = useAppSelector((s) => s.adminComplaint);
 const rulingAnalysis = useAppSelector((s) => s.rulingAnalysis);
 const legalWarning = useAppSelector((s) => s.legalWarning);
 const execRequest = useAppSelector((s) => s.execRequest);

 const drafts = [
 { key:"defense-memo", state: smartAnalysis, isSaved: Boolean(smartAnalysis.workflowId || smartAnalysis.outputs[1]?.legalFactsSummary || smartAnalysis.outputs[2]?.defensesFormal || ((smartAnalysis.outputs[4] as { finalPrayers?: unknown[] } | null | undefined)?.finalPrayers?.length ?? 0) > 0 || smartAnalysis.outputs[5]) },
 { key:"preparing-statement-of-claims", state: statementOfClaims, isSaved: Boolean(statementOfClaims.workflowId || statementOfClaims.outputs[1]?.caseMainType || statementOfClaims.outputs[5]?.legalTexts || statementOfClaims.outputs[6] || statementOfClaims.outputs[7] || statementOfClaims.currentStep === 7 || statementOfClaims.status ==='Completed') },
 { key:"appeal-brief", state: appealBrief, isSaved: Boolean(appealBrief.workflowId || appealBrief.outputs[1] || appealBrief.outputs[6]) },
 { key:"admin-complaint", state: adminComplaint, isSaved: Boolean(adminComplaint.workflowId || adminComplaint.outputs[1] || adminComplaint.outputs[5]) },
 { key:"ruling-analysis", state: rulingAnalysis, isSaved: Boolean(rulingAnalysis.workflowId || rulingAnalysis.outputs[1] || rulingAnalysis.outputs[4]) },
 { key:"legal-warning", state: legalWarning, isSaved: Boolean(legalWarning.workflowId || legalWarning.outputs[1] || legalWarning.outputs[3]) },
 { key:"exec-request", state: execRequest, isSaved: Boolean(execRequest.workflowId || execRequest.outputs[1] || execRequest.outputs[3]) },
 ].filter(d => d.isSaved && d.state.caseId === caseId);

 if (loading && drafts.length === 0) {
   return <div className="office-panel" role="status">جارٍ تحميل ملخص القضية…</div>;
 }

 if (drafts.length === 0) {
   return (
     <section className="office-panel office-case-workflow-empty">
       <h2>لا يوجد ملخص محفوظ لهذه القضية حتى الآن.</h2>
       <p>هتلاقي نتائج التحليل هنا بعد حفظها.</p>
     </section>
   );
 }

 return (
   <section className="office-case-workflows" aria-labelledby="case-summary-heading">
     <h2 id="case-summary-heading">ملخص القضية</h2>
     {drafts.map(draft => {
       const catalogItem = WORKFLOW_CATALOG.find(item => item.id === draft.key);
       if (!catalogItem) return null;

       const workflowOutputs = draft.state.outputs as Record<number, unknown>;
       const completed = isWorkflowCompleted(draft.key, draft.state);
       const stagesOpen = expandedWorkflowStages[draft.key] ?? false;
       const workflowStages = WORKFLOW_STAGES[draft.key] ?? [];
       const completedCount = workflowStages.filter(stage => Boolean(workflowOutputs[stage.outputKey])).length;
       const savedAt = draft.state.lastSavedAt;
       const allVersions = draft.state.workflowVersions.filter(version => version.caseId === caseId)
         .sort((first, second) => getVersionTime(second) - getVersionTime(first));
       const latestVersionId = draft.state.workflowId ?? allVersions[0]?.id ?? null;
       const archivedVersions = allVersions.filter(version => version.id !== latestVersionId);
       const versionLabels = buildVersionLabels(allVersions);
       const workflowPath = `/cases/${caseId}/document-selection/${catalogItem.route}`;
       const currentPath = draft.key === 'defense-memo' || !latestVersionId
         ? workflowPath : `${workflowPath}?workflowId=${latestVersionId}`;
       const stagesId = `${draft.key}-summary-stages`;

       return (
         <article key={draft.key} className="office-panel office-case-workflow-card">
           <div className="office-case-workflow-head">
             <div className="office-case-workflow-details">
               <div className="office-case-workflow-title">
                 <span className="office-record-icon"><FileText size={20} strokeWidth={1.65} aria-hidden /></span>
                 <h3>{catalogItem.label}</h3>
                 <span className="office-status">{completed ? 'منجزة' : 'مسودة'}</span>
               </div>
               {(savedAt || allVersions.length > 0) && <p className="office-case-workflow-meta">
                 {savedAt && <time dateTime={savedAt}>
                   <CalendarDays size={16} aria-hidden />
                   آخر حفظ {new Date(savedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                 </time>}
                 {allVersions.length > 0 && <span>{allVersions.length.toLocaleString('ar-EG')} نسخة محفوظة</span>}
               </p>}
             </div>
             <Link className="office-primary" to={currentPath} state={workflowState}>
               <ArrowLeft size={18} strokeWidth={1.65} aria-hidden />
               {completed ? 'مراجعة النتائج' : 'استكمال المسار'}
             </Link>
           </div>

           {archivedVersions.length > 0 && <div className="office-case-workflow-actions">
             {archivedVersions.map(version => {
               const versionId = String(version.id);
               const versionDate = version.createdAt ?? version.updatedAt;
               return <Link key={versionId} className="office-link" to={`${workflowPath}?snapshot=${versionId}`} state={workflowState}>
                 {versionLabels.get(versionId) ?? 'نسخة'}
                 {versionDate && <time dateTime={versionDate}>{new Date(versionDate).toLocaleDateString('ar-EG')}</time>}
               </Link>;
             })}
           </div>}

           {workflowStages.length > 0 && <div className="office-case-workflow-stages">
             <OfficeButton secondary aria-expanded={stagesOpen} aria-controls={stagesId}
               onClick={() => setExpandedWorkflowStages(previous => ({ ...previous, [draft.key]: !stagesOpen }))}>
               المراحل ({completedCount.toLocaleString('ar-EG')} من {workflowStages.length.toLocaleString('ar-EG')})
               <ChevronDown size={16} aria-hidden />
             </OfficeButton>
             <ul id={stagesId} hidden={!stagesOpen}>
               {workflowStages.map(stage => {
                 const output = workflowOutputs[stage.outputKey];
                 const open = expandedStep[draft.key] === stage.outputKey;
                 const snippet = output && open ? extractSnippet(draft.key, stage.outputKey, output) : '';
                 return (
                   <li key={stage.outputKey} className="office-case-workflow-stage">
                     {output ? <button type="button" className="office-link" aria-expanded={open}
                       onClick={() => setExpandedStep(previous => ({ ...previous, [draft.key]: open ? null : stage.outputKey }))}>
                       {stage.label}<ChevronDown size={16} aria-hidden />
                     </button> : <div className="office-case-workflow-meta">
                       <span>{stage.label}</span><span>لم تكتمل</span>
                     </div>}
                     {snippet && <p className="office-case-workflow-snippet">{snippet}</p>}
                   </li>
                 );
               })}
             </ul>
           </div>}
         </article>
       );
     })}
   </section>
 );
};

export default CaseSummary;
