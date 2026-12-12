import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import api from '../../APIs/api';
import { useOfficeRecords } from '../useOfficeRecords';

vi.mock('../../APIs/api', () => ({ default: { get: vi.fn() } }));

const response = (items: string[], totalPages: number) => ({ data: { data: { items, totalPages } } });

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('retains pagination while loading another page and ignores it after a new phone search', async () => {
  vi.useFakeTimers();
  let finishSecondPage!: (value: ReturnType<typeof response>) => void;
  vi.mocked(api.get)
    .mockResolvedValueOnce(response(['first-client'], 2))
    .mockReturnValueOnce(new Promise(resolve => { finishSecondPage = resolve; }))
    .mockResolvedValueOnce(response(['phone-match'], 1));

  const { result, rerender } = renderHook(({ query, page }) => useOfficeRecords<string>('Client', query, page), {
    initialProps: { query: '', page: 1 },
  });
  await act(async () => {});
  expect(result.current.items).toEqual(['first-client']);

  rerender({ query: '', page: 2 });
  expect(result.current).toMatchObject({ pages: 2, loading: 'pending', items: [] });

  rerender({ query: '٠١٠ ٠٠٠٠٠١٠٤', page: 1 });
  expect(result.current).toMatchObject({ pages: 0, loading: 'pending', items: [] });
  await act(async () => { await vi.advanceTimersByTimeAsync(320); });
  expect(api.get).toHaveBeenLastCalledWith('/Client', expect.objectContaining({
    params: expect.objectContaining({ searchQuery: '01000000104', pageNumber: 1 }),
  }));
  expect(result.current).toMatchObject({ pages: 1, loading: 'succeeded', items: ['phone-match'] });

  await act(async () => { finishSecondPage(response(['stale-client'], 2)); });
  expect(result.current.items).toEqual(['phone-match']);
});
