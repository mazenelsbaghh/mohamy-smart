// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import type { PropsWithChildren } from 'react';
import cases, { clearSingleCase, setSingleCase, type TCase } from '../../redux/cases/casesSlice';

import auth from '../../redux/auth/authSlice';
import thunkAuthMe from '../../redux/auth/thunk/thunkAuthMe';
import thunkGetSingleCase from '../../redux/cases/thunk/thunkGetSingleCase';
import api from '../../APIs/api';

const createStore = () => configureStore({ reducer: { cases, auth } });
const signIn = (userId: string) => ({ type: thunkAuthMe.fulfilled.type, payload: { userId } });
let store: ReturnType<typeof createStore>;
let caseRecord: TCase | null;
const wrapper = ({ children }: PropsWithChildren) => <Provider store={store}>{children}</Provider>;

describe('useWorkflowFacts', () => {
  beforeEach(() => {
    localStorage.clear();
    store = createStore();
    store.dispatch(signIn('owner-1'));
    caseRecord = {
      title:'ملف', number:'1', caseTypeId:1, caseTypeName:'', court:'', clientName:'', apponentName:'',
      defendingParty:'', description:'', legalClaims:'', status:1, clientId:'c', creationDate:'',
      id: 'case-1',
      facts: '1- وقع العقد بتاريخ 2022/12/21 بين الطرفين وتضمن بيع حصة عقارية ثابتة.\n\n2- سدد المدعي جزءا من الثمن ولم يتم نقل الملكية حتى الآن.',
    };
    store.dispatch(setSingleCase(caseRecord));
  });

  it('keeps clarifications scoped to the reviewed selection without editing the case', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const useExecFacts = () => useWorkflowFacts({ workflowPrefix:'exec', caseId:'case-1', runId:'run-1' });
    const first = renderHook(useExecFacts, { wrapper });
    const [fact, excluded] = first.result.current.caseFacts;
    const note = 'توضيحات إضافية من المحامي:\nتوجد إشكالات معلقة.';
    act(() => first.result.current.setSelectedFacts([fact, note]));
    expect(store.getState().cases.singleCase?.facts).toBe(caseRecord?.facts);
    expect(first.result.current.caseFacts).toEqual([fact, excluded]);
    first.unmount();
    const { result } = renderHook(useExecFacts, { wrapper });
    expect(result.current.selectedFacts).toEqual([fact, note]);
    act(() => result.current.setSelectedFacts(previous => [...previous, excluded]));
    expect(result.current.selectedFacts).toEqual([fact, excluded]);
  });

  it('selects all case facts for a fresh workflow run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');

    const { result } = renderHook(() =>
      useWorkflowFacts({
        workflowPrefix: 'preparingStatementOfClaims',
        caseId: 'case-1',
        runId: 'run-1',
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.selectedFacts).toHaveLength(2));
    expect(result.current.caseFacts).toEqual(result.current.selectedFacts);
  });

  it('keeps the case order when an earlier fact is selected again', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result } = renderHook(() => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId: 'case-1', runId: 'run-1',
    }), { wrapper });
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
      { wrapper },
    );

    await waitFor(() => expect(result.current.selectedFacts).toHaveLength(2));

    act(() => {
      result.current.setSelectedFacts([]);
      result.current.resetForNewRun('run-new');
    });

    expect(result.current.selectedFacts).toHaveLength(2);
    expect(localStorage.getItem('owner-1:preparingStatementOfClaims_selected_facts_case-1_run-new')).toContain('وقع العقد');
  });

  it('keeps an empty selection after the case reloads and includes a newly added fact once', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result } = renderHook(() => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId: 'case-1', runId: 'run-1',
    }), { wrapper });
    const savedCase = caseRecord!;
    act(() => result.current.setSelectedFacts([]));

    act(() => { store.dispatch(clearSingleCase()); });
    act(() => { store.dispatch(setSingleCase(savedCase)); });
    expect(result.current.selectedFacts).toEqual([]);

    const newFact = 'وصل الإنذار.';
    caseRecord = { ...savedCase, facts: `${savedCase.facts}\n\n${newFact}\n\n${newFact}` };
    act(() => { store.dispatch(setSingleCase(caseRecord!)); });
    expect(result.current.selectedFacts).toEqual([newFact]);
  });

  it('hides the previous selection on the first render of a different run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const renders: string[][] = [];
    const { rerender } = renderHook(({ runId }) => {
      const state = useWorkflowFacts({ workflowPrefix: 'defenseMemo', caseId: 'case-1', runId });
      if (runId === 'b') renders.push(state.selectedFacts);
    }, { wrapper, initialProps: { runId: 'a' } });
    localStorage.setItem('owner-1:defenseMemo_selected_facts_case-1_b', '[]');
    rerender({ runId: 'b' });
    expect(renders[0]).toEqual([]);
    expect(renders.every(selection => selection.length === 0)).toBe(true);
  });

  it('preserves exclusions in memory when browser storage is full', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    try {
      const { result } = renderHook(() => useWorkflowFacts({
        workflowPrefix: 'defenseMemo', caseId: 'case-1', runId: 'run-1',
      }), { wrapper });
      act(() => result.current.setSelectedFacts([]));
      caseRecord = { ...caseRecord!, facts: caseRecord!.facts + '\n\nوصل الإنذار.' };
      act(() => { store.dispatch(setSingleCase(caseRecord!)); });
      expect(result.current.selectedFacts).toEqual(['وصل الإنذار.']);
    } finally {
      write.mockRestore();
    }
  });

  it('waits for the matching case and restores the selection for each run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result, rerender } = renderHook(({ caseId, runId }) => useWorkflowFacts({
      workflowPrefix: 'defenseMemo', caseId, runId,
    }), { wrapper, initialProps: { caseId: 'case-1', runId: 'run-1' } });
    const [first, second] = result.current.caseFacts;
    act(() => result.current.setSelectedFacts([second]));

    rerender({ caseId: 'case-2', runId: 'run-2' });
    expect(result.current.caseFacts).toEqual([]);
    expect(localStorage.getItem('owner-1:defenseMemo_known_facts_case-2_run-2')).toBeNull();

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
    }), { wrapper, initialProps: {} });
    const [, selected] = draft.result.current.caseFacts;
    act(() => draft.result.current.setSelectedFacts([selected]));

    draft.rerender({ runId: 'run-first' });
    expect(draft.result.current.selectedFacts).toEqual([selected]);
    draft.unmount();

    const reopened = renderHook(() => useWorkflowFacts({ ...options, runId: 'run-first' }), { wrapper });
    expect(reopened.result.current.selectedFacts).toEqual([selected]);
  });

  it('keeps selections separate when another account opens the same case and run', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    const { result } = renderHook(() => useWorkflowFacts({
      workflowPrefix:'defenseMemo', caseId:'case-1', runId:'r',
    }), { wrapper });
    act(() => result.current.setSelectedFacts([]));
    act(() => { store.dispatch(signIn('owner-2')); });
    expect(result.current.selectedFacts).toHaveLength(2);
    act(() => { store.dispatch(signIn('owner-1')); });
    expect(result.current.selectedFacts).toEqual([]);
  });

  it('ignores a late case response after switching files', async () => {
    const { useWorkflowFacts } = await import('../useWorkflowFacts');
    let finish!: (response: {data:{data:TCase}}) => void;
    const previous = new Promise<{data:{data:TCase}}>(resolve => { finish = resolve; });
    const get = vi.spyOn(api, 'get').mockReturnValueOnce(previous)
      .mockResolvedValueOnce({data:{data:{...caseRecord, id:'case-2', facts:'تم التسليم.'}}});
    try {
      const { result } = renderHook(() => useWorkflowFacts({
        workflowPrefix:'defenseMemo', caseId:'case-2', runId:'r',
      }), { wrapper });
      await act(async () => {
        const first = store.dispatch(thunkGetSingleCase({id:'case-1'}));
        await store.dispatch(thunkGetSingleCase({id:'case-2'}));
        finish({data:{data:caseRecord!}});
        await first;
      });
      expect(store.getState().cases.singleCase?.id).toBe('case-2');
      expect(result.current.selectedFacts).toEqual(['تم التسليم.']);
    } finally { get.mockRestore(); }
  });
});
