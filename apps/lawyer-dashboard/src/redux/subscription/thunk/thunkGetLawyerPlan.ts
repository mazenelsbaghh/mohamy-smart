import { createAsyncThunk } from"@reduxjs/toolkit";
import { isAxiosError } from 'axios';
import api from"../../../APIs/api";
import { axiosErrorHandler } from"@mohamy/shared-api";

const thunkGetLawyerPlan = createAsyncThunk('subscription/thunkGetLawyerPlan', async ({ lawyerId }: { lawyerId: string }, thunkAPI) => {
 const { rejectWithValue } = thunkAPI;
 try {
 const res = await api.get('/Subscription/lawyer', {
 params: {
 lawyerId,
 }
 });
 const plan = res.data.data;
 if (!plan || typeof plan.isActive !== 'boolean' || (plan.isActive && (!plan.planName || !Number.isFinite(Date.parse(plan.endDate))))) {
   return rejectWithValue('بيانات الاشتراك غير مكتملة');
 }
 return plan;
 } catch (error) {
 if (isAxiosError(error) && error.response?.status === 404 &&
     error.response.data?.message === 'No active subscription found') return null;
 return rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkGetLawyerPlan;