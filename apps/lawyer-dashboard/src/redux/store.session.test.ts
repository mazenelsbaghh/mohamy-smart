import { afterEach, expect, it, vi } from 'vitest';
import api from '../APIs/api';
import { store } from './store';
import { logOut } from './auth/authSlice';
import thunkAuthMe from './auth/thunk/thunkAuthMe';
import thunkLogout, { logoutKey } from './auth/thunk/thunkLogout';
import loadAgenda from './agenda/thunk/thunkGetAgendaByLawyerId';
import loadPlan from './subscription/thunk/thunkGetLawyerPlan';
import loadTypes from './caseType/thunk/thunkGetAllCaseType';

afterEach(() => {
  store.dispatch(logOut());
  localStorage.clear();
  vi.restoreAllMocks();
});

it('clears the expired office and ignores a late plan even if the next agenda fails', async () => {
  const http = vi.spyOn(api, 'get');
  http.mockResolvedValueOnce({ data: { data: { userId: 'A', profileId: 'one' } } });
  await store.dispatch(thunkAuthMe());
  http.mockResolvedValueOnce({ data: { data: [{ id: 'private' }] } });
  await store.dispatch(loadAgenda({ lawyerId: 'one' }));
  expect(store.getState().agenda.items).toHaveLength(1);

  store.dispatch(loadPlan.pending('old', { lawyerId: 'one' }));
  store.dispatch(logOut());
  expect(store.getState().agenda.items).toEqual([]);
  http.mockResolvedValueOnce({ data: { data: { userId: 'B', profileId: 'two' } } });
  await store.dispatch(thunkAuthMe());
  http.mockRejectedValueOnce(new Error('offline'));
  await store.dispatch(loadAgenda({ lawyerId: 'two' }));
  store.dispatch(loadPlan.fulfilled({ planName: 'old plan' }, 'old', { lawyerId: 'one' }));

  expect(store.getState().auth.user?.userId).toBe('B');
  expect(store.getState().agenda).toMatchObject({ loading: 'failed', items: [] });
  expect(store.getState().subscription.lawyerPlan).toBeNull();
});

it('keeps automatic session restoration blocked after a failed logout', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(new Error('offline'));
  await store.dispatch(thunkLogout());
  expect(store.getState().auth).toMatchObject({ logoutState: 'failed', user: null });
  expect(localStorage.getItem(logoutKey)).toBeTruthy();
});

it('loads the last case type even if the API limits the first page to ten', async () => {
  const first = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, title: String(i + 1) }));
  const last = { id: 11, title: 'قضايا إضافية' };
  vi.spyOn(api, 'get').mockImplementation(async (_, config) => ({
    data: { data: { totalPages: 2, data: config?.params.pageNumber === 2 ? [last] : first } },
  }));
  await store.dispatch(loadTypes());
  expect(store.getState().caseType.caseType).toEqual([...first, last]);
});

it('shares one in-flight session check and allows a later retry', async () => {
  const http = vi.spyOn(api, 'get').mockResolvedValue({ data: { data: { userId: 'A', profileId: 'one' } } });
  await Promise.all([store.dispatch(thunkAuthMe()), store.dispatch(thunkAuthMe())]);
  expect(http).toHaveBeenCalledTimes(1);
  await store.dispatch(thunkAuthMe());
  expect(http).toHaveBeenCalledTimes(2);
});
