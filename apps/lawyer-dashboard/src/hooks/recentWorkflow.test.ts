import { beforeEach, describe, expect, it } from 'vitest';
import { forgetCompletedWorkflow, recentWorkflows, readRecentWorkflow, rememberWorkflow, type RecentWorkflow } from './recentWorkflow';

const userId = 'test-lawyer';
const memo: RecentWorkflow = {
  caseId: '104',
  caseName: 'قضية أحمد حسن',
  route: 'defense-memo',
  runId: '104',
  step: 4,
  stepName: 'المذكرة النهائية',
  savedAt: '2026-12-09T08:00:00Z',
};
const approvedAt = '2026-12-09T08:05:00Z';

describe('recent drafts after approval', () => {
  beforeEach(() => localStorage.clear());

  it('lists a single draft per case for this lawyer, newest first', () => {
    const older = { ...memo, caseId: '105', savedAt: '2026-12-08T18:00:00Z' };
    rememberWorkflow(userId, older);
    rememberWorkflow(userId, memo);
    rememberWorkflow('different-lawyer', { ...memo, caseId: '106' });
    expect(recentWorkflows(userId)).toEqual([memo, older]);
    expect(recentWorkflows(undefined)).toEqual([]);
    forgetCompletedWorkflow(userId, memo, approvedAt);
    expect(recentWorkflows(userId)).toEqual([older]);
  });

  it('resumes the latest remaining draft after the visible memo is approved', () => {
    const appeal = { ...memo, caseId: '105', route: 'appeal-brief', runId: 'appeal-105', savedAt: '2026-12-08T18:00:00Z' };
    rememberWorkflow(userId, appeal);
    rememberWorkflow(userId, memo);

    forgetCompletedWorkflow(userId, memo, approvedAt);

    expect(readRecentWorkflow(userId)).toEqual(appeal);
    expect(readRecentWorkflow(userId, memo.caseId)).toBeNull();
  });

  it('keeps a newer memo saved under the same run ID', () => {
    const newerMemo = { ...memo, savedAt: '2026-12-09T08:10:00Z' };
    rememberWorkflow(userId, newerMemo);

    forgetCompletedWorkflow(userId, memo, approvedAt);

    expect(readRecentWorkflow(userId)).toEqual(newerMemo);
    expect(readRecentWorkflow(userId, memo.caseId)).toEqual(newerMemo);
  });
});
