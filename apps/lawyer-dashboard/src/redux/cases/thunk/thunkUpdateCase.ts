import { createAsyncThunk } from '@reduxjs/toolkit';
import { axiosErrorHandler } from '@mohamy/shared-api';
import api from '../../../APIs/api';
import type { TCase } from '../casesSlice';

type CaseDetailsChanges = {
  id: string;
  number: string;
  caseTypeIds: number[];
  court: string;
  clientName: string;
  apponentName: string;
  creationDate?: string;
};

type CaseDetailsResult = Required<Pick<TCase,
  'id' | 'number' | 'caseTypeIds' | 'caseTypeNames' | 'court' | 'clientName' | 'apponentName' | 'creationDate'
>>;

const thunkUpdateCase = createAsyncThunk('cases/thunkUpdateCase', async (
  { id, ...changes }: CaseDetailsChanges, { rejectWithValue, signal },
) => {
  try {
    const { data } = await api.patch<{ data: CaseDetailsResult }>(`/Case/${id}/details`, changes, { signal });
    const { caseTypeIds, caseTypeNames, ...details } = data.data;
    return { ...details, caseTypeIds, caseTypeNames, caseTypeId: caseTypeIds[0], caseTypeName: caseTypeNames[0] };
  } catch (error) {
    return rejectWithValue(axiosErrorHandler(error));
  }
});

export default thunkUpdateCase;
