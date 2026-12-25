import { expect, it } from 'vitest';
import { isSameWorkflowType, isWorkflowSnapshotFor } from './workflowSnapshotUtils';

it('opens older defence memo versions as defence memos only', () => {
  const record = { id: 1, caseId: 'C', workflowType: 'DefenseMemo', outputsJson: '{}', currentStep: 1, label: null, createdAt: '' };
  expect(isWorkflowSnapshotFor(record, { id: 1, caseId: 'c', workflowType: 'defense-memo' })).toBe(true);
  expect(isWorkflowSnapshotFor(record, { id: 1, caseId: 'c', workflowType: 'appeal-brief' })).toBe(false);
  expect(isSameWorkflowType(undefined, undefined)).toBe(false);
});
