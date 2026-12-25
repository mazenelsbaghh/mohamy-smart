import { forgetSelection } from './selectionQueue';
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { useAppSelector } from './reduxHooks';
import { FACT_CLARIFICATIONS_LABEL, parseCaseFacts } from '../components/analysisWorkflow/analysisFacts';

type UseWorkflowFactsOptions = {
  workflowPrefix: string;
  caseId: string | undefined;
  runId?: string | number | null;
};

type FactsScope = UseWorkflowFactsOptions & { owner?: string };

type FactsSelection = {
  scope: FactsScope;
  resetFromRunId?: FactsScope['runId'];
  facts: string[];
  selected: string[];
};

const storageKey = (scope: FactsScope, kind: 'selected' | 'known') =>
  `${scope.owner}:${scope.workflowPrefix}_${kind}_facts_${scope.caseId}${scope.runId != null ? `_${scope.runId}` : ''}`;

function readFacts(key: string): string[] | null {
  try {
    const raw = localStorage.getItem(key);
    const value: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : null;
  } catch {
    return null;
  }
}

function persistSelection({ scope, facts, selected }: FactsSelection) {
  try {
    localStorage.setItem(storageKey(scope, 'selected'), JSON.stringify(selected));
    localStorage.setItem(storageKey(scope, 'known'), JSON.stringify(facts));
  } catch {
    // Browser storage is optional. The active selection stays available in memory.
  }
}

function isSameWorkflow(scope: FactsScope, workflowPrefix: string, caseId: string | undefined, owner?: string) {
  return scope.owner === owner && scope.workflowPrefix === workflowPrefix && scope.caseId === caseId;
}

const emptyFacts: string[] = [];

export function useWorkflowFacts({ workflowPrefix, caseId, runId }: UseWorkflowFactsOptions) {
  const owner = useAppSelector(state => state.auth.user?.userId);
  const { singleCase } = useAppSelector((state) => state.cases);
  const sourceFacts = singleCase && String(singleCase.id) === caseId ? singleCase.facts ?? '' : undefined;
  const lastScope = useRef<FactsScope>({ owner, workflowPrefix, caseId, runId });
  const [selection, setSelection] = useState<FactsSelection | null>(null);

  useEffect(() => {
    const previousScope = lastScope.current;
    const retainedRunId = isSameWorkflow(previousScope, workflowPrefix, caseId, owner) ? previousScope.runId : undefined;
    const scope = { owner, workflowPrefix, caseId, runId: runId ?? retainedRunId };
    lastScope.current = scope;

    // Wait for the matching case so a transient empty response cannot erase a saved selection.
    if (!owner || !caseId || sourceFacts === undefined) return;

    const facts = [...new Set(parseCaseFacts(sourceFacts))];
    const storedFacts = readFacts(storageKey(scope, 'known'));
    const storedSelection = readFacts(storageKey(scope, 'selected'));

    setSelection(previous => {
      // A review can start while the server is still assigning the draft its run ID.
      const sameRun = String(previous?.scope.runId) === String(scope.runId);
      const assigningRun = previous?.scope.runId == null && storedFacts === null && storedSelection === null;
      const carryReview = previous && isSameWorkflow(previous.scope, workflowPrefix, caseId, owner)
        && (sameRun || assigningRun);
      const savedSelection = new Set(carryReview ? previous.selected : storedSelection ?? []);
      // A partial storage write must not bring explicitly excluded facts back.
      const knownFacts = new Set(carryReview ? previous.facts : storedFacts ?? (storedSelection ? facts : []));
      const selected = facts.filter(fact => savedSelection.has(fact) || !knownFacts.has(fact));
      const note = [...savedSelection].find(item => item.startsWith(FACT_CLARIFICATIONS_LABEL) && !facts.includes(item));
      const unchanged = note && selected.length === savedSelection.size - 1 && selected.every(item => savedSelection.has(item));
      return { scope, facts, selected: unchanged ? [...selected, note] : selected };
    });
  }, [caseId, runId, sourceFacts, workflowPrefix, owner]);

  useEffect(() => {
    if (selection) persistSelection(selection);
  }, [selection]);

  const setCaseFacts = useCallback((action: SetStateAction<string[]>) => {
    setSelection(previous => previous && {
      ...previous,
      facts: typeof action === 'function' ? action(previous.facts) : action,
    });
  }, []);

  const setSelectedFacts = useCallback((action: SetStateAction<string[]>) => {
    setSelection(previous => {
      if (!previous) return previous;
      const requested = typeof action === 'function' ? action(previous.selected.filter(item => previous.facts.includes(item))) : action;
      const selected = previous.facts.filter(fact => requested.includes(fact));
      const note = requested.find(item => item.startsWith(FACT_CLARIFICATIONS_LABEL) && !previous.facts.includes(item));
      return { ...previous, selected: note && selected.length ? [...selected, note] : selected };
    });
  }, []);

  const resetForNewRun = useCallback((newRunId: string | number) => {
    const scope = { owner, workflowPrefix, caseId, runId: newRunId };
    lastScope.current = scope;
    // The two case-based workflows reuse the case ID when starting a new version.
    if (owner && caseId && String(newRunId) === String(caseId)) {
      const route = workflowPrefix === 'statement' ? 'preparing-statement-of-claims' : workflowPrefix;
      forgetSelection('mohamy_clarify_facts_' + owner + '_' + newRunId + '_' + caseId + '_' + route);
      try { localStorage.removeItem('mohamy_clarify_facts_' + owner + '_' + newRunId + '_' + caseId + '_' + route); }
      catch { /* Storage is optional. */ }
    }
    if (!owner || !caseId || sourceFacts === undefined) return;

    const facts = [...new Set(parseCaseFacts(sourceFacts))];
    setSelection({ scope, facts, selected: facts, resetFromRunId: runId });
  }, [caseId, runId, sourceFacts, workflowPrefix, owner]);

  // Never expose the previous draft's selection while the next run is loading.
  const visibleSelection = selection && isSameWorkflow(selection.scope, workflowPrefix, caseId, owner)
    // An explicit reset takes effect immediately, before the new route arrives.
    && (runId == null || String(selection.scope.runId) === String(runId) || selection.resetFromRunId === runId)
    ? selection
    : null;

  return {
    factsReady: visibleSelection !== null,
    caseFacts: visibleSelection?.facts ?? emptyFacts,
    setCaseFacts,
    selectedFacts: visibleSelection?.selected ?? emptyFacts,
    setSelectedFacts,
    resetForNewRun,
  };
}
