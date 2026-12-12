import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { API_ROUTES } from"../../../APIs/routes";
import { axiosErrorHandler } from"@mohamy/shared-api";
import { readPhoneVerificationDelivery, type PhoneVerificationDelivery, type PhoneVerificationResponse } from '../phoneVerificationDelivery';

const thunkRequestPhoneVerification = createAsyncThunk<
 PhoneVerificationDelivery,
 { phoneNumber: string },
 { rejectValue: string }
>('auth/thunkRequestPhoneVerification', async (payload, thunkAPI) => {
 try {
 const res = await api.post<PhoneVerificationResponse>(API_ROUTES.AUTH_REQUEST_PHONE_VERIFICATION, payload, { signal: thunkAPI.signal });
 return readPhoneVerificationDelivery(res.data);
 } catch (error) {
 return thunkAPI.rejectWithValue(axiosErrorHandler(error));
 }
});

export default thunkRequestPhoneVerification;
