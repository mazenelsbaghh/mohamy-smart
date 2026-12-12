// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let mockSingleCase: { id: string; facts?: string } | null = null;

vi.mock('../reduxHooks', () => ({
  useAppSelector: (selector: (s: unknown) => unknown) => selector({
    cases: { singleCase: mockSingleCase },
  }),
}));

describe('useWorkflowFacts', () => {
  beforeEach(() => {
    localStorage.clear();
    mockSingleCase = {
      id: 'case-1',
      facts: '1- وقع العقد بتاريخ 2022/12/21 بين الطرفين وتضمن بيع حصة عقارية ثابتة.\n\n2- سدد المدعي جزءا من الثمن ولم يتم نقل الملكية حتى الآن.',
    };
  });

  it('selects all case facts for a fresh workflow run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');

    const { result } = renderHook(() =>
      useWorkflowFacts({
        workflowPrefix: 'preparingStatementOfClaims',
        caseId: 'case-1',
        runId: 'run-1',
      }),
    );

    await waitFor(() => expect(result.current.selectedFacts).toHaveLength(2));
    expect(result.current.caseFacts).toEqual(result.current.selectedFacts);
  });

  it('keeps the case order when an earlier fact is selected again', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result } = renderHook(() => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId: 'case-1', runId: 'run-1',
    }));
    await waitFor(() => expect(result.current.caseFacts).toHaveLength(2));
    const [first, second] = result.current.caseFacts;

    act(() => result.current.setSelectedFacts([second]));
    act(() => result.current.setSelectedFacts(selected => [...selected, first]));

    expect(result.current.selectedFacts).toEqual([first, second]);
  });

  it('resetForNewRun reselects the current case facts instead of leaving selection empty', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');

    const { result } = renderHook(() =>
      useWorkflowFacts({
        workflowPrefix: 'preparingStatementOfClaims',
        caseId: 'case-1',
        runId: 'run-old',
      }),
    );

    await waitFor(() => expect(result.current.selectedFacts).toHaveLength(2));

    act(() => {
      result.current.setSelectedFacts([]);
      result.current.resetForNewRun('run-new');
    });

    expect(result.current.selectedFacts).toHaveLength(2);
    expect(localStorage.getItem('preparingStatementOfClaims_selected_facts_case-1_run-new')).toContain('وقع العقد');
  });

  it('keeps an empty selection after the case reloads and includes a newly added fact once', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result, rerender } = renderHook(() => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId: 'case-1', runId: 'run-1',
    }));
    const savedCase = mockSingleCase!;
    act(() => result.current.setSelectedFacts([]));

    mockSingleCase = null;
    rerender();
    mockSingleCase = savedCase;
    rerender();
    expect(result.current.selectedFacts).toEqual([]);

    const newFact = 'وصل الإنذار.';
    mockSingleCase = { ...savedCase, facts: `${savedCase.facts}\n\n${newFact}\n\n${newFact}` };
    rerender();
    expect(result.current.selectedFacts).toEqual([newFact]);
  });

  it('waits for the matching case and restores the selection for each run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result, rerender } = renderHook(({ caseId, runId }) => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId, runId,
    }), { initialProps: { caseId: 'case-1', runId: 'run-1' } });
    const [first, second] = result.current.caseFacts;
    act(() => result.current.setSelectedFacts([second]));

    rerender({ caseId: 'case-2', runId: 'run-2' });
    expect(result.current.caseFacts).toEqual([]);
    expect(localStorage.getItem('defenseMemo_known_facts_case-2_run-2')).toBeNull();

    rerender({ caseId: 'case-1', runId: 'run-3' });
    expect(result.current.selectedFacts).toEqual([first, second]);
    rerender({ caseId: 'case-1', runId: 'run-1' });
    expect(result.current.selectedFacts).toEqual([second]);
  });

  it('keeps exclusions made before the first run ID arrives when the draft is reopened', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const options = { workflowPrefix: 'appealBrief', caseId: 'case-1' };
    const draft = renderHook(({ runId }: { runId?: string }) => useWorkflowFacts({
      ...options, runId,
    }), { initialProps: {} });
    const [, selected] = draft.result.current.caseFacts;
    act(() => draft.result.current.setSelectedFacts([selected]));

    draft.rerender({ runId: 'run-first' });
    expect(draft.result.current.selectedFacts).toEqual([selected]);
    draft.unmount();

    const reopened = renderHook(() => useWorkflowFacts({ ...options, runId: 'run-first' }));
    expect(reopened.result.current.selectedFacts).toEqual([selected]);
  });
});
