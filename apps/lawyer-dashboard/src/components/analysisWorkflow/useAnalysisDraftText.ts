import {useAppSelector} from '../../hooks/reduxHooks';
import { useState } from 'react';
import { useWorkflowAutoSave } from '../../hooks/useWorkflowAutoSave';

export function useAnalysisDraftText(
  workflowId: number | null,
  savedText: string | undefined,
  saveText: (text: string) => Promise<void>,
) {
  const owner = useAppSelector(s => s.auth?.user?.userId);
  const storage = owner && workflowId != null ? 'stage-edit:' + JSON.stringify([owner,location.pathname,workflowId]) : '';
  const [edit, setEdit] = useState<{ workflowId: number; text: string }>();
  const [saveFailed, setSaveFailed] = useState(false);
  const { debouncedSave, flush, isSaving } = useWorkflowAutoSave({
    mode: 'immediate',
    onSave: async payload => {
      const draft = payload as { workflowId: number; text: string };
      if (draft.workflowId !== workflowId) return;
      setSaveFailed(false);
      try {
        await saveText(draft.text);
        try {
          if (storage && sessionStorage.getItem(storage) === draft.text) sessionStorage.removeItem(storage);
        } catch { /* session storage is optional */ }
      } catch (error) {
        setSaveFailed(true);
        throw error;
      }
    },
  });

  const text = edit?.workflowId === workflowId ? edit.text : savedText ?? '';
  function changeText(text: string) {
    if (workflowId == null) return;
    const next = { workflowId, text };
    try { if (storage) sessionStorage.setItem(storage,text); } catch { /* keep editing online */ }
    setEdit(next);
    debouncedSave(next);
  }

  let recovery: string | null = null;
  try { if (storage && edit?.workflowId !== workflowId) recovery = sessionStorage.getItem(storage); } catch { /* optional */ }
  return { text, recovery: recovery !== text ? recovery : null, changeText, isSaving, saveFailed, retrySave: () => void flush() };
}
