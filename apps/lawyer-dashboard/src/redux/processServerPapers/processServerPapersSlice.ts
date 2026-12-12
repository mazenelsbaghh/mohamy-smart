import { createAsyncThunk, createSlice } from'@reduxjs/toolkit';
import api from'../../APIs/api';
import type { TLoading } from'../../types/types';
import { axiosErrorHandler } from"@mohamy/shared-api";

export type ProcessServerPaperType = 1 | 2 | 3 | 4 | 99;
export type ProcessServerPaperStatus = 1 | 2 | 3 | 4;

export const PSP_TYPE_LABELS: Record<ProcessServerPaperType, string> = {
 1:'إعلان',
 2:'إنذار',
 3:'تنفيذ',
 4:'تكليف بالحضور',
 99:'أخرى',
};

export const PSP_STATUS_LABELS: Record<ProcessServerPaperStatus, string> = {
 1:'قيد التجهيز',
 2:'قيد التنفيذ',
 3:'تم الإعلان',
 4:'معاد',
};

export type TProcessServerPaper = {
  id: string;
  lawyerId: string;
  clientId?: string | null;
  clientName?: string | null;
  caseId?: string | null;
  caseTitle?: string | null;
  paperType: ProcessServerPaperType;
  otherPaperType?: string | null;
  customPaperTypeTitle?: string | null;
  targetName: string;
  processServerName?: string | null;
  deliveryNumber?: string | null;
  status: ProcessServerPaperStatus;
  notes?: string | null;
  attachmentUrl?: string | null;
  servedDate?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  client?: { id: string; name: string } | null;
  case?: { id: string; title: string; number?: string } | null;
};

export type TPSPFilters = {
 status?: ProcessServerPaperStatus;
 type?: ProcessServerPaperType;
 clientId?: string;
 caseId?: string;
 search?: string;
};

export type TCreatePSPPayload = {
  clientId?: string | null;
  caseId?: string | null;
  paperType: ProcessServerPaperType;
  otherPaperType?: string | null;
  customPaperTypeTitle?: string | null;
  targetName: string;
  processServerName?: string | null;
  deliveryNumber?: string | null;
  status?: ProcessServerPaperStatus;
  notes?: string;
  servedDate?: string | null;
};

type PaperResponse<T> = T | { data: T };
const paperTypes = { Announcement: 1, Warning: 2, Execution: 3, Summons: 4, Other: 99 } as const;
const paperStatuses = { Pending: 1, InProgress: 2, Served: 3, Failed: 4 } as const;
type PaperWire = Omit<TProcessServerPaper, 'paperType' | 'status'> & {
 paperType: ProcessServerPaperType | keyof typeof paperTypes;
 status: ProcessServerPaperStatus | keyof typeof paperStatuses;
};

function paperData<T>(payload: PaperResponse<T>): T {
 return payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
}

function normalizePaper(paper: PaperWire): TProcessServerPaper {
 return {
  ...paper,
  paperType: typeof paper.paperType === 'number' ? paper.paperType : paperTypes[paper.paperType],
  status: typeof paper.status === 'number' ? paper.status : paperStatuses[paper.status],
 };
}

export const thunkGetPapers = createAsyncThunk('processServerPapers/getAll',
 async (filters: TPSPFilters | undefined, thunkAPI) => {
 try {
 const response = await api.get<PaperResponse<PaperWire[]>>('/ProcessServerPaper', { params: filters, signal: thunkAPI.signal });
 return paperData(response.data).map(normalizePaper);
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkCreatePaper = createAsyncThunk('processServerPapers/create',
 async (payload: TCreatePSPPayload, thunkAPI) => {
 try {
 const response = await api.post<PaperResponse<PaperWire>>('/ProcessServerPaper', payload);
 return normalizePaper(paperData(response.data));
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkUpdatePaper = createAsyncThunk('processServerPapers/update',
 async ({ id, payload }: { id: string; payload: TCreatePSPPayload }, thunkAPI) => {
 try {
 const response = await api.put<PaperResponse<PaperWire>>(`/ProcessServerPaper/${id}`, payload);
 return normalizePaper(paperData(response.data));
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkDeletePaper = createAsyncThunk('processServerPapers/delete',
 async ({ id }: { id: string }, thunkAPI) => {
 try {
 await api.delete(`/ProcessServerPaper/${id}`);
 return id;
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkUploadPaperAttachment = createAsyncThunk('processServerPapers/uploadAttachment',
 async ({ id, file }: { id: string; file: File }, thunkAPI) => {
 try {
 const formData = new FormData();
 formData.append('file', file);
 const response = await api.post<PaperResponse<PaperWire>>(`/ProcessServerPaper/${id}/attachment`, formData, {
 headers: {'Content-Type':'multipart/form-data' },
 });
 return normalizePaper(paperData(response.data));
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
 }
);

type TState = {
 items: TProcessServerPaper[];
 loading: TLoading;
 mutationLoading: TLoading;
 error: string | null;
 listRequestId?: string;
};

const initialState: TState = {
 items: [],
 loading:'idle',
 mutationLoading:'idle',
 error: null,
};

const processServerPapersSlice = createSlice({
 name:'processServerPapers',
 initialState,
 reducers: {},
 extraReducers: (builder) => {
 const replaceItem = (state: TState, payload: TProcessServerPaper) => {
 const idx = state.items.findIndex((paper) => paper.id === payload.id);
 if (idx !== -1) {
 state.items[idx] = payload;
 return;
 }
 state.items.unshift(payload);
 };

 builder
 .addCase(thunkGetPapers.pending, (state, action) => {
 state.loading ='pending';
 state.error = null;
 state.listRequestId = action.meta.requestId;
 })
 .addCase(thunkGetPapers.fulfilled, (state, action) => {
 if (state.listRequestId !== action.meta.requestId) return;
 state.loading ='succeeded';
 state.items = action.payload;
 })
 .addCase(thunkGetPapers.rejected, (state, action) => {
 if (state.listRequestId !== action.meta.requestId || action.meta.aborted) return;
 state.loading ='failed';
 state.error = action.payload as string;
 })
 .addCase(thunkCreatePaper.pending, (state) => {
 state.mutationLoading ='pending';
 })
 .addCase(thunkCreatePaper.fulfilled, (state, action) => {
 state.mutationLoading ='succeeded';
 state.items.unshift(action.payload);
 })
 .addCase(thunkCreatePaper.rejected, (state, action) => {
 state.mutationLoading ='failed';
 state.error = action.payload as string;
 })
 .addCase(thunkUpdatePaper.pending, (state) => {
 state.mutationLoading ='pending';
 })
 .addCase(thunkUpdatePaper.fulfilled, (state, action) => {
 state.mutationLoading ='succeeded';
 replaceItem(state, action.payload);
 })
 .addCase(thunkUpdatePaper.rejected, (state, action) => {
 state.mutationLoading ='failed';
 state.error = action.payload as string;
 })
 .addCase(thunkUploadPaperAttachment.pending, (state) => {
 state.mutationLoading ='pending';
 })
 .addCase(thunkUploadPaperAttachment.fulfilled, (state, action) => {
 state.mutationLoading ='succeeded';
 replaceItem(state, action.payload);
 })
 .addCase(thunkUploadPaperAttachment.rejected, (state, action) => {
 state.mutationLoading ='failed';
 state.error = action.payload as string;
 })
 .addCase(thunkDeletePaper.pending, (state) => {
 state.mutationLoading ='pending';
 })
 .addCase(thunkDeletePaper.fulfilled, (state, action) => {
 state.mutationLoading ='succeeded';
 state.items = state.items.filter((paper) => paper.id !== action.payload);
 })
 .addCase(thunkDeletePaper.rejected, (state, action) => {
 state.mutationLoading ='failed';
 state.error = action.payload as string;
 });
 },
});

export default processServerPapersSlice.reducer;
