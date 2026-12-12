import { describe, it, expect, vi, beforeEach } from'vitest';
import { configureStore } from'@reduxjs/toolkit';
import casesReducer from'../cases/casesSlice';

vi.mock('../cases/thunk/thunkGetAllCases', () => ({
 default: Object.assign(vi.fn(), {
 pending: { type:'cases/thunkGetAllCases/pending', meta: { requestId: 'case-list-request' } },
 fulfilled: { type:'cases/thunkGetAllCases/fulfilled' },
 rejected: { type:'cases/thunkGetAllCases/rejected' },
 }),
}));

vi.mock('../cases/thunk/thunkAddNewCase', () => ({
 default: Object.assign(vi.fn(), {
 pending: { type:'cases/thunkAddNewCase/pending' },
 fulfilled: { type:'cases/thunkAddNewCase/fulfilled' },
 rejected: { type:'cases/thunkAddNewCase/rejected' },
 }),
}));

vi.mock('../cases/thunk/thunkGetSingleCase', () => ({
 default: Object.assign(vi.fn(), {
 pending: { type:'cases/thunkGetSingleCase/pending' },
 fulfilled: { type:'cases/thunkGetSingleCase/fulfilled' },
 rejected: { type:'cases/thunkGetSingleCase/rejected' },
 }),
}));

vi.mock('@mohamy/shared-utils', async (importOriginal) => {
 const actual = await importOriginal<typeof import('@mohamy/shared-utils')>();
 return { ...actual, isString: (v: unknown) => typeof v ==='string' };
});

function makeStore() {
 return configureStore({
 reducer: { cases: casesReducer },
 });
}

describe('workflowThunks — thunkGetAllCases', () => {
 beforeEach(() => {
 vi.clearAllMocks();
 });

 it('sets loading pending and clears cases on pending', () => {
 const store = makeStore();
 store.dispatch({ type:'cases/thunkGetAllCases/pending', meta: { requestId: 'case-list-request' } });
 const state = store.getState().cases;
 expect(state.listLoading).toBe('pending');
 expect(state.listError).toBeNull();
 expect(state.cases).toEqual([]);
 });

 it('stores data in state on fulfilled', () => {
 const store = makeStore();
 const casesData = [
 {
 id: 1,
 title:'Case One',
 number:'C001',
 caseTypeId: 1,
 caseTypeName:'Civil',
 court:'Cairo',
 clientName:'Client A',
 apponentName:'Opponent A',
 defendingParty:'Defendant',
 description:'Test case',
 facts:'Facts here',
 legalClaims:'',
 status: 1,
 clientId:'cl1',
 creationDate:'2025-01-01',
 },
 ];
 const payload = {
 data: casesData,
 pageNumber: 1,
 totalPages: 1,
 totalRecords: 1,
 };
 store.dispatch({ type:'cases/thunkGetAllCases/fulfilled', payload });
 const state = store.getState().cases;
 expect(state.listLoading).toBe('succeeded');
 expect(state.cases).toEqual(casesData);
 expect(state.pageNumber).toBe(1);
 expect(state.totalPages).toBe(1);
 expect(state.totalRecords).toBe(1);
 });

 it('sets error state on rejected', () => {
 const store = makeStore();
 store.dispatch({ type:'cases/thunkGetAllCases/rejected', payload:'Server error', meta: { requestId: 'case-list-request', aborted: false } });
 const state = store.getState().cases;
 expect(state.listLoading).toBe('failed');
 expect(state.cases).toEqual([]);
 expect(state.listError).toBe('Server error');
 });

 it('handles fulfilled with empty cases', () => {
 const store = makeStore();
 store.dispatch({
 type:'cases/thunkGetAllCases/fulfilled',
 payload: { data: [], pageNumber: 1, totalPages: 0, totalRecords: 0 },
 });
 expect(store.getState().cases.cases).toEqual([]);
 expect(store.getState().cases.totalRecords).toBe(0);
 });

 it('keeps an open case available when navigation cancels a case list request', () => {
   const store = makeStore();
   const selectedCase = { id: 'open-case', title: 'قضية مفتوحة' };
   store.dispatch({ type: 'cases/thunkGetAllCases/pending', meta: { requestId: 'case-list-request' } });
   const detailMeta = { requestId: 'open-case-request', arg: { id: selectedCase.id } };
   store.dispatch({ type: 'cases/thunkGetSingleCase/pending', meta: detailMeta });
   store.dispatch({ type: 'cases/thunkGetSingleCase/fulfilled', payload: selectedCase, meta: detailMeta });
   store.dispatch({
     type: 'cases/thunkGetAllCases/rejected',
     meta: { requestId: 'case-list-request', aborted: true },
   });

   const state = store.getState().cases;
   expect(state.listLoading).toBe('idle');
   expect(state.loading).toBe('succeeded');
   expect(state.singleCase).toEqual(selectedCase);
 });

 it('keeps the current case when the request for a previously opened case finishes late', () => {
   const store = makeStore();
   const first = { id: 'first-case', title: 'القضية الأولى' };
   const current = { id: 'current-case', title: 'القضية الحالية' };
   const firstMeta = { requestId: 'first-request', arg: { id: first.id } };
   const currentMeta = { requestId: 'current-request', arg: { id: current.id } };

   store.dispatch({ type: 'cases/thunkGetSingleCase/pending', meta: firstMeta });
   store.dispatch({ type: 'cases/thunkGetSingleCase/pending', meta: currentMeta });
   store.dispatch({ type: 'cases/thunkGetSingleCase/fulfilled', payload: current, meta: currentMeta });
   store.dispatch({ type: 'cases/thunkGetSingleCase/fulfilled', payload: first, meta: firstMeta });

   expect(store.getState().cases.singleCase).toEqual(current);
 });
});
