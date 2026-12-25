import axios, { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../createApiClient';

const originalAdapter = axios.defaults.adapter;
let refresh: () => number;

const respond = (config: InternalAxiosRequestConfig, status: number): AxiosResponse => {
  const response = { config, status, statusText: '', headers: {}, data: { data: { token: 'csrf' } } };
  if (status < 400) return response;
  if (!status || status >= 600) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
  throw new AxiosError('failed', undefined, config, undefined, response);
};

describe('refreshing an expired access token', () => {
  let signedIn: boolean;
  const logout = vi.fn();
  let client: ReturnType<typeof createApiClient>;

  beforeEach(() => {
    vi.useFakeTimers();
    signedIn = false;
    logout.mockClear();
    axios.defaults.adapter = async config => {
      if (config.url?.endsWith('/refresh-token')) {
        const status = refresh();
        if (status < 400) signedIn = true;
        return respond(config, status);
      }
      if (config.url?.endsWith('/csrf-token')) return respond(config, 200);
      return respond(config, signedIn ? 200 : 401);
    };
    client = createApiClient({ baseUrl: 'http://localhost/api', useRouterOnLogout: true });
    client.registerLogoutDispatcher(logout);
  });
  afterEach(() => {
    client.cleanup();
    axios.defaults.adapter = originalAdapter;
    vi.useRealTimers();
  });

  const request = async () => {
    const results = Promise.allSettled([client.api.get('/Case'), client.api.get('/Client')]);
    await vi.runAllTimersAsync();
    return results;
  };

  it.each([[502, 502], [600, undefined]])('keeps the session when the refresh cannot be completed (%s)', async (status, reported) => {
    refresh = () => status;
    const results = await request();
    expect(logout).not.toHaveBeenCalled();
    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect((result as PromiseRejectedResult).reason.response?.status).toBe(reported);
    }

    refresh = () => 200;
    expect((await request()).map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
  });

  it.each([400, 401, 403])('ends the session once when the refresh is rejected with %s', async status => {
    refresh = () => status;
    const results = await request();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(results.map(result => (result as PromiseRejectedResult).reason.response?.status)).toEqual([401, 401]);
  });

  it('completes the waiting requests after a retry succeeds', async () => {
    const statuses = [503, 200];
    refresh = () => statuses.shift()!;
    expect((await request()).map(result => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(logout).not.toHaveBeenCalled();
  });
});
