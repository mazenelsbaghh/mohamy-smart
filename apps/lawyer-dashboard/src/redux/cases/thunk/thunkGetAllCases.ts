import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { axiosErrorHandler } from"@mohamy/shared-api";
import { normalizeCaseSearchQueryForApi } from"../../../pages/cases/caseSearch";

type TParams = {
 pageNumber: number;
 pageSize?: number;
 lawyerId: string | undefined;
 isActive?: boolean;
 searchQuery?: string;
 status?: number;
}


const thunkGetAllCases = createAsyncThunk('cases/thunkGetAllCases', async ({ pageNumber, pageSize = 10, lawyerId, isActive = true, searchQuery ='', status }: TParams, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const normalizedSearchQuery = normalizeCaseSearchQueryForApi(searchQuery);

 const res = await api.get('/Case', {
 signal: thunkAPI.signal,
 params: {
 pageNumber,
 pageSize,
 lawyerId,
 isActive,
 status,
 ...(normalizedSearchQuery ? { searchQuery: normalizedSearchQuery } : {}),
 }
 });
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkGetAllCases;
