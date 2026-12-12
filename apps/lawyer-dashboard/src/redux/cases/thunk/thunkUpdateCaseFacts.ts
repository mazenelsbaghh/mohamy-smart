import { createAsyncThunk } from"@reduxjs/toolkit";
import { isAxiosError } from 'axios';
import api from"../../../APIs/api";
import { parseCaseFacts } from '../../../components/analysisWorkflow/analysisFacts';
import type { RootState } from"../../store";

type UpdateCaseFactsArgs = {
 caseId: string;
 facts: string;
 previousFacts: string[];
};

const thunkUpdateCaseFacts = createAsyncThunk<
 { caseId: string; facts: string; expectedFacts: string },
 UpdateCaseFactsArgs,
 { state: RootState; rejectValue: 'conflict' | 'error' }
>('cases/thunkUpdateCaseFacts',
 async ({ caseId, facts, previousFacts }: UpdateCaseFactsArgs, { rejectWithValue, getState, signal }) => {
 try {
 const singleCase = getState().cases.singleCase;
 if (!singleCase || String(singleCase.id) !== caseId) return rejectWithValue('conflict');
 const expectedFacts = singleCase.facts ?? '';
 const currentFacts = [...new Set(parseCaseFacts(expectedFacts))];
 if (currentFacts.length !== previousFacts.length || currentFacts.some((fact, index) => fact !== previousFacts[index])) {
   return rejectWithValue('conflict');
 }
 const response = await api.put<{ succeeded: boolean }>(
   `/Case/${caseId}/facts`, { facts, expectedFacts }, { signal }
 );
 if (!response.data.succeeded) return rejectWithValue('error');
 return { caseId, facts, expectedFacts };
 } catch (error) {
 return rejectWithValue(isAxiosError(error) && error.response?.status === 409 ? 'conflict' : 'error');
 }
 }
);

export default thunkUpdateCaseFacts;
