import { createSlice, type PayloadAction } from"@reduxjs/toolkit";
import type { TLoading } from"../../types/types";
import { isString } from"@mohamy/shared-utils";
import thunkGetAllAiJobs from"./thunk/thunkGetAllAiJobs";
import thunkCancelAiJob from"./thunk/thunkCancelAiJob";
import thunkSubmitAiJob from"./thunk/thunkSubmitAiJob";
import type { AiChargeMetadata } from './aiPointTypes';
import { isActiveAiJob } from './workflowJobMetadata';

export type AiJobStatus ='Queued' |'Processing' |'Completed' |'Failed' |'Conflict';

export type AiStepType =
 |'FactAnalysis' |'GenerateDefenses' |'AnalysisDefense' |'FinalRequirements'
 |'DefenseMemoDraft'
 |'LawsuitCaseType' |'LawsuitParties' |'LawsuitSubjects'
 |'LawsuitFacts' |'LawsuitLegalBasis' |'LawsuitRequests'
 |'Ocr'
 // Legal Warning
 |'LegalWarningClassification' |'LegalWarningBodyDraft' |'LegalWarningAssembly'
 // Ruling Analysis
 |'RulingAnalysisOperative' |'RulingAnalysisReasoning'
 |'RulingAnalysisDefectEvaluation' |'RulingAnalysisFeasibilityReport'
 // Admin Complaint
 |'AdminComplaintClassification' |'AdminComplaintFacts'
 |'AdminComplaintViolation' |'AdminComplaintRequests' |'AdminComplaintAssembly'
 // Exec Request
 |'ExecRequestClassification' |'ExecRequestDrafting' |'ExecRequestAssembly'
 // Appeal Brief
 |'AppealBriefJudgmentData' |'AppealBriefReasoningAnalysis' |'AppealBriefGrounds'
 |'AppealBriefRequests' |'AppealBriefLegalBasis' |'AppealBriefAssembly';

export type AiJob = {
  id: string;
  caseId: string;
  stepType: AiStepType;
  status: AiJobStatus;
  resultJson: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  runId?: string | number | null;
  workflowType?: string | null;
  stepNumber?: number | null;
  errorCode?: string | null;
  conflictMessage?: string | null;
  charge?: AiChargeMetadata | null;
};

type AiJobSubmission = {
  caseId: string;
  runId: string | null;
  requestId: string;
  errorMessage?: string;
};

type TAiJobsState = {
  jobs: Partial<Record<AiStepType, AiJob>>;
  submissions: Partial<Record<AiStepType, AiJobSubmission>>;
  defenseAnalysisJobs: Record<string, AiJob>;
  loading: TLoading;
  error: string | null;
  activeRunId: string | number | null;
};

const initialState: TAiJobsState = {
  jobs: {},
  submissions: {},
  defenseAnalysisJobs: {},
  loading:'idle',
  error: null,
  activeRunId: null,
};

export function readAiJobSubmission(state: TAiJobsState, caseId: string | undefined, stepType: AiStepType) {
  const submission = state.submissions[stepType];
  const runId = state.activeRunId == null ? null : String(state.activeRunId);
  return submission && submission.caseId === caseId && submission.runId === runId ? submission : undefined;
}

const aiJobsSlice = createSlice({
 name:'aiJobs',
 initialState,
 reducers: {
  upsertJob(state, action: PayloadAction<AiJob>) {
   const job = action.payload;
   // Allow AnalysisDefense jobs through even when runId doesn't match activeRunId,
   // because parallel defense analyses each have a unique runId (clientDefenseId).
   if (state.activeRunId !== null && job.runId !== undefined && job.runId !== null && String(job.runId) !== String(state.activeRunId)) {
    if (job.stepType !== 'AnalysisDefense') {
     return;
    }
   }
   state.jobs[job.stepType] = job;
   if (job.stepType === 'AnalysisDefense') {
   state.defenseAnalysisJobs[job.id] = job;
   }
   },
  setActiveRunId(state, action: PayloadAction<string | number | null>) {
  state.activeRunId = action.payload;
  },
  resetAiJobs(state) {
 state.jobs = {};
 state.submissions = {};
 state.defenseAnalysisJobs = {};
 state.loading ='idle';
 state.error = null;
 },
  clearDefenseAnalysisJobs(state) {
 state.defenseAnalysisJobs = {};
 },
  reconcileDefenseAnalysisJobs(state, action: PayloadAction<AiJob[]>) {
    for (const job of action.payload) {
      const current = state.defenseAnalysisJobs[job.id];
      if (job.stepType !== 'AnalysisDefense' || current?.caseId !== job.caseId || !isActiveAiJob(current)) continue;
      if (current.status === job.status || job.status === 'Queued') continue;

      state.defenseAnalysisJobs[job.id] = job;
      if (state.jobs.AnalysisDefense?.id === job.id) state.jobs.AnalysisDefense = job;
    }
  },
 },
 extraReducers: (builder) => {
 builder
 .addCase(thunkGetAllAiJobs.pending, (state) => {
 state.loading ='pending';
 state.error = null;
 })
 .addCase(thunkGetAllAiJobs.fulfilled, (state, action) => {
  state.loading ='succeeded';
  state.jobs = {};
  for (const job of action.payload) {
  state.jobs[job.stepType] = job;
  if (job.stepType === 'AnalysisDefense') {
    state.defenseAnalysisJobs[job.id] = job;
  }
  }
  })
 .addCase(thunkGetAllAiJobs.rejected, (state, action) => {
 state.loading ='failed';
 if (isString(action.payload)) state.error = action.payload;
 })
 .addCase(thunkSubmitAiJob.pending, (state, action) => {
  const { caseId, stepType, runId } = action.meta.arg;
  const effectiveRunId = runId ?? state.activeRunId;
  state.submissions[stepType] = {
    caseId,
    runId: effectiveRunId == null ? null : String(effectiveRunId),
    requestId: action.meta.requestId,
  };
 })
 .addCase(thunkSubmitAiJob.fulfilled, (state, action) => {
 const stepType = action.meta.arg.stepType;
 if (state.submissions[stepType]?.requestId === action.meta.requestId) delete state.submissions[stepType];
 state.jobs[action.payload.stepType] = action.payload;
 })
 .addCase(thunkCancelAiJob.fulfilled, (state, action) => {
 state.jobs[action.payload.stepType] = action.payload;
 })
 .addCase(thunkSubmitAiJob.rejected, (state, action) => {
 const message = isString(action.payload) ? action.payload : null;
 if (message !== null) state.error = message;
 const stepType = action.meta.arg.stepType;
 const submission = state.submissions[stepType];
 if (submission?.requestId !== action.meta.requestId) return;
 if (action.meta.aborted) delete state.submissions[stepType];
 else submission.errorMessage = message || 'تعذّر بدء المرحلة. أعد المحاولة.';
 })
 .addCase(thunkCancelAiJob.rejected, (state, action) => {
 if (isString(action.payload)) state.error = action.payload;
 });
 },
});

export const { upsertJob, resetAiJobs, setActiveRunId, clearDefenseAnalysisJobs, reconcileDefenseAnalysisJobs } = aiJobsSlice.actions;
export default aiJobsSlice.reducer;
