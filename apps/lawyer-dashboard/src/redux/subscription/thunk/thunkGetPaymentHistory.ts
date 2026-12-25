import { createAsyncThunk } from'@reduxjs/toolkit';
import api from'../../../APIs/api';
import { API_ROUTES } from'../../../APIs/routes';
import type { TPaymentAttempt } from'../../../types/types';
import { axiosErrorHandler } from"@mohamy/shared-api";

const thunkGetPaymentHistory = createAsyncThunk<{ items: TPaymentAttempt[]; hasNextPage: boolean }, number, { rejectValue: string }>('subscription/getPaymentHistory',
 async (pageNumber, thunkAPI) => {
 try {
 const response = await api.get(API_ROUTES.GET_PAYMENT_HISTORY, {
 params: { pageNumber, pageSize: 20 }, signal: thunkAPI.signal,
 });
 const page = response.data.data;
 return { items: page.data, hasNextPage: page.hasNextPage };
 } catch (error) {
 return thunkAPI.rejectWithValue(
 axiosErrorHandler(error)
 );
 }
 }
);

export default thunkGetPaymentHistory;
