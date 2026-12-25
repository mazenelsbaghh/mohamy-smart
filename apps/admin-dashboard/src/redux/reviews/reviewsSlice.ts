import { createSlice } from"@reduxjs/toolkit";
import fetchReviews from"./thunk/fetchReviews";
import updateReviewStatus from"./thunk/updateReviewStatus";
import { showErrorToast, showSuccessToast } from"../../utils/toastHelpers";
import type { TReview } from"./thunk/fetchReviews";

type TReviewsState = {
 list: TReview[];
 requestId?: string;
 totalPages: number;
 totalRecords: number;
 revision: number;
 isLoading: boolean;
 error: string | null;
};

const initialState: TReviewsState = {
 list: [],
 totalPages: 0,
 totalRecords: 0,
 revision: 0,
 isLoading: false,
 error: null,
};

const reviewsSlice = createSlice({
 name:"reviews",
 initialState,
 reducers: {},
 extraReducers: (builder) => {
 builder
 .addCase(fetchReviews.pending, (state, action) => {
 state.requestId = action.meta.requestId;
 state.isLoading = true;
 state.error = null;
 })
 .addCase(fetchReviews.fulfilled, (state, action) => {
 if (action.meta.requestId !== state.requestId) return;
 state.totalPages = action.payload.totalPages;
 state.totalRecords = action.payload.totalRecords;
 state.isLoading = false;
 state.list = action.payload.data;
 })
 .addCase(fetchReviews.rejected, (state, action) => {
 if (action.meta.requestId !== state.requestId) return;
 state.isLoading = false;
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 })
 .addCase(updateReviewStatus.fulfilled, (state, action) => {
 state.revision++;
 const idx = state.list.findIndex((r) => r.id === action.payload.id);
 if (idx !== -1) {
 state.list[idx] = action.payload;
 }
 showSuccessToast(
 action.payload.status ==="Approved"
 ?"تم قبول التقييم"
 :"تم رفض التقييم"
 );
 })
 .addCase(updateReviewStatus.rejected, (state, action) => {
 if (typeof action.payload ==="string") {
 state.error = action.payload;
 showErrorToast(action.payload);
 }
 });
 },
});

export default reviewsSlice.reducer;
