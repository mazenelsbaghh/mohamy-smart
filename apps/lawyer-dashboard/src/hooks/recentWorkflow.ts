import { getWorkflowCatalogItem } from '../pages/cases/subPagesCases/analysis/workflowCatalog';

export interface RecentWorkflow {
  caseId: string;
  caseName: string;
  caseNumber?: string;
  route: string;
  runId: string;
  step: number;
  stepName: string;
  savedAt?: string;
}

const key = (userId: string) => 'lawyer:recent-workflow:' + userId;

export function readRecentWorkflow(userId?: string, caseId?: string): RecentWorkflow | null {
  if (!userId) return null;
  try {
    const stored = caseId && localStorage.getItem(key(userId) + ':' + caseId);
    const item = JSON.parse(stored || localStorage.getItem(key(userId)) || 'null');
    if (!item || typeof item.caseId !== 'string' || typeof item.caseName !== 'string' ||
        (caseId !== undefined && item.caseId !== caseId) || typeof item.runId !== 'string' || typeof item.stepName !== 'string' ||
        !Number.isInteger(item.step) || item.step < 0 || !getWorkflowCatalogItem(item.route)) return null;
    return { ...item, caseNumber: typeof item.caseNumber === 'string' ? item.caseNumber : undefined };
  } catch { return null; }
}

export function rememberWorkflow(userId: string, item: RecentWorkflow) {
  try {
    const value = JSON.stringify(item);
    localStorage.setItem(key(userId), value);
    localStorage.setItem(key(userId) + ':' + item.caseId, value);
  } catch { /* Browser storage is optional. */ }
}

const savedTime = (draft: RecentWorkflow) => Date.parse(draft.savedAt ?? '') || 0;

export function forgetCompletedWorkflow(
  userId: string,
  workflow: Pick<RecentWorkflow, 'caseId' | 'route' | 'runId'>,
  completedAt: string,
) {
  const cutoff = Date.parse(completedAt);
  if (!Number.isFinite(cutoff)) return;

  const matches = (draft: RecentWorkflow | null) => draft?.caseId === workflow.caseId &&
    draft.route === workflow.route && draft.runId === workflow.runId && savedTime(draft) <= cutoff;

  try {
    const storeKey = key(userId);
    const casePrefix = storeKey + ':';
    if (matches(readRecentWorkflow(userId, workflow.caseId))) {
      localStorage.removeItem(casePrefix + workflow.caseId);
    }
    if (!matches(readRecentWorkflow(userId))) return;
    localStorage.removeItem(storeKey);

    let nextDraft: RecentWorkflow | null = null;
    for (let index = 0; index < localStorage.length; index++) {
      const caseKey = localStorage.key(index);
      if (!caseKey?.startsWith(casePrefix)) continue;
      const draft = readRecentWorkflow(userId, caseKey.slice(casePrefix.length));
      if (draft && (!nextDraft || savedTime(draft) > savedTime(nextDraft))) nextDraft = draft;
    }
    if (nextDraft) localStorage.setItem(storeKey, JSON.stringify(nextDraft));
  } catch { /* Browser storage is optional. */ }
}

export function resumePath(item: RecentWorkflow) {
  const query = new URLSearchParams({ resumeRun: item.runId, resumeStep: String(item.step) });
  return '/cases/' + encodeURIComponent(item.caseId) + '/document-selection/' + item.route + '?' + query;
}

export function recentWorkflows(userId?: string) {
  if (!userId) return [];
  const prefix = key(userId) + ':';
  const byCase = new Map<string, RecentWorkflow>();
  const latest = readRecentWorkflow(userId);
  if (latest) byCase.set(latest.caseId, latest);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const name = localStorage.key(i);
      if (!name?.startsWith(prefix)) continue;
      const draft = readRecentWorkflow(userId, name.slice(prefix.length));
      if (draft) byCase.set(draft.caseId, draft);
    }
  } catch { /* Return only the accessible drafts. */ }
  return [...byCase.values()].sort((a, b) => savedTime(b) - savedTime(a));
}
