import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import type { TAdminUser } from"../../../types";
import { isAxiosError } from"axios";

// T021: Admin dashboard equivalent of thunkAuthMe.
// Called by AdminRoute on mount to confirm the session cookie is still valid.
const thunkAuthMe = createAsyncThunk<TAdminUser, void, { rejectValue: { signedOut: boolean } }>("auth/me",
 async (_, { rejectWithValue }) => {
 try {
 const response = await api.get("/Auth/me");
 const { userId, fullName, roles, email, phone } = response.data.data;
 return { userId, fullName, roles, email, phone } as TAdminUser;
 } catch (error) {
 // A dropped connection or a server error says nothing about the session, so only a refusal signs out.
 return rejectWithValue({ signedOut: isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0) });
 }
 },
 { condition: (_, { getState }) => !(getState() as { auth?: { checkingSession?: boolean } }).auth?.checkingSession }
);

export default thunkAuthMe;
