// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkflowSnapshotLoader } from '../useWorkflowSnapshotLoader';

const { getSnapshot, dispatch } = vi.hoisted(() => ({ getSnapshot: vi.fn(), dispatch: vi.fn() }));
vi.mock('../../APIs/api', () => ({ default: { get: getSnapshot } }));
vi.mock('../reduxHooks', () => ({ useAppDispatch: () => dispatch }));

const snapshot = {
  id: 52, caseId: 'case-1', workflowType: 'defense-memo',
  label: 'نسخة قبل الجلسة', createdAt: '2026-12-09T08:00:00Z',
  currentStep: 5, outputsJson: JSON.stringify({ 5: '<p>نص النسخة المحفوظة</p>' }),
};

const openSnapshot = () => {
  const restoreSnapshot = vi.fn((payload: unknown) => ({ type: 'restore', payload }));
  const onLoaded = vi.fn();
  const options = {
    snapshotId: '52', caseId: 'case-1', workflowType: 'defense-memo', readOnly: false,
    restoreSnapshot, resetWorkflow: () => ({ type: 'reset' }), onLoaded,
  };
  return { ...renderHook(() => useWorkflowSnapshotLoader(options)), restoreSnapshot, onLoaded };
};

describe('opening a saved workflow version', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('restores the requested version after a temporary failure and retry', async () => {
    getSnapshot.mockRejectedValueOnce(new Error('Service unavailable'))
      .mockResolvedValueOnce({ data: { data: snapshot } });
    const { result, restoreSnapshot, onLoaded } = openSnapshot();

    expect(result.current.snapshotStatus).toBe('loading');
    await waitFor(() => expect(result.current.snapshotStatus).toBe('failed'));
    expect(restoreSnapshot).not.toHaveBeenCalled();

    act(() => result.current.retrySnapshot());
    await waitFor(() => expect(result.current.snapshotStatus).toBe('ready'));
    expect(restoreSnapshot).toHaveBeenCalledWith(expect.objectContaining({
      snapshotId: 52, snapshotLabel: snapshot.label, readOnly: false, outputs: { 5: '<p>نص النسخة المحفوظة</p>' },
    }));
    expect(onLoaded).toHaveBeenCalledTimes(1);
  });

  it('keeps the case draft untouched when the returned version is from a different case', async () => {
    getSnapshot.mockResolvedValueOnce({ data: { data: { ...snapshot, caseId: 'case-2' } } });
    const { result, restoreSnapshot } = openSnapshot();

    await waitFor(() => expect(result.current.snapshotStatus).toBe('unavailable'));
    expect(restoreSnapshot).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
  });
});
