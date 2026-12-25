import type { PayloadAction, UnknownAction } from'@reduxjs/toolkit';
import { createWorkflowSlice } from'../shared/createWorkflowSlice';
import { createWorkflowThunks } from'../shared/createWorkflowThunks';
import { createAsyncThunk } from'@reduxjs/toolkit';
import api from'../../APIs/api';
import { axiosErrorHandler } from"@mohamy/shared-api";
import type { IWorkflowDto, IWorkflowThunks } from '../shared/createWorkflowThunks';
import type { ActiveStageRequest, WorkflowLifecycleSummary } from '../../types/workflowLifecycle';
import type { AiJob } from '../aiJobs/aiJobsSlice';
import { isActiveAiJob, workflowMatchesFilter, WORKFLOW_STEP_METADATA } from '../aiJobs/workflowJobMetadata';
import { clearCurrentMemoExclusions } from './memoExclusionStorage';

export type ParallelDefenseTracking = {
 caseId: string;
 runId: string | number | null;
 isRunning: boolean;
 totalDefenses: number;
 completedCount: number;
 failedCount: number;
 defenseJobMap: Record<string, string>;
};

type SmartAnalysisExtraState = {
 parallelDefenseTracking: ParallelDefenseTracking | null;
};

export type {
 TDefense,
 TDefenses,
 TFactAnalysis,
 TFinalRequirements,
 TFinalRequirementsWrapper,
 TDefenseMemorandum,
 TAnalysisDefenses,
} from'../shared/workflowTypes';

import type { TFactAnalysis, TDefenses, TDefense, TFinalRequirementsWrapper, TAnalysisDefenses } from'../shared/workflowTypes';

const smartAnalysisBaseThunks = createWorkflowThunks('SmartAnalysis');

type SmartAnalysisSummary = {
 caseId: string;
 step1Output?: unknown;
 step2Output?: unknown;
 step3Output?: unknown;
 step4Output?: unknown;
 step5Output?: unknown;
 lastSavedAt?: string | null;
};

type SmartAnalysisLifecyclePayload = WorkflowLifecycleSummary & {
 step1Output?: unknown;
 step2Output?: unknown;
 step3Output?: unknown;
 step4Output?: unknown;
 step5Output?: unknown;
};

const newRunId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const mapSmartAnalysisSummaryToLifecycle = (
 caseId: string,
 summary: Partial<SmartAnalysisSummary>,
 runId = caseId,
 activeRequests: ActiveStageRequest[] = [],
): SmartAnalysisLifecyclePayload => {
 const outputs = [
  summary.step1Output,
  summary.step2Output,
  summary.step3Output,
  summary.step4Output,
  summary.step5Output,
 ];
 const highestStep = outputs.reduce<number>((highest, value, index) => (
  value !== null && value !== undefined && value !== '' ? index + 1 : highest
 ), 0);
 const now = new Date().toISOString();

 return {
  runId,
  caseId,
  workflowType: 'SmartAnalysis',
  status: highestStep >= 5 ? 'Completed' : 'InProgress',
  createdAt: summary.lastSavedAt ?? now,
  updatedAt: summary.lastSavedAt ?? now,
  currentAccessibleStep: highestStep,
  lastCompletedStep: highestStep,
  isReadOnly: false,
  activeRequests,
  stageConflicts: [],
  canStart: highestStep === 0,
  canResumeCurrent: highestStep > 0 && highestStep < 5,
  canStartNew: highestStep > 0,
  currentRunCreatedAt: summary.lastSavedAt ?? null,
  step1Output: summary.step1Output,
  step2Output: summary.step2Output,
  step3Output: summary.step3Output,
  step4Output: summary.step4Output,
  step5Output: summary.step5Output,
 };
};

const mapSmartAnalysisJobsToActiveRequests = (jobs: AiJob[], runId: string | number): ActiveStageRequest[] =>
 jobs
  .filter((job) => {
   if (!isActiveAiJob(job)) return false;
   if (!workflowMatchesFilter(job, 'SmartAnalysis')) return false;
   return job.runId == null || String(job.runId) === String(runId);
  })
  .map((job) => ({
   requestId: job.id,
   stepNumber: job.stepNumber ?? WORKFLOW_STEP_METADATA[job.stepType]?.stepNumber ?? 1,
   stepType: job.stepType,
   status: job.status,
   createdAt: job.createdAt,
  }));

const startNewSmartAnalysisRun = createAsyncThunk<WorkflowLifecycleSummary, { caseId: string }>(
 'smartAnalysis/startNewRun',
 async ({ caseId }, { rejectWithValue }) => {
  try {
   await api.post(`/SmartAnalysis/${caseId}/abandon`);
   clearCurrentMemoExclusions(caseId);
   return mapSmartAnalysisSummaryToLifecycle(caseId, {}, newRunId());
  } catch (error) {
   return rejectWithValue(axiosErrorHandler(error));
  }
 }
);

const resumeSmartAnalysisRun = createAsyncThunk<WorkflowLifecycleSummary, { caseId: string }>(
 'smartAnalysis/resumeCurrentRun',
 async ({ caseId }, { rejectWithValue }) => {
  try {
   const res = await api.get(`/SmartAnalysis/case/${caseId}`);
   const runId = caseId;
   let activeRequests: ActiveStageRequest[] = [];
   try {
    const jobsRes = await api.get(`/cases/${caseId}/ai-jobs?workflowType=SmartAnalysis`);
    const jobs = (jobsRes.data?.data ?? []) as AiJob[];
    activeRequests = mapSmartAnalysisJobsToActiveRequests(jobs, runId);
   } catch { /* active jobs are best-effort on resume */ }
   return mapSmartAnalysisSummaryToLifecycle(caseId, res.data.data as Partial<SmartAnalysisSummary>, runId, activeRequests);
  } catch (error) {
   return rejectWithValue(axiosErrorHandler(error));
  }
 }
);

const startSmartAnalysisWorkflow = createAsyncThunk<IWorkflowDto, { caseId: string }>(
 'smartAnalysis/startWorkflow',
 async ({ caseId }: { caseId: string }) => ({
 id: undefined,
 caseId,
 currentStep: 1,
	 status:'InProgress',
	 createdAt: new Date().toISOString(),
	 runId: caseId,
	 currentAccessibleStep: 0,
	 lastCompletedStep: 0,
	 })
	);

export const smartAnalysisThunks: IWorkflowThunks = {
	 ...smartAnalysisBaseThunks,
	 startWorkflow: startSmartAnalysisWorkflow,
  startNewRun: startNewSmartAnalysisRun,
  resumeCurrentRun: resumeSmartAnalysisRun,
	};

export const thunkGetDefenseAnalysis = createAsyncThunk('smartAnalysis/getDefenseAnalysis',
 async ({ defenseId }: { defenseId: string }, { rejectWithValue }) => {
 try {
 const res = await api.get(`/SmartAnalysis/defense-analysis/${defenseId}`);
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkCreateDefense = createAsyncThunk('smartAnalysis/createDefense',
 async ({ caseId, defenseTitle, type }: { caseId: string; defenseTitle: string; type: string }, { rejectWithValue }) => {
 try {
 const res = await api.post('/SmartAnalysis/defenses', {
 caseId,
 defenseTitle,
 type,
 });
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkUpdateDefenseTitle = createAsyncThunk('smartAnalysis/updateDefenseTitle',
 async ({ defenseId, defenseTitle }: { defenseId: string; defenseTitle: string }, { rejectWithValue }) => {
 try {
 const res = await api.put(`/SmartAnalysis/defenses/${defenseId}`, {
 defenseTitle,
 });
 return res.data.data;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const thunkDeleteDefense = createAsyncThunk('smartAnalysis/deleteDefense',
 async ({ defenseId }: { defenseId: string }, { rejectWithValue }) => {
 try {
 await api.delete(`/SmartAnalysis/defenses/${defenseId}`);
 return defenseId;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

export const abandonSmartAnalysisWorkflow = createAsyncThunk('smartAnalysis/abandonWorkflow',
 async (caseId: string, { rejectWithValue }) => {
 try {
 await api.post(`/SmartAnalysis/${caseId}/abandon`);
 return caseId;
 } catch (error) {
 return rejectWithValue(axiosErrorHandler(error));
 }
 }
);

// Unified Slice
const emptyDefenses = (): NonNullable<TDefenses> => ({
 defensesFormal: [],
 defensesSubstantive: [],
 defensesEvidentiary: [],
});

const removeDefenseFromGroups = (defenses: NonNullable<TDefenses>, defenseId: string) => {
 defenses.defensesFormal = defenses.defensesFormal.filter((d) => d.id !== defenseId);
 defenses.defensesSubstantive = defenses.defensesSubstantive.filter((d) => d.id !== defenseId);
 defenses.defensesEvidentiary = defenses.defensesEvidentiary.filter((d) => d.id !== defenseId);
};

const analysisText = (value: unknown) => typeof value === 'string' ? value : '';
const analysisTextList = (value: unknown) =>
 Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim())) : [];
const analysisRecordList = (value: unknown) =>
 Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> =>
  entry !== null && typeof entry === 'object' && !Array.isArray(entry)) : [];

function readFactAnalysis(result: unknown): TFactAnalysis {
 if (!result || typeof result !== 'object') return null;
 const raw = result as Record<string, unknown>;
 const characterization = (raw.potentialLegalCharacterization ?? raw.potential_legal_characterization ?? {}) as Record<string, unknown>;
 const legalFactsSummary = analysisTextList(raw.legalFactsSummary ?? raw.legal_facts_summary);
 const defendantsPositions = analysisRecordList(raw.defendantsPositions ?? raw.defendants_positions ??
  raw.opposingPartiesPositions ?? raw.opposing_parties_positions).map(party => ({
  defendantName: analysisText(party.defendantName ?? party.defendant_name ?? party.partyName ?? party.party_name),
  relationshipToClient: analysisText(party.relationshipToClient ?? party.relationship_to_client),
  positionSummary: analysisText(party.positionSummary ?? party.position_summary),
 })).filter(party => Object.values(party).some(text => text.trim()));
 const evidenceMap = analysisRecordList(raw.evidenceMap ?? raw.evidence_map).map(evidence => ({
  source: analysisText(evidence.source),
  proves: analysisText(evidence.proves),
  doesNotProve: analysisText(evidence.doesNotProve ?? evidence.does_not_prove),
  limitations: analysisText(evidence.limitations),
 })).filter(evidence => Object.values(evidence).some(text => text.trim()));
 const legalAndTechnicalReviewPoints = analysisTextList(raw.legalAndTechnicalReviewPoints ?? raw.legal_and_technical_review_points);
 const potentialLegalCharacterization = {
  chargeDescription: analysisText(characterization.chargeDescription ?? characterization.charge_description),
  elementsReliedUpon: analysisTextList(characterization.elementsReliedUpon ?? characterization.elements_relied_upon),
  elementsLackingProof: analysisTextList(characterization.elementsLackingProof ?? characterization.elements_lacking_proof),
 };
 if (!legalFactsSummary.length && !defendantsPositions.length && !evidenceMap.length && !legalAndTechnicalReviewPoints.length &&
     !potentialLegalCharacterization.chargeDescription.trim() && !potentialLegalCharacterization.elementsReliedUpon.length &&
     !potentialLegalCharacterization.elementsLackingProof.length) return null;

 return {
  caseType: analysisText(raw.caseType ?? raw.case_type),
  caseNumber: analysisText(raw.caseNumber ?? raw.case_number),
  courtName: analysisText(raw.courtName ?? raw.court_name),
  legalFactsSummary,
  defendantsPositions,
  evidenceMap,
  legalAndTechnicalReviewPoints,
  potentialLegalCharacterization,
 };
}

function readMemoHtml(output: unknown): string {
 if (typeof output === 'string') return output;
 if (!output || typeof output !== 'object') return '';
 const memo = output as { memoHtml?: unknown; MemoHtml?: unknown };
 const html = memo.memoHtml ?? memo.MemoHtml;
 return typeof html === 'string' ? html : '';
}

export const smartAnalysisSlice = createWorkflowSlice<{
 1?: TFactAnalysis;
 2?: TDefenses;
 3?: TAnalysisDefenses; // Depending on how the backend mapped it.
 4?: TFinalRequirementsWrapper;
 5?: string; // Defense Memo Draft
 appliedReview?: string | null;
 approvedAt?: string | null;
}>({
 name:'smartAnalysis',
 initialOutputs: {
 1: null,
 2: null,
 3: null,
 4: null,
 5:'',
 },
 thunks: smartAnalysisThunks,
 stepHydrators: {
 1: (state, result) => {
 state.outputs[1] = readFactAnalysis(result);
 },
 2: (state, result) => {
 if (!result) { state.outputs[2] = null; return; }
 const r = result as Record<string, unknown>;
 const normalizeDefense = (d: Record<string, unknown>): TDefense => ({
 id: (d.id ??'') as string,
 defenseTitle: (d.defenseTitle ?? d.defense_title ??'') as string,
 basisFromCase: (d.basisFromCase ?? d.basis_from_case ??'') as string,
 scope: (d.scope ??'') as string,
 strength: (d.strength ??'Medium') as TDefense['strength'],
 });
 state.outputs[2] = {
 defensesFormal: ((r.defensesFormal ?? r.defenses_formal ?? []) as Record<string, unknown>[]).map(normalizeDefense),
 defensesSubstantive: ((r.defensesSubstantive ?? r.defenses_substantive ?? []) as Record<string, unknown>[]).map(normalizeDefense),
 defensesEvidentiary: ((r.defensesEvidentiary ?? r.defenses_evidentiary ?? []) as Record<string, unknown>[]).map(normalizeDefense),
 } as TDefenses;
 },
 3: (state, result) => {
 const r = result as Record<string, unknown> | null;
 const currentCache = state.outputs[3] || {};

 if (Array.isArray(r)) {
 for (const item of r as Record<string, unknown>[]) {
 const defenseId = (item.defenseId ?? item.defense_id) as string | undefined;
 if (!defenseId) continue;

 const rawJson = (item.explanationJson ?? item.explanation_json) as string | undefined;
 if (!rawJson) continue;

 let parsed: Record<string, unknown>;
 try {
 const obj = JSON.parse(rawJson);
 parsed = typeof obj ==='object' && obj !== null ? obj as Record<string, unknown> : {};
 } catch {
 continue;
 }

 const memo = (parsed.memorandum ?? parsed.explanation) as Record<string, unknown> | undefined;
 if (!memo) continue;

 (currentCache as Record<string, unknown>)[defenseId] = {
 introduction: (memo.introduction ??'') as string,
 factualBasis: (memo.factualBasis ?? memo.factual_basis ??'') as string,
 legalTextsFull: ((memo.legalTextsFull ?? memo.legal_texts_full ?? []) as Record<string, unknown>[]).map((t) => ({
 lawName: (t.lawName ?? t.law_name ??'') as string,
 articleNumber: (t.articleNumber ?? t.article_number ??'') as string,
 fullText: (t.fullText ?? t.full_text ??'') as string
 })),
 legalTextsUnavailableReason: (memo.legalTextsUnavailableReason ?? memo.legal_texts_unavailable_reason ??'') as string,
 linkingTextsToFacts: (memo.linkingTextsToFacts ?? memo.linking_texts_to_facts ??'') as string,
 cassationPrecedentsFull: ((memo.cassationPrecedentsFull ?? memo.cassation_precedents_full ?? []) as Record<string, unknown>[]).map((p) => ({
 appealNumber: (p.appealNumber ?? p.appeal_number ??'') as string,
 judicialYear: (p.judicialYear ?? p.judicial_year ??'') as string,
 sessionDate: (p.sessionDate ?? p.session_date ??'') as string,
 fullText: (p.fullText ?? p.full_text ??'') as string
 })),
 cassationPrecedentsUnavailableReason: (memo.cassationPrecedentsUnavailableReason ?? memo.cassation_precedents_unavailable_reason ??'') as string,
 legalApplication: (memo.legalApplication ?? memo.legal_application ??'') as string,
 counterArgumentsAndResponse: (memo.counterArgumentsAndResponse ?? memo.counter_arguments_and_response ??'') as string,
 legalEffectOfAcceptance: (memo.legalEffectOfAcceptance ?? memo.legal_effect_of_acceptance ??'') as string,
 strengthsAndRisks: (memo.strengthsAndRisks ?? memo.strengths_and_risks ??'') as string
 };
 }
 state.outputs[3] = currentCache;
 return;
 }

 if (r && (r.clientDefenseId || r.client_defense_id || r.defenseId || r.defense_id)) {
 const defenseId = (r.clientDefenseId ?? r.client_defense_id ?? r.defenseId ?? r.defense_id) as string;
 const memo = (r.memorandum || r.explanation) as Record<string, unknown> | undefined;
 if (memo) {
 state.outputs[3] = {
 ...currentCache,
 [defenseId]: {
 introduction: (memo.introduction ??'') as string,
 factualBasis: (memo.factualBasis ?? memo.factual_basis ??'') as string,
 legalTextsFull: ((memo.legalTextsFull ?? memo.legal_texts_full ?? []) as Record<string, unknown>[]).map((t) => ({
 lawName: (t.lawName ?? t.law_name ??'') as string,
 articleNumber: (t.articleNumber ?? t.article_number ??'') as string,
 fullText: (t.fullText ?? t.full_text ??'') as string
 })),
 legalTextsUnavailableReason: (memo.legalTextsUnavailableReason ?? memo.legal_texts_unavailable_reason ??'') as string,
 linkingTextsToFacts: (memo.linkingTextsToFacts ?? memo.linking_texts_to_facts ??'') as string,
 cassationPrecedentsFull: ((memo.cassationPrecedentsFull ?? memo.cassation_precedents_full ?? []) as Record<string, unknown>[]).map((p) => ({
 appealNumber: (p.appealNumber ?? p.appeal_number ??'') as string,
 judicialYear: (p.judicialYear ?? p.judicial_year ??'') as string,
 sessionDate: (p.sessionDate ?? p.session_date ??'') as string,
 fullText: (p.fullText ?? p.full_text ??'') as string
 })),
 cassationPrecedentsUnavailableReason: (memo.cassationPrecedentsUnavailableReason ?? memo.cassation_precedents_unavailable_reason ??'') as string,
 legalApplication: (memo.legalApplication ?? memo.legal_application ??'') as string,
 counterArgumentsAndResponse: (memo.counterArgumentsAndResponse ?? memo.counter_arguments_and_response ??'') as string,
 legalEffectOfAcceptance: (memo.legalEffectOfAcceptance ?? memo.legal_effect_of_acceptance ??'') as string,
 strengthsAndRisks: (memo.strengthsAndRisks ?? memo.strengths_and_risks ??'') as string
 }
 };
 }
 }
 },
 4: (state, result) => {
 if (!result) { state.outputs[4] = null; return; }
 const r = result as Record<string, unknown>;
 const prayers = r.finalPrayers ?? r.final_prayers ?? r.FinalPrayers;
 if (!Array.isArray(prayers)) { state.outputs[4] = null; return; }
 const finalPrayers = prayers.flatMap((prayer: Record<string, unknown> | null, index) => {
   const savedId = prayer?.id ?? prayer?.Id;
   const requestText = prayer?.requestText ?? prayer?.request_text ?? prayer?.RequestText;
   const requestLevel = prayer?.requestLevel ?? prayer?.request_level ?? prayer?.RequestLevel;
   if (typeof requestText !== 'string' || !requestText.trim()) return [];
   const id = typeof savedId === 'string' && savedId.trim() ? savedId : `legacy-request-${index}`;
   return [{ id, requestText, requestLevel: typeof requestLevel === 'string' ? requestLevel : '' }];
 });
 state.outputs[4] = finalPrayers.length ? { finalPrayers } : null;
 },
 5: (state, result) => {
 state.outputs.approvedAt = null;
 if (!result) { state.outputs[5] =''; return; }
 if (typeof result ==='string') { state.outputs[5] = result; return; }
 const r = result as Record<string, unknown>;
 state.outputs.appliedReview = typeof r.appliedReview === "string" ? r.appliedReview : null;
 if (r.isApproved === true) state.outputs.approvedAt = typeof r.approvedAt === 'string' ? r.approvedAt : state.lastSavedAt;
 state.outputs[5] = readMemoHtml(r);
 },
 },
 reducers: {
 updateDefenseTitle: (state, action: PayloadAction<{ defenseId: string; title: string }>) => {
 const defenses = state.outputs[2];
 if (!defenses) return;
 const all = [...defenses.defensesFormal, ...defenses.defensesSubstantive, ...defenses.defensesEvidentiary];
 const target = all.find((d) => d.id === action.payload.defenseId);
 if (!target) return;
 target.defenseTitle = action.payload.title;
 state.outputs[4] = null;
 state.outputs[5] = '';
 },
 deleteDefense: (state, action: PayloadAction<{ caseId: string; defenseId: string }>) => {
 const defenses = state.outputs[2];
 if (!defenses || (state.caseId && state.caseId !== action.payload.caseId)) return;
 removeDefenseFromGroups(defenses, action.payload.defenseId);
 if (state.outputs[3]) delete state.outputs[3][action.payload.defenseId];
 state.outputs[4] = null;
 state.outputs[5] = '';
 },
  addDefense: (state, action: PayloadAction<TDefense & { type?: string }>) => {
  const defenses = state.outputs[2] ?? emptyDefenses();
  const typeLower = action.payload.type?.toLowerCase();
  if (typeLower === 'formal') {
    defenses.defensesFormal.push(action.payload);
  } else if (typeLower === 'evidentiary') {
    defenses.defensesEvidentiary.push(action.payload);
  } else {
    defenses.defensesSubstantive.push(action.payload);
  }
  state.outputs[2] = defenses;
  state.outputs[4] = null;
  state.outputs[5] = '';
  },
 restoreWorkflowSnapshot: (state, action: PayloadAction<{
 outputs: {
 1?: TFactAnalysis | null;
 2?: TDefenses;
 3?: TAnalysisDefenses;
 4?: TFinalRequirementsWrapper;
 5?: string;
 appliedReview?: string | null;
 approvedAt?: string | null;
 };
 currentStep?: number;
 lastSavedAt?: string | null;
 snapshotId?: number;
 snapshotLabel?: string | null;
 readOnly?: boolean;
 }>) => {
 const highestOutputStep = Object.entries(action.payload.outputs as Record<string, unknown>).reduce((highest, [key, value]) => {
 const step = Number(key);
 if (!Number.isFinite(step) || value == null || value === '') return highest;
 if (typeof value === 'object' && Object.keys(value as object).length === 0) return highest;
 return Math.max(highest, step);
 }, 0);
 state.workflowId = null;
 state.caseId = state.caseId ?? null;
 state.currentStep = action.payload.currentStep ?? 5;
 state.currentAccessibleStep = highestOutputStep;
 state.lastCompletedStep = highestOutputStep;
 state.status = action.payload.readOnly === false ? "InProgress" : "Completed";
 state.lastSavedAt = action.payload.lastSavedAt ?? null;
 state.snapshotId = action.payload.snapshotId ?? null;
 state.snapshotLabel = action.payload.snapshotLabel ?? null;
 state.isReadOnly = action.payload.readOnly ?? true;
 state.outputs[1] = readFactAnalysis(action.payload.outputs[1]);
 state.outputs[2] = action.payload.outputs[2] ?? null;
 state.outputs[3] = action.payload.outputs[3] ?? null;
 state.outputs[4] = action.payload.outputs[4] ?? null;
 state.outputs[5] = action.payload.outputs[5] ??'';
 state.outputs.appliedReview = action.payload.outputs.appliedReview ?? null;
 state.outputs.approvedAt = action.payload.readOnly === false ? null : action.payload.outputs.approvedAt ?? null;
 },
 clearDefenseAnalysis: (state, action: PayloadAction<{ defenseId: string }>) => {
 if (state.outputs[3]) delete state.outputs[3][action.payload.defenseId];
 state.outputs[4] = null;
 state.outputs[5] = '';
 },
  startParallelDefenseTracking: (state, action: PayloadAction<Pick<ParallelDefenseTracking, 'caseId' | 'runId' | 'defenseJobMap'>>) => {
  if (state.caseId !== action.payload.caseId || state.runId !== action.payload.runId || state.isReadOnly) return;
  const ext = state as unknown as SmartAnalysisExtraState;
  ext.parallelDefenseTracking = {
  ...action.payload,
  isRunning: true,
  totalDefenses: Object.keys(action.payload.defenseJobMap).length,
  completedCount: 0,
  failedCount: 0,
  };
  },
  incrementParallelDefenseCompleted: (state) => {
  const ext = state as unknown as SmartAnalysisExtraState;
  if (!ext.parallelDefenseTracking) return;
  ext.parallelDefenseTracking.completedCount += 1;
  if (ext.parallelDefenseTracking.completedCount + ext.parallelDefenseTracking.failedCount >= ext.parallelDefenseTracking.totalDefenses) {
  ext.parallelDefenseTracking.isRunning = false;
  }
  },
  incrementParallelDefenseFailed: (state) => {
  const ext = state as unknown as SmartAnalysisExtraState;
  if (!ext.parallelDefenseTracking) return;
  ext.parallelDefenseTracking.failedCount += 1;
  if (ext.parallelDefenseTracking.completedCount + ext.parallelDefenseTracking.failedCount >= ext.parallelDefenseTracking.totalDefenses) {
  ext.parallelDefenseTracking.isRunning = false;
  }
  },
   setParallelDefenseCounts: (state, action: PayloadAction<{ completedCount: number; failedCount: number }>) => {
   const ext = state as unknown as SmartAnalysisExtraState;
   if (!ext.parallelDefenseTracking) return;
   ext.parallelDefenseTracking.completedCount = action.payload.completedCount;
   ext.parallelDefenseTracking.failedCount = action.payload.failedCount;
   if (action.payload.completedCount + action.payload.failedCount >= ext.parallelDefenseTracking.totalDefenses) {
   ext.parallelDefenseTracking.isRunning = false;
   }
   },
   clearParallelDefenseTracking: (state) => {
   const ext = state as unknown as SmartAnalysisExtraState;
   ext.parallelDefenseTracking = null;
   },
 },
 maxSteps: 5,
});

export const {
 hydrateStep,
 resetWorkflow: resetAnalysis,
 updateDefenseTitle,
 deleteDefense,
 addDefense,
 restoreWorkflowSnapshot,
 clearDefenseAnalysis,
 setCurrentAccessibleStep,
 setLastCompletedStep,
  startParallelDefenseTracking,
  incrementParallelDefenseCompleted,
  incrementParallelDefenseFailed,
  setParallelDefenseCounts,
  clearParallelDefenseTracking,
} = smartAnalysisSlice.actions;

type SmartAnalysisState = ReturnType<typeof smartAnalysisSlice.reducer> & {
 memoSaveRequestId?: string;
 savedMemo?: { id: string; memoHtml: string; createdAt: string };
};

export default function smartAnalysisReducer(state: SmartAnalysisState | undefined, action: UnknownAction): SmartAnalysisState {
 const next: SmartAnalysisState = smartAnalysisSlice.reducer(state, action);
 const { saveDraftStep, getWorkflow, startWorkflow, resumeCurrentRun } = smartAnalysisThunks;

 if (getWorkflow.fulfilled.match(action) || startWorkflow.fulfilled.match(action) || resumeCurrentRun.fulfilled.match(action)) {
   const memoHtml = next.outputs[5];
   const createdAt = next.lastSavedAt;
   return memoHtml && createdAt && !next.isReadOnly
     ? { ...next, memoSaveRequestId: undefined, savedMemo: { id: action.meta.requestId, memoHtml, createdAt } }
     : { ...next, memoSaveRequestId: undefined, savedMemo: undefined };
 }

 if (next.isReadOnly || next.caseId !== state?.caseId || next.runId !== state?.runId) {
   return next.savedMemo || next.memoSaveRequestId
     ? { ...next, memoSaveRequestId: undefined, savedMemo: undefined }
     : next;
 }

 if (saveDraftStep.pending.match(action)) {
   const { routeId, stepNumber } = action.meta.arg;
   if (stepNumber === 5 && (routeId === next.caseId || routeId === next.workflowId)) {
     return { ...next, memoSaveRequestId: action.meta.requestId };
   }
 }
 if (saveDraftStep.fulfilled.match(action) && next.memoSaveRequestId === action.meta.requestId) {
   const memoHtml = readMemoHtml(action.meta.arg.payload);
   const createdAt = action.payload?.lastSavedAt;
   return {
     ...next,
     memoSaveRequestId: undefined,
     savedMemo: memoHtml && createdAt ? { id: action.meta.requestId, memoHtml, createdAt } : next.savedMemo,
   };
 }
 if (saveDraftStep.rejected.match(action) && next.memoSaveRequestId === action.meta.requestId) {
   return { ...next, memoSaveRequestId: undefined };
 }
 return next;
}
