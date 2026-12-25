import { createSlice } from"@reduxjs/toolkit";
import fetchAiUsageSummary from"./thunk/fetchAiUsageSummary";
import fetchModelUsage from"./thunk/fetchModelUsage";
import fetchLawyerUsage from"./thunk/fetchLawyerUsage";
import fetchLawyerUsageDetail from"./thunk/fetchLawyerUsageDetail";
import { showErrorToast } from"../../utils/toastHelpers";
import type { AiUsageState } from"../../types";

const initialState: AiUsageState = {
 summary: null,
 lawyers: [],
 lawyerDetail: null,
 modelUsage: [],
 isLoadingSummary: false,
 isLoadingModels: false,
 isLoadingLawyers: false,
 isLoadingLawyerDetail: false,
 error: null,
 dateFrom: null,
 dateTo: null,
 lawyerPages: 0,
 lawyerCount: 0,
 requests: {},
};

const aiUsageSlice = createSlice({
 name:"aiUsage",
 initialState,
 reducers: {
 setDateRange: (state, action) => {
 state.error = null;
 state.dateFrom = action.payload.from;
 state.dateTo = action.payload.to;
 },
 clearLawyerDetail: (state) => {
 delete state.requests.lawyerDetail;
 state.isLoadingLawyerDetail = false;
 state.lawyerDetail = null;
 },
 },
 extraReducers: (builder) => {
 builder
 .addCase(fetchAiUsageSummary.pending, (state, action) => {
 state.error = null;
 state.requests.summary = action.meta.requestId;
 state.summary = null;
 state.isLoadingSummary = true;
 })
 .addCase(fetchAiUsageSummary.fulfilled, (state, action) => {
 if (state.requests.summary !== action.meta.requestId) return;
 state.isLoadingSummary = false;
 state.summary = action.payload;
 })
 .addCase(fetchAiUsageSummary.rejected, (state, action) => {
 if (state.requests.summary !== action.meta.requestId) return;
 state.isLoadingSummary = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 })
 .addCase(fetchModelUsage.pending, (state, action) => {
 state.requests.modelUsage = action.meta.requestId;
 state.modelUsage = [];
 state.isLoadingModels = true;
 })
 .addCase(fetchModelUsage.fulfilled, (state, action) => {
 if (state.requests.modelUsage !== action.meta.requestId) return;
 state.isLoadingModels = false;
 state.modelUsage = action.payload;
 })
 .addCase(fetchModelUsage.rejected, (state, action) => {
 if (state.requests.modelUsage !== action.meta.requestId) return;
 state.isLoadingModels = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 })
 .addCase(fetchLawyerUsage.pending, (state, action) => {
 state.requests.lawyers = action.meta.requestId;
 state.lawyerCount = 0;
 state.lawyerPages = 0;
 state.lawyers = [];
 state.isLoadingLawyers = true;
 })
 .addCase(fetchLawyerUsage.fulfilled, (state, action) => {
 if (state.requests.lawyers !== action.meta.requestId) return;
 state.isLoadingLawyers = false;
 state.lawyers = action.payload.data;
 state.lawyerPages = action.payload.totalPages;
 state.lawyerCount = action.payload.totalRecords;
 })
 .addCase(fetchLawyerUsage.rejected, (state, action) => {
 if (state.requests.lawyers !== action.meta.requestId) return;
 state.isLoadingLawyers = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 })
 .addCase(fetchLawyerUsageDetail.pending, (state, action) => {
 state.requests.lawyerDetail = action.meta.requestId;
 state.lawyerDetail = null;
 state.isLoadingLawyerDetail = true;
 })
 .addCase(fetchLawyerUsageDetail.fulfilled, (state, action) => {
 if (state.requests.lawyerDetail !== action.meta.requestId) return;
 state.isLoadingLawyerDetail = false;
 state.lawyerDetail = action.payload;
 })
 .addCase(fetchLawyerUsageDetail.rejected, (state, action) => {
 if (state.requests.lawyerDetail !== action.meta.requestId) return;
 state.isLoadingLawyerDetail = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 });
 },
});

export const { setDateRange, clearLawyerDetail } = aiUsageSlice.actions;
export default aiUsageSlice.reducer;
