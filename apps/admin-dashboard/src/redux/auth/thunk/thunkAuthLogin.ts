import { createAsyncThunk } from"@reduxjs/toolkit";
import { axiosErrorHandler } from"@mohamy/shared-api";
import api, { fetchCsrfToken } from"../../../APIs/api";
import type { TAdminUser } from"../../../types";
import { isAxiosError } from"axios";

/** The server's marker that the password was right and the authenticator code is still needed. */
const twoFactorPrompt = (error: unknown) =>
 isAxiosError<{ message?: string; errors?: string[] }>(error) && error.response?.data?.errors?.includes?.("TwoFactorRequired")
 ? error.response.data.message ||"أدخل رمز التحقق." : undefined;

type TLoginResponse = {
 statusCode: number;
 succeeded: boolean;
 message: string | null;
 data: TAdminUser & { accessToken?: string; refreshToken?: string };
};

const thunkAuthLogin = createAsyncThunk<TAdminUser, { email: string; password: string; twoFactorCode?: string },
 { rejectValue: string; rejectedMeta: { twoFactor: boolean } }>("auth/thunkAuthLogin",
 async (data, { rejectWithValue }) => {
 try {
 const formData = new FormData();
 formData.append("Email", data.email);
 formData.append("Password", data.password);
 if (data.twoFactorCode) formData.append("TwoFactorCode", data.twoFactorCode);

 const res = await api.post<TLoginResponse>("/Auth/admin/login", formData);

 // T034: Fetch and store the CSRF token right after login so state-changing
 // requests (PUT/POST/DELETE) carry a valid X-XSRF-TOKEN header.
 await fetchCsrfToken();

 // T015: Return only the non-sensitive profile — strip tokens if they're in the body.
 const { userId, fullName, roles, email, phone } = res.data.data;
 return { userId, fullName, roles, email, phone } as TAdminUser;
 } catch (error) {
 const prompt = twoFactorPrompt(error);
 return rejectWithValue(prompt ?? axiosErrorHandler(error), { twoFactor: prompt !== undefined });
 }
 }
);

export default thunkAuthLogin;
