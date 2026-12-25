import { AxiosError, type AxiosResponse } from 'axios';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import api from '../APIs/api';
import { store } from './store';
import { logOut } from './auth/authSlice';
import thunkAuthMe from './auth/thunk/thunkAuthMe';
import thunkLogout from './auth/thunk/thunkLogout';
import { ocrStorageKey, setManualText } from './ocr/ocrSlice';
import { caseContentKey } from '../utils/caseContentStorage';

const lawyer = 'lawyer-a';
const signIn = (userId: string) => store.dispatch({ type: thunkAuthMe.fulfilled.type, payload: { userId } });
const failure = (status?: number) => new AxiosError('failed', undefined, undefined, undefined,
  status ? { status, data: {} } as AxiosResponse : undefined);

const localKeys = [
  'defense-memo:snapshots:' + JSON.stringify([lawyer, 'case-1']),
  lawyer + ':defenseMemo_selected_facts_case-1',
  lawyer + ':preparing-claims_known_facts_case-1_run-1',
  'mohamy_clarify_facts_' + lawyer + '_1_case-1_defense-memo',
  'pending:mohamy_clarify_facts_' + lawyer + '_1_case-1_defense-memo',
  'lawyer:recent-workflow:' + lawyer,
];
const sessionKeys = [
  'office-draft:' + JSON.stringify([lawyer, 'case-1', 1, 'memo']),
  'stage-edit:' + JSON.stringify([lawyer, '/x', 1]),
  'contract-edit:' + JSON.stringify([lawyer, 'c', 1]),
  'office:chat-draft:' + lawyer,
  caseContentKey('chat', lawyer),
  caseContentKey('contract-draft', lawyer),
];
const personalKeys = ['theme', 'office-library:' + lawyer, 'lawyer:cases:' + lawyer, 'lawyer:templates:' + lawyer];
const stored = () => [
  ...localKeys.filter(key => localStorage.getItem(key)), ...sessionKeys.filter(key => sessionStorage.getItem(key)),
];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  signIn(lawyer);
  [...localKeys, ...personalKeys].forEach(key => localStorage.setItem(key, 'x'));
  sessionKeys.forEach(key => sessionStorage.setItem(key, 'x'));
  store.dispatch(setManualText('وقائع لم تُحفظ بعد'));
});
afterEach(() => {
  store.dispatch(logOut());
  vi.restoreAllMocks();
});

it('keeps an expired session\'s drafts and restores them for the same lawyer', () => {
  store.dispatch(logOut());
  expect(store.getState().ocr.manualText).toBeFalsy();
  expect(localStorage.getItem(ocrStorageKey(lawyer))).toContain('وقائع لم تُحفظ بعد');
  expect(stored()).toHaveLength(localKeys.length + sessionKeys.length);

  signIn(lawyer);
  expect(store.getState().ocr.manualText).toBe('وقائع لم تُحفظ بعد');
  expect(stored()).toHaveLength(localKeys.length + sessionKeys.length);
});

it('removes the previous lawyer\'s content when a different account signs in', () => {
  store.dispatch(logOut());
  signIn('lawyer-b');
  expect(store.getState().ocr.manualText).toBeFalsy();
  expect(localStorage.getItem(ocrStorageKey(lawyer))).toBeNull();
  expect(stored()).toEqual([]);
});

it('removes every client record on sign-out, even offline, and keeps personal settings', async () => {
  vi.spyOn(api, 'post').mockRejectedValueOnce(failure());
  await store.dispatch(thunkLogout());
  expect(localStorage.getItem(ocrStorageKey(lawyer))).toBeNull();
  expect(stored()).toEqual([]);
  expect(personalKeys.filter(key => localStorage.getItem(key))).toEqual(personalKeys);
});

it.each([undefined, 500, 503])('keeps the lawyer signed in when the session check fails with %s', async status => {
  vi.spyOn(api, 'get').mockRejectedValueOnce(failure(status));
  await store.dispatch(thunkAuthMe());
  expect(store.getState().auth).toMatchObject({ status: 'unreachable', user: { userId: lawyer } });
  expect(store.getState().ocr.manualText).toBe('وقائع لم تُحفظ بعد');
});

it.each([401, 403])('signs the lawyer out when the session check is rejected with %s', async status => {
  vi.spyOn(api, 'get').mockRejectedValueOnce(failure(status));
  await store.dispatch(thunkAuthMe());
  expect(store.getState().auth).toMatchObject({ status: 'unauthenticated', user: null });
});
