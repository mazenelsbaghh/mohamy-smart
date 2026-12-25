import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useWorkflowAutoSave } from '../useWorkflowAutoSave';

describe('saving workflow edits after a network failure', () => {
  it('retries the latest pending offline text on reconnect', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const {result,unmount} = renderHook(()=>useWorkflowAutoSave({onSave:save}));
    await act(async()=>{ await result.current.flush('draft'); });
    await act(async()=>{ window.dispatchEvent(new Event('online')); });
    expect(save.mock.calls).toEqual([['draft'],['draft']]);
    unmount();
  });
  it('waits for an explicit retry after the save fails', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const { result } = renderHook(() => useWorkflowAutoSave({ onSave: save }));
    await act(async () => { await result.current.flush('draft'); });
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => { await result.current.flush(); });
    expect(save.mock.calls).toEqual([['draft'], ['draft']]);
  });
  it('saves a newer edit when the earlier in-flight save fails', async () => {
    let fail!: (error: Error) => void;
    const save = vi.fn().mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; })).mockResolvedValue(undefined);
    const { result } = renderHook(() => useWorkflowAutoSave({ onSave: save }));
    await act(async () => {
      const first = result.current.flush('original');
      await result.current.flush('latest');
      fail(new Error('offline'));
      await first;
    });
    expect(save.mock.calls).toEqual([['original'], ['latest']]);
  });
});
