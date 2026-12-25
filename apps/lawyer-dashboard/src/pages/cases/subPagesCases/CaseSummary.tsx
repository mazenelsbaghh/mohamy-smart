import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import { ArrowLeft, CalendarDays, FileText } from 'lucide-react';
import { listMemoDefenses } from './analysis/defenseMemoPage/memoDefenses';
import WorkflowSnapshotContent from './analysis/WorkflowSnapshotContent';
import './analysis/WorkflowSnapshotPreview.css';
import { Link } from'react-router-dom';
import { useAppSelector } from'../../../hooks/reduxHooks';
import type { DraftWorkflowState } from'../../../redux/shared/workflowTypes';
import { isWorkflowCompleted as sharedIsWorkflowCompleted } from'../../../redux/shared/workflowUtils';
import type { CaseWorkflowState } from '../caseFileNavigation';

import { WORKFLOW_CATALOG } from'./analysis/workflowCatalog';
import { WORKFLOW_STAGES } from'./analysis/workflowSummaryHelpers';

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
   return <OfficePlaceholder variant="text" label="جارٍ تحميل ملخص القضية…" />;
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
       const defenseAnalyses = draft.key === 'defense-memo'
         ? listMemoDefenses(smartAnalysis.outputs[2]).filter(defense => smartAnalysis.outputs[3]?.[defense.id])
         : [];
       const completed = isWorkflowCompleted(draft.key, draft.state);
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
             <h4>المراحل المكتملة · {completedCount.toLocaleString('ar-EG')} من {workflowStages.length.toLocaleString('ar-EG')}</h4>
             <ol>
               {workflowStages.map(stage => {
                 const output = workflowOutputs[stage.outputKey];
                 return (
                   <li key={stage.outputKey} className="office-case-workflow-stage">
                     <div className="office-case-workflow-meta">
                       <h5>{stage.label}</h5>
                       {!output && <span>لم تكتمل</span>}
                     </div>
                     {Boolean(output) && <div className="office-snapshot-document">
                       <WorkflowSnapshotContent value={output} heading={stage.label} richText />
                       {stage.outputKey === 2 && defenseAnalyses.map(defense => (
                         <section className="office-summary-defense" key={defense.id}>
                           <h6>تحليل الدفع · {defense.defenseTitle}</h6>
                           <WorkflowSnapshotContent value={smartAnalysis.outputs[3]?.[defense.id]} />
                         </section>
                       ))}
                     </div>}
                   </li>
                 );
               })}
             </ol>
           </div>}
         </article>
       );
     })}
   </section>
 );
};

export default CaseSummary;
