import { createSlice } from"@reduxjs/toolkit";
import fetchSubscriptionsReport from"./thunk/fetchSubscriptionsReport";
import fetchSubscriptionDetail from"./thunk/fetchSubscriptionDetail";
import { showErrorToast } from"../../utils/toastHelpers";
import type { TLawyerSubscription } from"./thunk/fetchSubscriptionsReport";
import type { TSubscriptionDetail } from"./thunk/fetchSubscriptionDetail";

type TSubscriptionsState = {
 records: TLawyerSubscription[];
 recordsRequest?: string;
 detailRequest?: string;
 detailError?: string;
 selectedDetail: TSubscriptionDetail | null;
 isLoading: boolean;
 isLoadingDetail: boolean;
 error: string | null;
};

const initialState: TSubscriptionsState = {
 records: [],
 selectedDetail: null,
 isLoading: false,
 isLoadingDetail: false,
 error: null,
};

const subscriptionsSlice = createSlice({
 name:"subscriptions",
 initialState,
 reducers: {},
 extraReducers: (builder) => {
 builder
 .addCase(fetchSubscriptionsReport.pending, (state, action) => {
 state.recordsRequest = action.meta.requestId;
 state.records = [];
 state.error = null;
 state.isLoading = true;
 })
 .addCase(fetchSubscriptionsReport.fulfilled, (state, action) => {
 if (state.recordsRequest !== action.meta.requestId) return;
 state.isLoading = false;
 state.records = action.payload;
 })
 .addCase(fetchSubscriptionsReport.rejected, (state, action) => {
 if (state.recordsRequest !== action.meta.requestId) return;
 state.isLoading = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 })
 .addCase(fetchSubscriptionDetail.pending, (state, action) => {
 state.detailRequest = action.meta.requestId;
 state.selectedDetail = null;
 state.isLoadingDetail = true;
 state.detailError = undefined;
 })
 .addCase(fetchSubscriptionDetail.fulfilled, (state, action) => {
 if (state.detailRequest !== action.meta.requestId) return;
 state.isLoadingDetail = false;
 state.selectedDetail = action.payload;
 })
 .addCase(fetchSubscriptionDetail.rejected, (state, action) => {
 if (state.detailRequest !== action.meta.requestId) return;
 state.isLoadingDetail = false;
 if (typeof action.payload ==="string") {
 state.detailError = action.payload;
 showErrorToast(action.payload);
 }
 });
 },
});

export default subscriptionsSlice.reducer;
