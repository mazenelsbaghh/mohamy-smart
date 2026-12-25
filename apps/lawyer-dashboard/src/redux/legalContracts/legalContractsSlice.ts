import { createSlice, createAsyncThunk, type PayloadAction } from'@reduxjs/toolkit';
import api from'../../APIs/api';
import { API_ROUTES } from'../../APIs/routes';
import { axiosErrorHandler } from"@mohamy/shared-api";
import { isAxiosError } from 'axios';
import type {
 TCreateLegalContractRequest,
 TLegalContractDetails,
 TContractTypeOption,
 TLegalContract,
} from'../../types/types';

export interface PagedResponse<T> {
 data: T[];
 pageNumber: number;
 pageSize: number;
 totalRecords: number;
 totalPages: number;
}

export interface LegalContractsState {
 // Catalog
 contractTypes: TContractTypeOption[];
 isLoadingTypes: boolean;
 
 // List
 contracts: TLegalContract[];
 totalContracts: number;
 listRequestId?: string;
 isLoadingContracts: boolean;
 
 // Detail / Create
 detailRequest?: string;
 detailError?: string;
 currentContract: TLegalContractDetails | null;
 isGenerating: boolean;
 isFetchingDetail: boolean;
 
 // Errors
 error: string | null;
}

const initialState: LegalContractsState = {
 contractTypes: [],
 isLoadingTypes: false,
 contracts: [],
 totalContracts: 0,
 isLoadingContracts: false,
 currentContract: null,
 isGenerating: false,
 isFetchingDetail: false,
 error: null,
};

// Fetch available contract types
export const fetchContractTypes = createAsyncThunk('legalContracts/fetchTypes',
 async (_, { rejectWithValue }) => {
 try {
 const response = await api.get<{ succeeded: boolean; data: TContractTypeOption[]; message: string }>(API_ROUTES.GET_LEGAL_CONTRACT_TYPES);
 if (response.data.succeeded) {
 return response.data.data;
 }
 return rejectWithValue(response.data.message ||'فشل في جلب أنواع العقود');
 } catch (error: unknown) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const insufficientContractPoints = 'رصيد النقاط لا يكفي لصياغة العقد. تحتاج إلى نقطة واحدة متاحة، وبياناتك محفوظة كما هي.';

// Create and generate a new contract
export const createLegalContract = createAsyncThunk('legalContracts/create',
 async (request: TCreateLegalContractRequest, { rejectWithValue }) => {
 try {
 const response = await api.post<{ succeeded: boolean; data: TLegalContractDetails; message: string }>(API_ROUTES.CREATE_LEGAL_CONTRACT, request);
 if (response.data.succeeded) {
 return response.data.data;
 }
 return rejectWithValue(response.data.message ||'فشل في إنشاء العقد');
 } catch (error: unknown) {
 if (isAxiosError(error) && error.response?.status === 402) return rejectWithValue(insufficientContractPoints);
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

// Fetch paginated list of contracts
export const fetchLegalContracts = createAsyncThunk('legalContracts/fetchList',
 async ({ page = 1, pageSize = 10, searchQuery, status }: { page?: number; pageSize?: number; searchQuery?: string; status?: string }, { rejectWithValue, signal }) => {
 try {
 const includeFailedDrafts = status === 'DraftingRequested';
 const url = `${API_ROUTES.GET_LEGAL_CONTRACTS}?pageNumber=${page}&pageSize=${pageSize}&searchQuery=${encodeURIComponent(searchQuery || '')}&status=${encodeURIComponent(status || '')}&includeFailedDrafts=${includeFailedDrafts}`;
 const response = await api.get<{ succeeded: boolean; data: PagedResponse<TLegalContract>; message: string }>(url, { signal });
 if (response.data.succeeded) {
 return response.data.data;
 }
 return rejectWithValue(response.data.message ||'فشل في جلب قائمة العقود');
 } catch (error: unknown) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

// Fetch contract details
export const fetchContractDetails = createAsyncThunk('legalContracts/fetchDetails',
 async (contractId: string, { rejectWithValue, signal }) => {
 try {
 const response = await api.get<{ succeeded: boolean; data: TLegalContractDetails; message: string }>(API_ROUTES.GET_LEGAL_CONTRACT_DETAILS(contractId), { signal });
 if (response.data.succeeded) {
 return response.data.data;
 }
 return rejectWithValue(response.data.message ||'فشل في جلب تفاصيل العقد');
 } catch (error: unknown) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

const legalContractsSlice = createSlice({
 name:'legalContracts',
 initialState,
 reducers: {
 applyContractRevision: (state, action: PayloadAction<TLegalContractDetails>) => {
  if (state.currentContract?.contractId === action.payload.contractId) state.currentContract = action.payload;
 },

 clearCurrentContract: (state) => {
 state.detailRequest = undefined;
 state.detailError = undefined;
 state.isFetchingDetail = false;
 state.currentContract = null;
 },
 clearErrors: (state) => {
 state.error = null;
 }
 },
 extraReducers: (builder) => {
 // fetchContractTypes
 builder.addCase(fetchContractTypes.pending, (state) => {
 state.isLoadingTypes = true;
 state.error = null;
 });
 builder.addCase(fetchContractTypes.fulfilled, (state, action) => {
 state.isLoadingTypes = false;
 state.contractTypes = action.payload;
 });
 builder.addCase(fetchContractTypes.rejected, (state, action) => {
 state.isLoadingTypes = false;
 state.error = action.payload as string;
 });

 // createLegalContract
 builder.addCase(createLegalContract.pending, (state) => {
 state.isGenerating = true;
 state.error = null;
 });
 builder.addCase(createLegalContract.fulfilled, (state, action) => {
 state.isGenerating = false;
 const contract = action.payload;
 state.contracts = [{
   contractId: contract.contractId,
   contractType: contract.contractTypeName,
   clientName: contract.clientName,
   status: contract.status,
   createdAt: contract.createdAtUtc,
   lastUpdatedAt: null,
   detailAvailable: contract.status === 'Generated',
 }, ...state.contracts.filter(item => item.contractId !== contract.contractId)];
 });
 builder.addCase(createLegalContract.rejected, (state, action) => {
 state.isGenerating = false;
 state.error = action.payload as string;
 });

 // fetchLegalContracts
 builder.addCase(fetchLegalContracts.pending, (state, action) => {
 state.listRequestId = action.meta.requestId;
 state.isLoadingContracts = true;
 state.error = null;
 });
 builder.addCase(fetchLegalContracts.fulfilled, (state, action) => {
 if (state.listRequestId && state.listRequestId !== action.meta.requestId) return;
 state.isLoadingContracts = false;
 state.contracts = action.payload.data;
 state.totalContracts = action.payload.totalRecords;
 });
 builder.addCase(fetchLegalContracts.rejected, (state, action) => {
 if (state.listRequestId && state.listRequestId !== action.meta.requestId) return;
 state.isLoadingContracts = false;
 state.error = action.meta.aborted ? null : (action.payload as string) || 'تعذّر تحميل قائمة العقود.';
 });

 // fetchContractDetails
 builder.addCase(fetchContractDetails.pending, (state, action) => {
 state.detailRequest = action.meta.requestId;
 if (state.currentContract?.contractId !== action.meta.arg) state.currentContract = null;
 state.isFetchingDetail = true;
 state.detailError = undefined;
 });
 builder.addCase(fetchContractDetails.fulfilled, (state, action) => {
 if (state.detailRequest !== action.meta.requestId) return;
 state.isFetchingDetail = false;
 state.currentContract = action.payload;
 });
 builder.addCase(fetchContractDetails.rejected, (state, action) => {
 if (state.detailRequest !== action.meta.requestId) return;
 state.isFetchingDetail = false;
 state.detailError = action.meta.aborted ? undefined : (action.payload as string) || 'تعذّر تحميل العقد.';
 });
 },
});

export const { applyContractRevision, clearCurrentContract, clearErrors } = legalContractsSlice.actions;
export default legalContractsSlice.reducer;
