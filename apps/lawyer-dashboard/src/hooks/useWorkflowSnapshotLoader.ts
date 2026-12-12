import { useEffect, useEffectEvent, useState } from 'react';
import { isAxiosError } from 'axios';
import api from '../APIs/api';
import {
  compactWorkflowOutputs,
  isWorkflowSnapshotFor,
  parseWorkflowSnapshotId,
  parseWorkflowSnapshotOutputs,
  type WorkflowSnapshotRecord,
} from '../redux/shared/workflowSnapshotUtils';
import { useAppDispatch } from './reduxHooks';

type SnapshotResult = 'ready' | 'unavailable' | 'failed';

export function useWorkflowSnapshotLoader<TOutputs extends Record<number, unknown>>({
  snapshotId,
  caseId,
  workflowType,
  restoreSnapshot,
  resetWorkflow,
  onLoaded,
  readOnly,
}: {
  snapshotId: string | null;
  caseId: string | undefined;
  workflowType: string | undefined;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  restoreSnapshot: Function;
  resetWorkflow: () => { type: string };
  onLoaded: (step: number, outputs: TOutputs) => void;
  readOnly: boolean;
}) {
  const dispatch = useAppDispatch();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; status: SnapshotResult }>();
  const key = JSON.stringify([snapshotId, caseId, workflowType, readOnly, attempt]);
  const id = snapshotId === null ? null : parseWorkflowSnapshotId(snapshotId);
  const applySnapshot = useEffectEvent((record: WorkflowSnapshotRecord, outputs: TOutputs, step: number) => {
    dispatch(resetWorkflow());
    dispatch(restoreSnapshot({
      outputs, currentStep: step, lastSavedAt: record.createdAt ?? null,
      snapshotId: record.id, snapshotLabel: record.label ?? null, readOnly,
    }));
    onLoaded(step, outputs);
  });

  useEffect(() => {
    if (id === null || !caseId || !workflowType) return;
    const controller = new AbortController();
    const report = (status: SnapshotResult) => setResult({ key, status });
    api.get<{ data: WorkflowSnapshotRecord }>(`/WorkflowSnapshots/${id}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const record = data?.data;
        if (!isWorkflowSnapshotFor(record, { id, caseId, workflowType })) {
          report('unavailable');
          return;
        }
        const outputs = parseWorkflowSnapshotOutputs(record.outputsJson) as TOutputs;
        const savedSteps = Object.keys(compactWorkflowOutputs(outputs)).filter(step => /^[1-9]\d*$/.test(step)).map(Number);
        if (savedSteps.length === 0) {
          report('unavailable');
          return;
        }
        applySnapshot(record, outputs, Math.max(...savedSteps));
        report('ready');
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        const missing = isAxiosError(error) && [403, 404].includes(error.response?.status ?? 0);
        report(missing ? 'unavailable' : 'failed');
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Effect Events are non-reactive.
  }, [id, caseId, workflowType, key]);

  const snapshotStatus = snapshotId === null ? 'idle'
    : id === null || !caseId || !workflowType ? 'unavailable'
    : result?.key === key ? result.status : 'loading';
  return { snapshotStatus, retrySnapshot: () => setAttempt(previous => previous + 1) };
}
