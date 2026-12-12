import { useState } from 'react';
import { useWorkflowAutoSave } from '../../hooks/useWorkflowAutoSave';

export function useAnalysisDraftText(
  workflowId: number | null,
  savedText: string | undefined,
  saveText: (text: string) => Promise<void>,
) {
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
    setEdit(next);
    debouncedSave(next);
  }

  return { text, changeText, isSaving, saveFailed, retrySave: () => void flush() };
}
