import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { useAppSelector } from './reduxHooks';
import { parseCaseFacts } from '../components/analysisWorkflow/analysisFacts';

type UseWorkflowFactsOptions = {
  workflowPrefix: string;
  caseId: string | undefined;
  runId?: string | number | null;
};

type FactsScope = Pick<UseWorkflowFactsOptions, 'workflowPrefix' | 'caseId' | 'runId'>;

type FactsSelection = {
  scope: FactsScope;
  facts: string[];
  selected: string[];
};

const storageKey = (scope: FactsScope, kind: 'selected' | 'known') =>
  `${scope.workflowPrefix}_${kind}_facts_${scope.caseId}${scope.runId != null ? `_${scope.runId}` : ''}`;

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

function isSameWorkflow(scope: FactsScope, workflowPrefix: string, caseId: string | undefined) {
  return scope.workflowPrefix === workflowPrefix && scope.caseId === caseId;
}

const emptyFacts: string[] = [];

export function useWorkflowFacts({ workflowPrefix, caseId, runId }: UseWorkflowFactsOptions) {
  const { singleCase } = useAppSelector((state) => state.cases);
  const sourceFacts = singleCase && String(singleCase.id) === caseId ? singleCase.facts ?? '' : undefined;
  const lastScope = useRef<FactsScope>({ workflowPrefix, caseId, runId });
  const [selection, setSelection] = useState<FactsSelection | null>(null);

  useEffect(() => {
    const previousScope = lastScope.current;
    const retainedRunId = isSameWorkflow(previousScope, workflowPrefix, caseId) ? previousScope.runId : undefined;
    const scope = { workflowPrefix, caseId, runId: runId ?? retainedRunId };
    lastScope.current = scope;

    // Wait for the matching case so a transient empty response cannot erase a saved selection.
    if (!caseId || sourceFacts === undefined) return;

    const facts = [...new Set(parseCaseFacts(sourceFacts))];
    const storedFacts = readFacts(storageKey(scope, 'known'));
    const storedSelection = readFacts(storageKey(scope, 'selected'));

    setSelection(previous => {
      // A review can start while the server is still assigning the draft its run ID.
      const carryReview = previous && previous.scope.runId == null && scope.runId != null &&
        storedFacts === null && storedSelection === null && isSameWorkflow(previous.scope, workflowPrefix, caseId);
      const knownFacts = new Set(carryReview ? previous.facts : storedFacts ?? []);
      const savedSelection = new Set(carryReview ? previous.selected : storedSelection ?? []);
      const selected = facts.filter(fact => savedSelection.has(fact) || !knownFacts.has(fact));
      return { scope, facts, selected };
    });
  }, [caseId, runId, sourceFacts, workflowPrefix]);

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
      const selected = new Set(typeof action === 'function' ? action(previous.selected) : action);
      return { ...previous, selected: previous.facts.filter(fact => selected.has(fact)) };
    });
  }, []);

  const resetForNewRun = useCallback((newRunId: string | number) => {
    const scope = { workflowPrefix, caseId, runId: newRunId };
    lastScope.current = scope;
    if (!caseId || sourceFacts === undefined) return;

    const facts = [...new Set(parseCaseFacts(sourceFacts))];
    setSelection({ scope, facts, selected: facts });
  }, [caseId, sourceFacts, workflowPrefix]);

  const visibleSelection = selection && isSameWorkflow(selection.scope, workflowPrefix, caseId)
    ? selection
    : null;

  return {
    caseFacts: visibleSelection?.facts ?? emptyFacts,
    setCaseFacts,
    selectedFacts: visibleSelection?.selected ?? emptyFacts,
    setSelectedFacts,
    resetForNewRun,
  };
}
