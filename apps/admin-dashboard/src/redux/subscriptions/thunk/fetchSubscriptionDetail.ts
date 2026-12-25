import { createAsyncThunk } from"@reduxjs/toolkit";
import { axiosErrorHandler } from"@mohamy/shared-api";
import api from"../../../APIs/api";
import { ADMIN_ROUTES } from"../../../APIs/routes";

export type TSubscriptionDetail = import('./fetchSubscriptionsReport').TLawyerSubscription;

const fetchSubscriptionDetail = createAsyncThunk<
 TSubscriptionDetail,
 string,
 { rejectValue: string }
>("subscriptions/fetchSubscriptionDetail",
 async (recordId, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const res = await api.get<{ data: TSubscriptionDetail }>(
 ADMIN_ROUTES.LAWYER_DETAIL(recordId)
 );
 if (res.data.data?.lawyerSubscriptionId !== recordId) return rejectWithValue('تعذّر مطابقة سجل الاشتراك');
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export default fetchSubscriptionDetail;
