import { createAsyncThunk } from'@reduxjs/toolkit';
import type { TPaymentAttempt } from '../../../types/types';
import api from'../../../APIs/api';
import { API_ROUTES } from'../../../APIs/routes';
import { axiosErrorHandler } from"@mohamy/shared-api";

export type TPaymentStatusResponse = {
 paymentId: string;
 status: TPaymentAttempt['status'];
 subscriptionActivated: boolean;
 activePlanName: string;
};

const thunkGetPaymentStatus = createAsyncThunk<TPaymentStatusResponse, string, { rejectValue: string }>('subscription/getPaymentStatus',
 async (paymentId, thunkAPI) => {
 try {
 const response = await api.get(API_ROUTES.GET_PAYMENT_STATUS(paymentId));
 return response.data.data;
 } catch (error) {
 return thunkAPI.rejectWithValue(
 axiosErrorHandler(error)
 );
 }
 }
);

export default thunkGetPaymentStatus;
