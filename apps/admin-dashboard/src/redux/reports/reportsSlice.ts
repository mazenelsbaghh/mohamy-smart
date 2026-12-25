import { createSlice } from"@reduxjs/toolkit";
import fetchLawyersReport from"./thunk/fetchLawyersReport";
import fetchSubscriptionsReport from"./thunk/fetchSubscriptionsReport";
import fetchRevenueReport from"./thunk/fetchRevenueReport";
import fetchAccountMessagingAudit from"./thunk/fetchAccountMessagingAudit";
import fetchLawyerCasesStats from"./thunk/fetchLawyerCasesStats";
import { showErrorToast } from"../../utils/toastHelpers";
import type { TLawyersReport } from"./thunk/fetchLawyersReport";
import type { TSubscriptionsReport } from"./thunk/fetchSubscriptionsReport";
import type { TRevenueReport } from"./thunk/fetchRevenueReport";
import type { TAccountMessagingAudit } from"./thunk/fetchAccountMessagingAudit";
import type { TPagedLawyerCasesStats } from"./thunk/fetchLawyerCasesStats";

type TReportsState = {
 lawyersReportRequest?: string;
 revenueReportRequest?: string;
 subscriptionsReportRequest?: string;
 lawyerCasesStatsRequest?: string;
 lawyersReport: TLawyersReport | null;
 subscriptionsReport: TSubscriptionsReport | null;
 revenueReport: TRevenueReport | null;
 monthlyReport?: TRevenueReport;
 monthlyRequest?: string;
 monthlyError?: boolean;
 accountMessagingAudit: TAccountMessagingAudit | null;
 lawyerCasesStats: TPagedLawyerCasesStats | null;
  revenueUpdatedAt?: string;
  revenuePeriod?: string;
  isLoadingLawyersReport: boolean;
 isLoadingSubscriptionsReport: boolean;
 isLoadingRevenueReport: boolean;
 isLoadingAccountMessaging: boolean;
 isLoadingLawyerCasesStats: boolean;
  errorLawyers: string | null;
  errorSubscriptions: string | null;
  errorRevenue: string | null;
  errorAccountMessaging: string | null;
  errorLawyerCasesStats: string | null;
  error: string | null;
};

const initialState: TReportsState = {
  lawyersReport: null,
  subscriptionsReport: null,
  revenueReport: null,
  accountMessagingAudit: null,
  lawyerCasesStats: null,
  isLoadingLawyersReport: false,
  isLoadingSubscriptionsReport: false,
  isLoadingRevenueReport: false,
  isLoadingAccountMessaging: false,
  isLoadingLawyerCasesStats: false,
  errorLawyers: null,
  errorSubscriptions: null,
  errorRevenue: null,
  errorAccountMessaging: null,
  errorLawyerCasesStats: null,
  error: null,
};

const reportsSlice = createSlice({
 name:"reports",
 initialState,
 reducers: {},
 extraReducers: (builder) => {
 builder
 .addCase(fetchLawyersReport.pending, (state, action) => {
 state.lawyersReportRequest = action.meta.requestId;
 state.errorLawyers = null;
 state.lawyersReport = null;
 state.isLoadingLawyersReport = true;
 })
 .addCase(fetchLawyersReport.fulfilled, (state, action) => {
 if (state.lawyersReportRequest !== action.meta.requestId) return;
  state.errorLawyers = null;
 state.isLoadingLawyersReport = false;
 state.lawyersReport = action.payload;
 })
  .addCase(fetchLawyersReport.rejected, (state, action) => {
 if (state.lawyersReportRequest !== action.meta.requestId) return;
  state.isLoadingLawyersReport = false;
  if (typeof action.payload ==="string") {
  state.errorLawyers = action.payload;
  state.error = action.payload;
  showErrorToast(action.payload);
  }
  })
 .addCase(fetchSubscriptionsReport.pending, (state, action) => {
 state.subscriptionsReportRequest = action.meta.requestId;
 state.errorSubscriptions = null;
 state.subscriptionsReport = null;
 state.isLoadingSubscriptionsReport = true;
 })
 .addCase(fetchSubscriptionsReport.fulfilled, (state, action) => {
 if (state.subscriptionsReportRequest !== action.meta.requestId) return;
 state.isLoadingSubscriptionsReport = false;
 state.subscriptionsReport = action.payload;
 })
  .addCase(fetchSubscriptionsReport.rejected, (state, action) => {
 if (state.subscriptionsReportRequest !== action.meta.requestId) return;
  state.isLoadingSubscriptionsReport = false;
  if (typeof action.payload ==="string") {
  state.errorSubscriptions = action.payload;
  state.error = action.payload;
  showErrorToast(action.payload);
  }
  })
 .addCase(fetchRevenueReport.pending, (state, action) => {
 if (action.meta.arg === 'Monthly') {
   state.monthlyRequest = action.meta.requestId;
   state.monthlyReport = undefined;
   state.monthlyError = false;
   return;
 }
 state.revenueReportRequest = action.meta.requestId;
 state.errorRevenue = null;
 state.revenueReport = null;
 state.isLoadingRevenueReport = true;
 })
 .addCase(fetchRevenueReport.fulfilled, (state, action) => {
 if (action.meta.arg === 'Monthly') {
   if (state.monthlyRequest === action.meta.requestId) state.monthlyReport = action.payload;
   return;
 }
 if (state.revenueReportRequest !== action.meta.requestId) return;
  state.errorRevenue = null;
 state.isLoadingRevenueReport = false;
 state.revenueReport = action.payload;
  state.revenuePeriod = action.meta.arg || "Weekly";
  state.revenueUpdatedAt = new Date().toISOString();
 })
  .addCase(fetchRevenueReport.rejected, (state, action) => {
 if (action.meta.arg === 'Monthly') {
   if (state.monthlyRequest === action.meta.requestId) state.monthlyError = true;
   return;
 }
 if (state.revenueReportRequest !== action.meta.requestId) return;
  state.isLoadingRevenueReport = false;
  if (typeof action.payload ==="string") {
  state.errorRevenue = action.payload;
  state.error = action.payload;
  showErrorToast(action.payload);
  }
  })
 .addCase(fetchAccountMessagingAudit.pending, (state) => {
 state.isLoadingAccountMessaging = true;
 state.errorAccountMessaging = null;
 })
 .addCase(fetchAccountMessagingAudit.fulfilled, (state, action) => {
 state.isLoadingAccountMessaging = false;
 state.accountMessagingAudit = action.payload;
 state.errorAccountMessaging = action.payload ? null : 'تعذّر تحميل تقرير المراسلات';
 })
  .addCase(fetchAccountMessagingAudit.rejected, (state, action) => {
  state.isLoadingAccountMessaging = false;
  state.errorAccountMessaging = typeof action.payload === 'string' && action.payload ? action.payload : 'تعذّر تحميل تقرير المراسلات';
  if (typeof action.payload ==="string") {
  state.error = action.payload;
  showErrorToast(action.payload);
  }
  })
 .addCase(fetchLawyerCasesStats.pending, (state, action) => {
 state.lawyerCasesStatsRequest = action.meta.requestId;
 state.errorLawyerCasesStats = null;
 state.lawyerCasesStats = null;
 state.isLoadingLawyerCasesStats = true;
 })
 .addCase(fetchLawyerCasesStats.fulfilled, (state, action) => {
 if (state.lawyerCasesStatsRequest !== action.meta.requestId) return;
 state.isLoadingLawyerCasesStats = false;
 state.lawyerCasesStats = action.payload;
 })
  .addCase(fetchLawyerCasesStats.rejected, (state, action) => {
 if (state.lawyerCasesStatsRequest !== action.meta.requestId) return;
  state.isLoadingLawyerCasesStats = false;
  if (typeof action.payload ==="string") {
  state.errorLawyerCasesStats = action.payload;
  state.error = action.payload;
  showErrorToast(action.payload);
  }
  });
 },
});

export default reportsSlice.reducer;
