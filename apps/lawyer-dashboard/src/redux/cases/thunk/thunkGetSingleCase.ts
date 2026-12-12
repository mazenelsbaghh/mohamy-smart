import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { axiosErrorHandler } from"@mohamy/shared-api";

type CaseReadOptions = { id: string; keepCurrentOnFailure?: boolean };

const thunkGetSingleCase = createAsyncThunk('cases/thunkGetSingleCase', async ({ id }: CaseReadOptions, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const res = await api.get(`/Case/${id}`, { signal: thunkAPI.signal });
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkGetSingleCase;
