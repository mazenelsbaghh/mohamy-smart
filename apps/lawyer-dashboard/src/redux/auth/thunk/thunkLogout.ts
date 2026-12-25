import { createAsyncThunk } from"@reduxjs/toolkit";
import api from"../../../APIs/api";
import { allowUnload } from"../../../utils/unsavedWork";

export const logoutKey = 'office.logoutPending';

// T036: Logout thunk — POST /api/auth/logout revokes the refresh token server-side
// and returns Set-Cookie headers that expire all three cookies (session, refresh, XSRF-TOKEN).
// Dispatch this instead of the synchronous logOut action to ensure proper cookie cleanup.
const thunkLogout = createAsyncThunk<void, void, { rejectValue: string }>("auth/logout",
 async (_, { rejectWithValue }) => {
 try {
 localStorage.setItem(logoutKey, "1");
 await api.post("/Auth/logout", undefined, { timeout: 15000 });
 localStorage.removeItem(logoutKey);
 allowUnload();
 window.location.replace("/auth/login");
 } catch {
 return rejectWithValue("تعذّر تأكيد تسجيل الخروج. تحقق من الاتصال وأعد المحاولة.");
 }
 }
);

export default thunkLogout;
