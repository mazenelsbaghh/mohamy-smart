import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { axiosErrorHandler } from"@mohamy/shared-api";

type CaseType = { id: number; title: string };
type CaseTypePage = { data: CaseType[]; totalPages: number };

const thunkGetAllCaseType = createAsyncThunk('clients/thunkGetAllCaseType', async (_, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const types: CaseType[] = [];
 let pageNumber = 1;
 let totalPages = 1;
 do {
   const res = await api.get<{ data: CaseTypePage | CaseType[] }>('/CaseType', {
     params: { pageNumber, pageSize: 100 }, signal: thunkAPI.signal,
   });
   const page = res.data.data;
   if (Array.isArray(page)) return page;
   types.push(...page.data);
   totalPages = page.totalPages;
   pageNumber++;
 } while (pageNumber <= totalPages);
 return types;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkGetAllCaseType;