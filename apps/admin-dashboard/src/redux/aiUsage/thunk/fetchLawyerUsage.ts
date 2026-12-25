import { createAsyncThunk } from"@reduxjs/toolkit";
import { axiosErrorHandler } from"@mohamy/shared-api";
import api from"../../../APIs/api";
import { ADMIN_ROUTES } from"../../../APIs/routes";
import type { LawyerUsage } from"../../../types";

type LawyerUsagePage = { data: LawyerUsage[]; totalPages: number; totalRecords: number };

const fetchLawyerUsage = createAsyncThunk('aiUsage/fetchLawyerUsage',
 async (params: { pageNumber: number; pageSize: number; from?: string; to?: string; search?: string }, thunkAPI) => {
   try {
     const res = await api.get<{ data: LawyerUsagePage }>(ADMIN_ROUTES.AI_USAGE.LAWYERS, {
       params, signal: thunkAPI.signal,
     });
     return res.data.data;
   } catch (error) {
     return thunkAPI.rejectWithValue(axiosErrorHandler(error));
   }
 }
);

export default fetchLawyerUsage;
