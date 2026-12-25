import { configureStore } from '@reduxjs/toolkit';
import { expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import aiUsage from './aiUsageSlice';
import fetchSummary from './thunk/fetchAiUsageSummary';

it('refreshes totals for a new range immediately and ignores an older response arriving last', async () => {
  const store = configureStore({ reducer: { aiUsage } });
  const http = vi.spyOn(api, 'get').mockResolvedValueOnce({ data: { data: { totalCostUsd: 5 } } });
  try {
    await store.dispatch(fetchSummary({ to: '2026-06-01' }));
    expect(store.getState().aiUsage.summary?.totalCostUsd).toBe(5);
    http.mockResolvedValueOnce({ data: { data: { totalCostUsd: 15 } } });
    const old = { to: '2026-06-02' };
    store.dispatch(fetchSummary.pending('old', old));
    await store.dispatch(fetchSummary({ to: '2026-06-03' }));
    store.dispatch(fetchSummary.rejected(new Error('timeout'), 'old', old, 'old failure'));
    expect(store.getState().aiUsage.summary?.totalCostUsd).toBe(15);
    expect(store.getState().aiUsage.error).toBeNull();
  } finally {
    http.mockRestore();
  }
});
