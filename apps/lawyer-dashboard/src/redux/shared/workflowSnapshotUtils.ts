import type { DraftWorkflowState } from './workflowTypes';

type SnapshotPayload = {
  caseId: string;
  workflowType: string;
  outputsJson: string;
  currentStep: number;
};

export type WorkflowSnapshotRecord = SnapshotPayload & {
  id: number;
  label: string | null;
  createdAt: string;
};

export const snapshotDateFormat = new Intl.DateTimeFormat('ar-EG', {
  day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
});

const normalizeWorkflowType = (type: string) => type === 'DefenseMemo' ? 'defense-memo' : type;

/** Older defence memo versions were saved under "DefenseMemo". */
export const isSameWorkflowType = (first?: string | null, second?: string | null) =>
  first != null && second != null && normalizeWorkflowType(first) === normalizeWorkflowType(second);

export function parseWorkflowSnapshotId(value: string): number | null {
  const id = Number(value);
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
}

export function isWorkflowSnapshotFor(
  record: WorkflowSnapshotRecord | null | undefined,
  { id, caseId, workflowType }: Pick<WorkflowSnapshotRecord, 'id' | 'caseId' | 'workflowType'>,
): record is WorkflowSnapshotRecord {
  return record?.id === id && typeof record.caseId === 'string' &&
    record.caseId.toLowerCase() === caseId.toLowerCase() && isSameWorkflowType(record.workflowType, workflowType);
}

export function parseWorkflowSnapshotOutputs(outputsJson: string): Record<string, unknown> {
  const outputs: unknown = JSON.parse(outputsJson);
  if (outputs === null || typeof outputs !== 'object' || Array.isArray(outputs)) {
    throw new Error('Invalid snapshot contents');
  }
  return outputs as Record<string, unknown>;
}

const hasSnapshotValue = (value: unknown): boolean => {
  if (value == null || value === '') return false;
  if (Array.isArray(value)) return value.some(hasSnapshotValue);
  if (typeof value === 'object') return Object.values(value as Record<string, unknown>).some(hasSnapshotValue);
  return true;
};

export const compactWorkflowOutputs = (outputs: Record<number, unknown>) => {
  const compact: Record<string, unknown> = {};

  for (const [step, value] of Object.entries(outputs)) {
    if (hasSnapshotValue(value)) compact[step] = value;
  }

  return compact;
};

export const getSnapshotCurrentStep = (state: DraftWorkflowState) => {
  const compactOutputs = compactWorkflowOutputs(state.outputs);
  const highestOutputStep = Object.keys(compactOutputs).reduce((highest, key) => {
    const step = Number(key);
    return Number.isFinite(step) ? Math.max(highest, step) : highest;
  }, 0);

  return Math.max(1, highestOutputStep, state.currentStep ?? 1);
};

export const buildWorkflowSnapshotPayload = (
  workflowType: string,
  caseId: string,
  state: DraftWorkflowState,
): SnapshotPayload | null => {
  const outputs = compactWorkflowOutputs(state.outputs);
  if (Object.keys(outputs).length === 0) return null;

  return {
    caseId,
    workflowType,
    outputsJson: JSON.stringify(outputs),
    currentStep: getSnapshotCurrentStep(state),
  };
};
