import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { API_ROUTES } from"../../../APIs/routes";
import { axiosErrorHandler } from"@mohamy/shared-api";
import { readPhoneVerificationDelivery, type PhoneVerificationDelivery, type PhoneVerificationResponse } from '../phoneVerificationDelivery';

type TRegisterResponse = PhoneVerificationResponse & {
 data: {
 phone: string;
 requiresPhoneVerification: boolean;
 phoneNumberConfirmed: boolean;
 };
};

export type TRegisterResult = PhoneVerificationDelivery & {
 phoneNumber: string;
};

type TRegisterPayload = {
 fullName: string;
 phoneNumber: string;
 email: string;
 password: string;
 passwordConfirmation: string;
 governorate?: string;
 agreeToTerms: boolean;
};

const thunkAuthRegister = createAsyncThunk<
 TRegisterResult,
 TRegisterPayload
>('auth/thunkAuthRegister', async (data, thunkAPI) => {

 const { rejectWithValue } = thunkAPI;

 try {
 const res = await api.post<TRegisterResponse>(API_ROUTES.AUTH_REGISTER, {
 fullName: data.fullName,
 phoneNumber: data.phoneNumber,
 email: data.email,
 password: data.password,
 passwordConfirmation: data.passwordConfirmation,
 governorate: data.governorate,
 agreeToTerms: data.agreeToTerms,
 }, { signal: thunkAPI.signal });
 return {
 phoneNumber: res.data.data.phone || data.phoneNumber,
 ...readPhoneVerificationDelivery(res.data),
 };
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error))
 }
});

export default thunkAuthRegister;
