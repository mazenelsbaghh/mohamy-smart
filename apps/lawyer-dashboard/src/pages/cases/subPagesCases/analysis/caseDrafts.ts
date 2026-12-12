import { resumePath, type RecentWorkflow } from '../../../../hooks/recentWorkflow';
import type { IWorkflowDto } from '../../../../redux/shared/createWorkflowThunks';
import { buildWorkflowHref } from '../../../../redux/shared/workflowUtils';
import { getWorkflowCatalogItem } from './workflowCatalog';

export type SavedDraft = { route: string; timestamp: number; stepName: string; href: string };
export type CaseWorkflow = IWorkflowDto & Partial<Record<`step${number}Output`, unknown>> & {
  isMemoApproved?: boolean;
  latestContentSavedAt?: string | null;
  lastSavedAt?: string | null;
};

const completedWorkflowStatuses = new Set<string | number>([1, 'Completed']);
const abandonedWorkflowStatuses = new Set<string | number>([2, 3, 'Abandoned']);

export function isCompletedCaseWorkflow(route: string, workflow: CaseWorkflow) {
  return route === 'defense-memo' ? workflow.isMemoApproved === true : completedWorkflowStatuses.has(workflow.status);
}

export function isClosedCaseWorkflow(route: string, workflow: CaseWorkflow) {
  return isCompletedCaseWorkflow(route, workflow) || (route !== 'defense-memo' && abandonedWorkflowStatuses.has(workflow.status));
}

function defenseDraftStep(workflow: CaseWorkflow) {
  if (workflow.step5Output) return 4;
  if (workflow.step4Output) return 3;
  if (workflow.step3Output || workflow.step2Output) return 2;
  if (workflow.step1Output) return 1;
  return null;
}

export function describeSavedDraft(route: string, workflow: CaseWorkflow): SavedDraft | undefined {
  const catalog = getWorkflowCatalogItem(route);
  if (!catalog) return;
  const isDefense = route === 'defense-memo';
  const step = isDefense
    ? defenseDraftStep(workflow)
    : Math.max(0, Math.min(workflow.currentAccessibleStep ?? workflow.currentStep ?? 0, catalog.totalSteps - 1));
  if (step === null || (!isDefense && !workflow.id)) return;
  return {
    route,
    timestamp: Date.parse(workflow.latestContentSavedAt ?? workflow.lastSavedAt ?? workflow.updatedAt ?? workflow.createdAt ?? '') || 0,
    stepName: catalog.stepLabels[step] ?? 'مراجعة الوقائع',
    href: buildWorkflowHref(route, workflow.id ?? null, workflow.caseId),
  };
}

export function chooseCaseDraft(recent: RecentWorkflow | null, latest?: SavedDraft, closedRoutes: string[] = []): SavedDraft | undefined {
  if (!recent || closedRoutes.includes(recent.route)) return latest;
  const timestamp = Date.parse(recent.savedAt ?? '') || 0;
  if (latest && timestamp <= latest.timestamp) return latest;
  return { route: recent.route, stepName: recent.stepName, href: resumePath(recent), timestamp };
}
