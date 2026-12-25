import { isAxiosError } from 'axios';
import { notifyPointChange } from './pointChanges';
import { axiosErrorHandler, createApiClient } from"@mohamy/shared-api";
import { sileo } from"sileo";

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL as string;

const { api, fetchCsrfToken, registerLogoutDispatcher, handleLogout } = createApiClient({
 baseUrl: apiBaseUrl,
 enforceHttpsInProd: true,
 loginPath:"/auth/login",
 useRouterOnLogout: true,
 onHttpError: (status, error) => {
 if (status === 402 && isAxiosError(error) && error.config?.url?.includes('/office/')) {
 window.dispatchEvent(new Event("office-expired"));
 sileo.error({title:"الحفظ يتطلب اشتراك المكتب أو الذكاء الاصطناعي. بياناتك متاحة للقراءة."});
 } else if (status === 403) {
 sileo.error({ title: axiosErrorHandler(error) });
 } else if (status === 429) {
 sileo.error({ title: axiosErrorHandler(error) });
 }
 },
});

export { fetchCsrfToken, registerLogoutDispatcher, handleLogout };
api.interceptors.response.use(response => {
 const { method, url } = response.config;
 if (method === 'post' && /\/(ai-jobs|ClarifyFacts\/evaluate|LegalContracts)\/?$/i.test(url ?? '')) notifyPointChange();
 return response;
});

export default api;
