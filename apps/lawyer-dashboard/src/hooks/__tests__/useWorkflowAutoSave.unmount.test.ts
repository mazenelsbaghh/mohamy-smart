import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { hasUnsavedWork, saveUnsavedWork } from '../../utils/unsavedWork';
import { useWorkflowAutoSave } from '../useWorkflowAutoSave';

const leavePage = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

it('sends the newest edit, in order, when the page closes during a save', async () => {
  const finish: Array<() => void> = [];
  const save = vi.fn(() => new Promise<void>(resolve => { finish.push(resolve); }));
  const { result, unmount } = renderHook(() => useWorkflowAutoSave<string>({ onSave: save, mode: 'immediate' }));
  act(() => { result.current.debouncedSave('first'); });
  act(() => { result.current.debouncedSave('second'); });
  expect(save.mock.calls).toEqual([['first']]);

  unmount();
  expect(leavePage()).toBe(true);
  await act(async () => { finish[0](); });
  expect(save.mock.calls).toEqual([['first'], ['second']]);
  await act(async () => { finish[1](); });
  await vi.waitFor(() => expect(leavePage()).toBe(false));
});

it('sends an edit that was still waiting for the typing delay', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const { result, unmount } = renderHook(() => useWorkflowAutoSave<string>({ onSave: save, delay: 5000 }));
  act(() => { result.current.debouncedSave('draft'); });
  await act(async () => { unmount(); });
  expect(save.mock.calls).toEqual([['draft']]);
});

it('does not send edits held back by a running job or cancelled by the lawyer', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const held = renderHook(() => useWorkflowAutoSave<string>({ onSave: save, disabled: true }));
  act(() => { held.result.current.debouncedSave('stale'); });
  expect(hasUnsavedWork()).toBe(false);
  await act(async () => { held.unmount(); });
  const cancelled = renderHook(() => useWorkflowAutoSave<string>({ onSave: save }));
  act(() => { cancelled.result.current.debouncedSave('dropped'); cancelled.result.current.cancel(); });
  await act(async () => { cancelled.unmount(); });
  expect(save).not.toHaveBeenCalled();
});

it('reports a failed save as unsaved until it is sent', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const { result, unmount } = renderHook(() => useWorkflowAutoSave<string>({ onSave: save }));
  await act(async () => { await result.current.flush('draft'); });
  expect(leavePage()).toBe(true);
  await act(async () => { expect(await saveUnsavedWork()).toBe(false); });
  await act(async () => { expect(await saveUnsavedWork()).toBe(true); });
  expect(leavePage()).toBe(false);
  unmount();
});
