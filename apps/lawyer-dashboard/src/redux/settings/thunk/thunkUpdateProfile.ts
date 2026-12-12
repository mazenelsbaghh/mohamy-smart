import { createAsyncThunk } from'@reduxjs/toolkit';
import api from'../../../APIs/api';
import { API_ROUTES } from'../../../APIs/routes';
import type { TProfile } from'../../../types/types';
import { axiosErrorHandler } from"@mohamy/shared-api";

type TUpdateProfilePayload = { fullName: string; officeName: string } | { email: string };

const thunkUpdateProfile = createAsyncThunk<TProfile, TUpdateProfilePayload, { rejectValue: string }>('settings/updateProfile',
 async (payload, thunkAPI) => {
 try {
 const response = await api.patch(API_ROUTES.UPDATE_PROFILE, payload);
 return response.data.data;
 } catch (error) {
 return thunkAPI.rejectWithValue(
 axiosErrorHandler(error)
 );
 }
 }
);

export default thunkUpdateProfile;
