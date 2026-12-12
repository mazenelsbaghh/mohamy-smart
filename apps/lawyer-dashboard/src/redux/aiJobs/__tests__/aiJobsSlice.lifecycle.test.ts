import { describe, it, expect, beforeEach } from 'vitest';
import reducer, {
  readAiJobSubmission,
  reconcileDefenseAnalysisJobs,
  resetAiJobs,
  upsertJob,
  setActiveRunId,
  type AiJob,
} from '../aiJobsSlice';
import thunkSubmitAiJob from '../thunk/thunkSubmitAiJob';

type AiJobsState = ReturnType<typeof reducer>;

function makeInitialStateWithRun(runId: string): AiJobsState {
  const base = reducer(undefined, { type: '__INIT__' });
  return reducer(base, setActiveRunId(runId));
}

function makeJob(overrides: Partial<AiJob> & { stepType: AiJob['stepType']; runId: string }): AiJob {
  return {
    id: overrides.id ?? 'job-1',
    caseId: overrides.caseId ?? 'case-1',
    stepType: overrides.stepType,
    status: overrides.status ?? 'Queued',
    resultJson: overrides.resultJson ?? null,
    errorMessage: overrides.errorMessage ?? null,
    createdAt: overrides.createdAt ?? new Date().toISOString(),
    completedAt: overrides.completedAt ?? null,
    runId: overrides.runId,
  };
}

describe('aiJobsSlice resume lifecycle', () => {
  let state: AiJobsState;

  beforeEach(() => {
    state = makeInitialStateWithRun('run-A');
  });

  it('resume should keep active queued request attached to same run', () => {
    const queuedJob = makeJob({
      id: 'job-queued',
      stepType: 'AdminComplaintClassification',
      status: 'Queued',
      runId: 'run-A',
    });

    state = reducer(state, upsertJob(queuedJob));

    expect(state.jobs.AdminComplaintClassification).toBeDefined();
    expect(state.jobs.AdminComplaintClassification?.status).toBe('Queued');
    expect(state.jobs.AdminComplaintClassification?.id).toBe('job-queued');
  });

  it('resume should keep active processing request attached to same run', () => {
    const processingJob = makeJob({
      id: 'job-processing',
      stepType: 'AdminComplaintFacts',
      status: 'Processing',
      runId: 'run-A',
    });

    state = reducer(state, upsertJob(processingJob));

    expect(state.jobs.AdminComplaintFacts).toBeDefined();
    expect(state.jobs.AdminComplaintFacts?.status).toBe('Processing');
    expect(state.jobs.AdminComplaintFacts?.id).toBe('job-processing');
  });

  it('upsertJob during resume should reject jobs from different run', () => {
    state = reducer(state, upsertJob(makeJob({
      id: 'job-valid',
      stepType: 'AdminComplaintClassification',
      status: 'Completed',
      runId: 'run-A',
    })));

    expect(state.jobs.AdminComplaintClassification).toBeDefined();

    state = reducer(state, upsertJob(makeJob({
      id: 'job-stale',
      stepType: 'AdminComplaintClassification',
      status: 'Completed',
      runId: 'run-B',
    })));

    expect(state.jobs.AdminComplaintClassification?.id).toBe('job-valid');
  });

  it('reconciles only tracked defense jobs and keeps results already received from the hub', () => {
    const first = makeJob({ id: 'first', stepType: 'AnalysisDefense', status: 'Processing', runId: 'defense-A' });
    const second = makeJob({ id: 'second', stepType: 'AnalysisDefense', status: 'Completed', runId: 'defense-B' });
    state = reducer(state, upsertJob(second));
    state = reducer(state, upsertJob(first));

    state = reducer(state, reconcileDefenseAnalysisJobs([
      { ...first, status: 'Completed', resultJson: '{"defenseId":"defense-A"}' },
      { ...second, status: 'Processing' },
      { ...first, id: 'untracked', status: 'Completed' },
    ]));

    expect(state.defenseAnalysisJobs.first.status).toBe('Completed');
    expect(state.jobs.AnalysisDefense).toEqual(state.defenseAnalysisJobs.first);
    expect(state.defenseAnalysisJobs.second).toEqual(second);
    expect(state.defenseAnalysisJobs.untracked).toBeUndefined();
  });

  it('keeps a rejected submission on its own stage until the lawyer retries', () => {
    const stepType = 'LegalWarningClassification' as const;
    const request = { caseId: 'case-1', stepType, inputJson: '{}' };
    const message = 'رصيد النقاط غير كافٍ لتشغيل هذا الطلب.';
    state = reducer(state, thunkSubmitAiJob.pending('initial', request));
    state = reducer(state, thunkSubmitAiJob.rejected(null, 'initial', request, message));

    expect(readAiJobSubmission(state, 'case-1', stepType)?.errorMessage).toBe(message);
    expect(readAiJobSubmission(state, 'case-2', stepType)).toBeUndefined();
    expect(readAiJobSubmission(state, 'case-1', 'LegalWarningBodyDraft')).toBeUndefined();
    expect(state.jobs[stepType]).toBeUndefined();

    state = reducer(state, thunkSubmitAiJob.pending('retry', request));
    expect(readAiJobSubmission(state, 'case-1', stepType)?.errorMessage).toBeUndefined();
    state = reducer(state, thunkSubmitAiJob.fulfilled(makeJob({ stepType, runId: 'run-A' }), 'retry', request));
    expect(readAiJobSubmission(state, 'case-1', stepType)).toBeUndefined();
    expect(state.jobs[stepType]?.status).toBe('Queued');
  });

  it('ignores a late submission error from a run the lawyer has left', () => {
    const stepType = 'AdminComplaintClassification' as const;
    const request = { caseId: 'case-1', stepType, inputJson: '{}' };
    state = reducer(state, thunkSubmitAiJob.pending('old', request));
    state = reducer(state, resetAiJobs());
    state = reducer(state, setActiveRunId('run-B'));
    state = reducer(state, thunkSubmitAiJob.pending('current', request));
    state = reducer(state, thunkSubmitAiJob.rejected(null, 'old', request, 'الخطأ السابق'));

    const current = readAiJobSubmission(state, request.caseId, stepType);
    expect(current?.runId).toBe('run-B');
    expect(current?.errorMessage).toBeUndefined();
  });
});
