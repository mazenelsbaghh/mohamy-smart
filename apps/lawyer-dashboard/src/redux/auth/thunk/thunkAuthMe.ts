import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import type { TUser } from"../../../types/types";
import { isAxiosError } from "axios";

// Only an explicit rejection means the lawyer is signed out. A dropped connection or a server
// error says nothing about the session, so the office stays recoverable.
export type SessionCheckFailure = { signedOut: boolean; message: string };

// T020: Fetch the authenticated user profile from the server on app boot.
// Relies on the httpOnly session cookie — no token passed in headers.
// ProtectedRoute dispatches this on mount to determine session validity.
const thunkAuthMe = createAsyncThunk<TUser, void, { rejectValue: SessionCheckFailure }>("auth/me",
 async (_, { rejectWithValue }) => {
 try {
 const response = await api.get("/Auth/me");
 // Backend returns { data: { userId, fullName, email, roles, dismissedGuidanceKeys } }
 const { userId, fullName, roles, phone, profileId, dismissedGuidanceKeys } = response.data.data;
 return { userId, fullName, roles, phone: phone ??"", profileId: profileId ??"", dismissedGuidanceKeys } as TUser;
 } catch (error) {
 const signedOut = isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0);
 return rejectWithValue({ signedOut, message: signedOut
 ?"الجلسة منتهية. الرجاء تسجيل الدخول مجدداً."
 :"تعذّر التحقق من الجلسة. تحقق من الاتصال وأعد المحاولة." });
 }
 },
 { condition: (_, { getState }) => !(getState() as { auth?: { checkingSession?: boolean } }).auth?.checkingSession }
);

export default thunkAuthMe;
