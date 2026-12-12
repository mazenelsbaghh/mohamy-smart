import { act, renderHook, waitFor } from '@testing-library/react';
import { Document, Packer } from 'docx';
import { saveAs } from 'file-saver';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePreparedDocx } from '../usePreparedDocx';

vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

const buildDocument = () => new Document({ sections: [{ children: [] }] });

describe('defense memo mobile download regression', () => {
  beforeEach(() => { vi.restoreAllMocks(); vi.mocked(saveAs).mockReset(); });

  it('saves the prepared Word file synchronously during the click', async () => {
    const blob = new Blob(['word-file']);
    vi.spyOn(Packer, 'toBlob').mockResolvedValue(blob);
    const { result } = renderHook(() => usePreparedDocx('<p>مذكرة</p>', buildDocument));
    await waitFor(() => expect(result.current.isReady).toBe(true));

    act(() => {
      result.current.download();
      // No await: iOS must receive the save request within the user's gesture.
      expect(saveAs).toHaveBeenCalledWith(blob, 'مذكرة_دفاع.docx');
    });
  });

  it('blocks stale downloads while edits are being packed and ignores late old exports', async () => {
    const oldBlob = new Blob(['old']);
    const editedBlob = new Blob(['edited']);
    let finishOldExport!: (blob: Blob) => void;
    let finishEditedExport!: (blob: Blob) => void;
    vi.spyOn(Packer, 'toBlob')
      .mockReturnValueOnce(new Promise((resolve) => { finishOldExport = resolve; }))
      .mockReturnValueOnce(new Promise((resolve) => { finishEditedExport = resolve; }));
    const { result, rerender } = renderHook(
      ({ html }) => usePreparedDocx(html, buildDocument),
      { initialProps: { html: 'original' } },
    );
    await act(async () => {});
    rerender({ html: 'edited' });
    act(() => result.current.download());
    expect(saveAs).not.toHaveBeenCalled();
    await act(async () => { finishEditedExport(editedBlob); });
    await act(async () => { finishOldExport(oldBlob); });
    act(() => result.current.download());
    expect(saveAs).toHaveBeenCalledExactlyOnceWith(editedBlob, 'مذكرة_دفاع.docx');
  });

  it('shows an actionable error when Word generation fails instead of silently doing nothing', async () => {
    vi.spyOn(Packer, 'toBlob').mockRejectedValue(new Error('packing failed'));
    const { result } = renderHook(() => usePreparedDocx('memo', buildDocument));
    await waitFor(() => expect(result.current.error).toContain('تعذّر تجهيز'));
    expect(result.current.isReady).toBe(false);
    act(() => result.current.download());
    expect(saveAs).not.toHaveBeenCalled();
  });

  it('disables an already prepared download as soon as the lawyer edits the memo', async () => {
    vi.spyOn(Packer, 'toBlob')
      .mockResolvedValueOnce(new Blob(['original']))
      .mockReturnValueOnce(new Promise(() => {}));
    const { result, rerender } = renderHook(
      ({ html }) => usePreparedDocx(html, buildDocument),
      { initialProps: { html: 'original' } },
    );
    await waitFor(() => expect(result.current.isReady).toBe(true));
    rerender({ html: 'edited' });
    expect(result.current.isReady).toBe(false);
    act(() => result.current.download());
    expect(saveAs).not.toHaveBeenCalled();
  });
});
