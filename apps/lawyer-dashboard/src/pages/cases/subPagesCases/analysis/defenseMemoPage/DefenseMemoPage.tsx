import { Container } from '@mohamy/shared-ui';
import { useBeforeUnload, useLocation, useNavigate } from 'react-router-dom';
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { sileo } from 'sileo';
import { useAppDispatch, useAppSelector } from '../../../../../hooks/reduxHooks';
import {
  hydrateStep,
  resetAnalysis,
  setCurrentAccessibleStep,
  setLastCompletedStep,
  smartAnalysisThunks,
  abandonSmartAnalysisWorkflow,
  restoreWorkflowSnapshot as restoreSnapshot,
  startParallelDefenseTracking,
  setParallelDefenseCounts,
  clearParallelDefenseTracking,
} from '../../../../../redux/analysis/smartAnalysisSlice';
import type { ParallelDefenseTracking } from '../../../../../redux/analysis/smartAnalysisSlice';
import thunkSubmitAiJob from '../../../../../redux/aiJobs/thunk/thunkSubmitAiJob';
import thunkSubmitParallelDefenseAnalyses from '../../../../../redux/aiJobs/thunk/thunkSubmitParallelDefenseAnalyses';
import type { DefenseSubmission } from '../../../../../redux/aiJobs/thunk/thunkSubmitParallelDefenseAnalyses';
import { clearDefenseAnalysisJobs, readAiJobSubmission, reconcileDefenseAnalysisJobs, upsertJob, type AiJob } from '../../../../../redux/aiJobs/aiJobsSlice';
import { parseJobResult, parseWorkflowJobResult } from '@mohamy/shared-utils';
import type { TDefenses, TFactAnalysis } from '../../../../../redux/shared/workflowTypes';

import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import LegalAnalysis from './steps/LegalAnalysis';
import DefensesList, { type DefenseListView } from './steps/DefensesList';
import FinalRequirements from './steps/FinalRequirements';
import FinalNote from './steps/FinalNote';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { LuArrowLeft, LuHistory } from 'react-icons/lu';
import { AutoSaveButton } from '../../../../../components/analysisWorkflow/AutoSaveButton';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import api from '../../../../../APIs/api';
import { DEFENSE_MEMO_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { useMemoExclusions } from './useMemoExclusions';
import { finalRequirementsDefenseSelection, listMemoDefenses, selectMemoDefenses } from './memoDefenses';
import { caseFileDestination, caseFilePath } from '../../../caseFileNavigation';
import './DefenseMemoPage.css';


const DEFENSE_JOB_STEP_MAP = {
  FactAnalysis: 1,
  GenerateDefenses: 2,
  AnalysisDefense: 2,
  FinalRequirements: 3,
  DefenseMemoDraft: 4,
} as const;

const AUTO_RUN_STEP_MAP = {
  1: 'FactAnalysis',
  2: 'GenerateDefenses',
  3: 'FinalRequirements',
  4: 'DefenseMemoDraft',
} as const;

type DefenseJobKey = keyof typeof DEFENSE_JOB_STEP_MAP;
type DefenseJobMap = Partial<Record<DefenseJobKey, { status?: string } | undefined>>;
type DefenseMemoJob = { status?: string; resultJson?: string | null };
type DefenseAnalysisJobResult = {
  defenseId?: string;
  clientDefenseId?: string;
  memorandum?: Record<string, unknown>;
  explanation?: Record<string, unknown>;
  data?: {
    defenseId?: string;
    clientDefenseId?: string;
    memorandum?: Record<string, unknown>;
    explanation?: Record<string, unknown>;
  };
};

const isRunningDefenseJob = (job: { status?: string } | undefined | null) =>
  job?.status === 'Queued' || job?.status === 'Processing';

const readCaseJobs = async (caseId: string, signal: AbortSignal) => {
  const response = await api.get<{ data: AiJob[] }>(`/cases/${caseId}/ai-jobs`, { signal });
  return response.data.data;
};

const DEFENSE_JOB_REFRESH_MS = 5_000;

const isSettledDefenseJob = (job: { status?: string } | undefined | null) =>
  job?.status === 'Completed' || job?.status === 'Queued' || job?.status === 'Processing';

const getCompletedDefenseAnalysis = (resultJson: string | null | undefined) => {
  const parsed = parseWorkflowJobResult<DefenseAnalysisJobResult>(resultJson) ?? parseJobResult<DefenseAnalysisJobResult>(resultJson);
  if (!parsed) return null;

  const defenseId = parsed.clientDefenseId ?? parsed.defenseId ?? parsed.data?.clientDefenseId ?? parsed.data?.defenseId;
  const memorandum = parsed.memorandum ?? parsed.explanation ?? parsed.data?.memorandum ?? parsed.data?.explanation;
  if (!defenseId || !memorandum) return null;

  return { defenseId, memorandum };
};

const getRunningDefenseTargetStep = (jobs: DefenseJobMap) => {
  if (isRunningDefenseJob(jobs.DefenseMemoDraft)) return 4;
  if (isRunningDefenseJob(jobs.FinalRequirements)) return 3;
  if (isRunningDefenseJob(jobs.GenerateDefenses) || isRunningDefenseJob(jobs.AnalysisDefense)) return 2;
  if (isRunningDefenseJob(jobs.FactAnalysis)) return 1;
  return 0;
};

const DefenseMemoPage = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { state, pathname, search } = useLocation();
  const parts = pathname.split('/');
  const caseId = parts[2];
  const caseFile = caseFileDestination(caseId, state);
  const params = new URLSearchParams(search);
  const version = params.get('snapshot') ?? 'current';
  const { exclusions, toggleExclusion } = useMemoExclusions(caseId, version);

  const [snapshotCount, setSnapshotCount] = useState(0);
  const [finalFacts, setFinalFacts] = useState<string>('');
  const [showMemoReview, setShowMemoReview] = useState(false);
  const [checkedDefenseBatch, setCheckedDefenseBatch] = useState<string | null>(null);
  const [defenseListView, setDefenseListView] = useState<DefenseListView>({
    activeDefenseId: '', filter: 'all', titleDrafts: {},
  });
  const autoSubmittedJobsRef = useRef<Set<string>>(new Set());
  const hydratedParallelJobIdsRef = useRef<Set<string>>(new Set());
  const inProgressMemoJobId = useRef<string | undefined>(undefined);
  const appliedMemoJobId = useRef<string | undefined>(undefined);
  const hasSelectedStage = useRef(false);

  const aiJobs = useAppSelector((s) => s.aiJobs);
  const savedMemo = useAppSelector((s) => s.smartAnalysis.savedMemo);
  const { singleCase } = useAppSelector((s) => s.cases);
  const savedParallelTracking = useAppSelector(
    (s) => (s.smartAnalysis as unknown as { parallelDefenseTracking: ParallelDefenseTracking | null }).parallelDefenseTracking,
  );

  const onAutoRunStepCompleted = useCallback((stepNumber: number): boolean => {
    // Pause auto-advance at step 2 (GenerateDefenses) to trigger parallel defense analysis
    if (stepNumber === 2) return false;
    return true;
  }, []);

  const {
    active,
    setActive,
    openStageFromContent,
    handleTabChange,
    stageFocus,
    isClickableTab,
    caseFacts,
    setCaseFacts,
    selectedFacts,
    setSelectedFacts,
    handleManualSave,
    isLoading,
    openingFailure,
    retryOpening,
    isAutoSaving,
    autoSaveError,
    lastSavedAt,
    isSavingStep,
    isReadOnly,
    workflowState: orchestratorState,
    isAutoRunning,
    startAutoRun,
    stopAutoRun,
    handleAdvanceStage,
    autoRunCompletedSteps,
    autoRunJustCompleted,
    autoRunFailedStep,
    dismissAutoRunOverlay,
  } = useWorkflowOrchestrator({
    sliceSelector: (s) => s.smartAnalysis,
    thunks: smartAnalysisThunks,
    restoreSnapshot,
    resetWorkflow: resetAnalysis,
    workflowPrefix: 'defense-memo',
    maxSteps: 4,
    steps: DEFENSE_MEMO_STEP_DEFS,
    isCaseIdBased: true,
    getDraftCompletedAt: (outputs) => outputs.approvedAt,
    abandonThunk: abandonSmartAnalysisWorkflow,
    autoRunStepMap: AUTO_RUN_STEP_MAP,
    onAutoRunStepCompleted,
    onAutoRunComplete: () => {
      sileo.success({ title: 'تم الانتهاء من جميع المراحل تلقائياً' });
    },
    onAutoRunError: (_step, error) => {
      sileo.error({ title: error || 'فشل التشغيل التلقائي' });
    },
    stepNumberMapFn: (activeStep) => {
      if (activeStep === 1) return 1;
      if (activeStep === 2) return 2;
      if (activeStep === 3) return 4;
      if (activeStep === 4) return 5;
      return null;
    },
    computeMaxStepAllowed: (outputs, jobs) => {
      const isActive = (job: { status?: string } | undefined | null) =>
        job?.status === 'Completed' || job?.status === 'Processing' || job?.status === 'Queued';

      if (outputs[5]) return 4;
      if (outputs[4]) return 3;
      if (outputs[3]) return 2;
      if (outputs[2]) return 2;
      if (outputs[1]) return 1;

      if (isActive((jobs as Record<string, { status?: string } | undefined>).DefenseMemoDraft)) return 4;
      if (isActive((jobs as Record<string, { status?: string } | undefined>).FinalRequirements)) return 3;
      if (isActive((jobs as Record<string, { status?: string } | undefined>).GenerateDefenses) || isActive((jobs as Record<string, { status?: string } | undefined>).AnalysisDefense)) return 2;
      if (isActive((jobs as Record<string, { status?: string } | undefined>).FactAnalysis)) return 1;

      return 0;
    },
    jobStepMap: DEFENSE_JOB_STEP_MAP,
    computeAutoResumeTarget: (outputs, jobs) => {
      const runningTarget = getRunningDefenseTargetStep(jobs as DefenseJobMap);
      if (runningTarget) return runningTarget;

      if (outputs[5]) return 4;
      if (outputs[4]) return 3;
      if (outputs[3]) return 2;
      if (outputs[2]) return 2;
      if (outputs[1]) return 1;

      return 0;
    },
    onJobCompleted: (jobKey, job, outputs, dispatch) => {
      if (jobKey === 'AnalysisDefense') {
        const parsed = parseWorkflowJobResult<DefenseAnalysisJobResult>(job.resultJson!) ?? parseJobResult<DefenseAnalysisJobResult>(job.resultJson!);
        const defenseId = parsed?.clientDefenseId || parsed?.defenseId || parsed?.data?.clientDefenseId || parsed?.data?.defenseId;
        const memorandum = parsed?.memorandum || parsed?.explanation || parsed?.data?.memorandum || parsed?.data?.explanation;
        if (!defenseId || !memorandum) return;

        const cache = (outputs[3] || {}) as Record<string, unknown>;
        const hydratedKey = `__job:${job.id}:${job.completedAt ?? job.createdAt}`;
        if (cache[hydratedKey]) return;

        dispatch(hydrateStep({ stepNumber: 3, result: { defenseId, explanation: memorandum } }));
        dispatch(hydrateStep({ stepNumber: 3, result: { defenseId: hydratedKey, explanation: memorandum } }));
        return;
      }

      if (jobKey === 'DefenseMemoDraft') {
        if (!memoJob || memoJob.id !== job.id || appliedMemoJobId.current === memoJob.id) return;
        const isNewerThanSaved = savedMemo && Date.parse(memoJob.createdAt) > Date.parse(savedMemo.createdAt);
        if (outputs[5] && inProgressMemoJobId.current !== memoJob.id && !isNewerThanSaved) return;

        const result = parseWorkflowJobResult<string | { memoHtml?: string }>(job.resultJson!);
        const html = typeof result === 'string' ? result : result?.memoHtml;
        if (typeof html !== 'string' || !html.trim()) return;
        appliedMemoJobId.current = memoJob.id;
        dispatch(hydrateStep({ stepNumber: 5, result }));
        return;
      }

      const stepMap: Record<string, number> = { FactAnalysis: 1, GenerateDefenses: 2, FinalRequirements: 4 };
      const stepNumber = stepMap[jobKey];
      if (!stepNumber || outputs[stepNumber as keyof typeof outputs]) return;

      const parsed = parseWorkflowJobResult(job.resultJson!);
      if (parsed) dispatch(hydrateStep({ stepNumber, result: parsed }));
    },
    onStepSave: async (stepNumber, _payload, dispatch) => {
      if (stepNumber !== 2) return;
      const saveCaseId = orchestratorState.caseId ?? caseId;
      const defensesOutput = orchestratorState.outputs[2];
      if (!saveCaseId || !defensesOutput) return;
      await dispatch(smartAnalysisThunks.saveDraftStep({
        routeId: saveCaseId,
        stepNumber: 2,
        payload: defensesOutput,
      })).unwrap();
    },
    onError: (error) => {
      sileo.error({ title: typeof error === 'string' ? error : 'تعذر إتمام العملية' });
    },
  });

  const runId = orchestratorState.runId;
  const parallelTracking = savedParallelTracking?.caseId === caseId && savedParallelTracking.runId === runId
    ? savedParallelTracking : null;

  const latestMemoJob = aiJobs.jobs.DefenseMemoDraft;
  const memoSubmission = readAiJobSubmission(aiJobs, caseId, 'DefenseMemoDraft');
  const memoJob = !isReadOnly && orchestratorState.caseId === caseId && latestMemoJob?.caseId === caseId &&
    (latestMemoJob.runId == null || String(latestMemoJob.runId) === String(orchestratorState.runId))
    ? latestMemoJob : undefined;

  useEffect(() => {
    if (memoJob && isRunningDefenseJob(memoJob)) inProgressMemoJobId.current = memoJob.id;
  }, [memoJob]);

  const savedDefenses = orchestratorState.outputs[2];
  const savedExplanations = orchestratorState.outputs[3];
  const unfinishedDefenseIds = useMemo(() => new Set(
    listMemoDefenses(savedDefenses).filter(defense => !savedExplanations?.[defense.id]).map(defense => defense.id),
  ), [savedDefenses, savedExplanations]);
  const defenseBatchScope = `${caseId}:${runId ?? ''}`;
  const shouldRestoreDefenseBatch = Boolean(caseId && !isReadOnly &&
    orchestratorState.caseId === caseId && !parallelTracking && unfinishedDefenseIds.size);
  const isCheckingDefenseBatch = shouldRestoreDefenseBatch && checkedDefenseBatch !== defenseBatchScope;

  useEffect(() => {
    if (!shouldRestoreDefenseBatch) return;
    const controller = new AbortController();
    let timer: number | undefined;
    const restorePendingDefenses = async () => {
      try {
        const jobs = await readCaseJobs(caseId, controller.signal);
        if (controller.signal.aborted) return;
        // Parallel submissions use the defense ID as their job run ID.
        const pendingJobs = jobs.filter(job => job.caseId === caseId && job.stepType === 'AnalysisDefense' &&
          isRunningDefenseJob(job) && job.runId != null && unfinishedDefenseIds.has(String(job.runId)));
        if (!pendingJobs.length) return;

        dispatch((dispatch, getState) => {
          const { smartAnalysis, aiJobs } = getState();
          const state = smartAnalysis as typeof smartAnalysis & { parallelDefenseTracking?: ParallelDefenseTracking };
          if (state.caseId !== caseId || state.runId !== runId || state.isReadOnly ||
              (state.parallelDefenseTracking?.caseId === caseId && state.parallelDefenseTracking.runId === runId)) return;

          const jobsToTrack = pendingJobs.filter(job => {
            const knownJob = aiJobs.defenseAnalysisJobs[job.id];
            return !knownJob || isRunningDefenseJob(knownJob);
          });
          if (!jobsToTrack.length) return;
          for (const job of jobsToTrack) {
            if (!aiJobs.defenseAnalysisJobs[job.id]) dispatch(upsertJob(job));
          }
          dispatch(startParallelDefenseTracking({
            caseId,
            runId,
            defenseJobMap: Object.fromEntries(jobsToTrack.map(job => [String(job.runId), job.id])),
          }));
        });
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(restorePendingDefenses, DEFENSE_JOB_REFRESH_MS);
      } finally {
        if (!controller.signal.aborted) setCheckedDefenseBatch(defenseBatchScope);
      }
    };
    void restorePendingDefenses();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [caseId, defenseBatchScope, dispatch, runId, shouldRestoreDefenseBatch, unfinishedDefenseIds]);

  // ── Trigger parallel defense analysis when step 2 (GenerateDefenses) completes during auto-run ──
  const parallelTriggerRef = useRef(false);
  useEffect(() => {
    if (!isAutoRunning) {
      parallelTriggerRef.current = false;
      hydratedParallelJobIdsRef.current.clear();
      return;
    }
    if (!savedDefenses || active !== 2 || isCheckingDefenseBatch) return;
    if (parallelTracking?.isRunning) {
      parallelTriggerRef.current = true;
      return;
    }
    if (parallelTriggerRef.current) return;
    parallelTriggerRef.current = true;

    const defenses = listMemoDefenses(savedDefenses);
    const pendingDefenses: DefenseSubmission[] = defenses.filter(defense => unfinishedDefenseIds.has(defense.id)).map(defense => ({
      defenseId: defense.id,
      clientDefenseId: defense.id,
      defenseTitle: defense.defenseTitle,
      basisFromCase: defense.basisFromCase,
      scope: defense.scope,
    }));

    if (defenses.length === 0) {
      stopAutoRun();
      sileo.error({ title: 'لا توجد دفوع لتحليلها تلقائياً' });
      return;
    }

    if (!pendingDefenses.length) {
      void handleAdvanceStage(2, 3);
      return;
    }

    // Clear previous defense analysis jobs and start parallel tracking
    dispatch(clearDefenseAnalysisJobs());
    dispatch(thunkSubmitParallelDefenseAnalyses({ caseId, defenses: pendingDefenses }))
      .unwrap()
      .then((result) => {
        if (result.failed.length > 0) {
          sileo.error({ title: `تعذر بدء تحليل ${result.failed.length} دفع` });
        }
        if (result.submitted.length === 0) {
          stopAutoRun();
          return;
        }
        const defenseJobMap: Record<string, string> = {};
        for (const s of result.submitted) {
          defenseJobMap[s.defenseId] = s.jobId;
        }
        dispatch(startParallelDefenseTracking({
          caseId,
          runId,
          defenseJobMap,
        }));
      })
      .catch(() => {
        stopAutoRun();
        sileo.error({ title: 'فشل بدء التحليل المتوازي للدفوع' });
      });
  }, [active, caseId, dispatch, handleAdvanceStage, isAutoRunning, isCheckingDefenseBatch, parallelTracking?.isRunning, runId, savedDefenses, stopAutoRun, unfinishedDefenseIds]);

  const trackedDefenseJobs = !isReadOnly && orchestratorState.caseId === caseId && parallelTracking?.isRunning
    ? parallelTracking.defenseJobMap : undefined;
  useEffect(() => {
    if (!caseId || !trackedDefenseJobs) return;
    const ids = new Set(Object.values(trackedDefenseJobs));
    const controller = new AbortController();
    const poll = async () => {
      try {
        const jobs = await readCaseJobs(caseId, controller.signal);
        if (controller.signal.aborted) return;
        dispatch(reconcileDefenseAnalysisJobs(jobs.filter(job => job.caseId === caseId && ids.has(job.id))));
      } catch {
        // Keep the existing progress while the case connection recovers.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, DEFENSE_JOB_REFRESH_MS);
      }
    };
    let timer = window.setTimeout(poll, DEFENSE_JOB_REFRESH_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [caseId, dispatch, trackedDefenseJobs]);

  useEffect(() => {
    if (!parallelTracking?.defenseJobMap || isReadOnly || orchestratorState.caseId !== caseId) return;

    let completedCount = 0;
    let failedCount = 0;

    for (const jobId of Object.values(parallelTracking.defenseJobMap)) {
      const job = aiJobs.defenseAnalysisJobs[jobId];
      if (!job || job.caseId !== caseId) continue;

      if (job.status === 'Completed') {
        completedCount++;
        // Hydrate step 3 if not already done
        if (!hydratedParallelJobIdsRef.current.has(jobId)) {
          const completedAnalysis = getCompletedDefenseAnalysis(job.resultJson);
          if (completedAnalysis) {
            hydratedParallelJobIdsRef.current.add(jobId);
            const cache = (orchestratorState.outputs[3] || {}) as Record<string, unknown>;
            if (!cache[completedAnalysis.defenseId]) {
              dispatch(hydrateStep({
                stepNumber: 3,
                result: {
                  defenseId: completedAnalysis.defenseId,
                  explanation: completedAnalysis.memorandum,
                },
              }));
            }
          }
        }
      } else if (job.status === 'Failed' || job.status === 'Conflict') {
        failedCount++;
        if (!hydratedParallelJobIdsRef.current.has(jobId)) {
          hydratedParallelJobIdsRef.current.add(jobId);
        }
      }
    }

    if (completedCount !== parallelTracking.completedCount || failedCount !== parallelTracking.failedCount) {
      dispatch(setParallelDefenseCounts({ completedCount, failedCount }));
    }
  }, [aiJobs.defenseAnalysisJobs, caseId, dispatch, isReadOnly, orchestratorState.caseId, orchestratorState.outputs, parallelTracking]);

  // ── Watch parallel tracking: when all defenses are done, advance from step 2 → 3 → 4 ──
  useEffect(() => {
    if (!parallelTracking) return;
    if (parallelTracking.isRunning) return;
    if (!isAutoRunning || active !== 2) return;

    if (parallelTracking.failedCount > 0 || unfinishedDefenseIds.size > 0) {
      stopAutoRun();
      dispatch(clearParallelDefenseTracking(undefined));
      sileo.error({ title: 'أكمل تحليل الدفوع المتبقية قبل تشغيل باقي المسار.' });
      return;
    }

    // All parallel defenses completed — advance to FinalRequirements.
    // Use setTimeout to avoid dispatch during render
    const timer = setTimeout(async () => {
      dispatch(clearParallelDefenseTracking(undefined));
      // Advance from step 2 to step 3 (which maps to FinalRequirements in the UI)
      await handleAdvanceStage(2, 3);
    }, 500);
    return () => clearTimeout(timer);
  }, [active, parallelTracking, isAutoRunning, handleAdvanceStage, dispatch, stopAutoRun, unfinishedDefenseIds]);

  // ── Auto-submit step 5 (DefenseMemoDraft) during auto-run ──
  useEffect(() => {
    if (!isAutoRunning) return;
    if (active !== 4) return; // active === 4 maps to step 5 (DefenseMemoDraft) in stepNumberMapFn

    const memoOutput = orchestratorState.outputs[5];
    if (memoOutput || memoSubmission) return;

    if (memoJob?.status === 'Queued' || memoJob?.status === 'Processing' || memoJob?.status === 'Completed') return;
    if (autoSubmittedJobsRef.current.has('DefenseMemoDraft')) return;

    // Gather all analyzed defenses (those with explanations in step 3 cache)
    const defensesOutput = orchestratorState.outputs[2] as TDefenses;
    const explanationsCache = (orchestratorState.outputs[3] || {}) as Record<string, unknown>;
    const finalRequirements = orchestratorState.outputs[4] as { finalPrayers?: Array<{ id: string; requestLevel: string; requestText: string }> } | null;
    if (!defensesOutput || !finalRequirements) return;

    const selectedDefenses = selectMemoDefenses(listMemoDefenses(defensesOutput), explanationsCache, exclusions.defenses);

    if (selectedDefenses.length === 0) {
      stopAutoRun();
      setActive(2);
      sileo.error({ title: 'حلّل واختر دفعًا واحدًا على الأقل لإنشاء المذكرة.' });
      return;
    }

    // Auto-submit the memo draft job with all analyzed defenses approved
    const requestPool = (finalRequirements.finalPrayers || []).filter(r => !exclusions.requests.includes(r.id));
    if (requestPool.length === 0) {
      stopAutoRun();
      setActive(3);
      sileo.error({ title: 'اختر طلبًا واحدًا على الأقل لإنشاء المذكرة.' });
      return;
    }

    // Build the same inputJson as FinalNote.buildAiInputJson
    const factAnalysis = orchestratorState.outputs[1] as { caseNumber?: string; caseType?: string; courtName?: string; legalFactsSummary?: string[]; defendantsPositions?: Array<{ defendantName: string; relationshipToClient: string; positionSummary: string }> } | null;
    const approvedDefenses = selectedDefenses
      .map((d) => {
        const exp = explanationsCache[d.id] as Record<string, unknown> | undefined;
        if (!exp) return null;
        return {
          defenseTitle: d.defenseTitle,
          basisFromCase: d.basisFromCase,
          type: d.type,
          explanation: {
            introduction: (exp.introduction as string) || '',
            factualBasis: (exp.factualBasis as string) || '',
            legalTexts: ((exp.legalTextsFull as Array<{ lawName: string; articleNumber: string; fullText: string }>) || []).map((t) => ({
              lawName: t.lawName,
              articleNumber: t.articleNumber,
              fullText: t.fullText,
            })),
            linkingTextsToFacts: (exp.linkingTextsToFacts as string) || '',
            cassationPrecedents: ((exp.cassationPrecedentsFull as Array<{ appealNumber: string; judicialYear: string; sessionDate: string; fullText: string }>) || []).map((p) => ({
              appealNumber: p.appealNumber,
              judicialYear: p.judicialYear,
              sessionDate: p.sessionDate,
              fullText: p.fullText,
            })),
            legalApplication: (exp.legalApplication as string) || '',
            counterArguments: (exp.counterArgumentsAndResponse as string) || '',
            legalEffectOfAcceptance: (exp.legalEffectOfAcceptance as string) || '',
          },
        };
      })
      .filter(Boolean);

    const inputJson = JSON.stringify({
      caseId,
      caseNumber: factAnalysis?.caseNumber || singleCase?.number || '',
      caseType: factAnalysis?.caseType || '',
      courtName: factAnalysis?.courtName || singleCase?.court || '',
      clientName: singleCase?.clientName || '',
      apponentName: singleCase?.apponentName || '',
      defendingParty: (singleCase as unknown as { defendingParty?: string })?.defendingParty || 'client',
      legalFactsSummary: factAnalysis?.legalFactsSummary || [],
      defendantsPositions: (factAnalysis?.defendantsPositions || []).map((p) => ({
        defendantName: p.defendantName,
        relationshipToClient: p.relationshipToClient,
        positionSummary: p.positionSummary,
      })),
      approvedDefenses,
      finalRequests: requestPool.map((r) => ({
        requestLevel: r.requestLevel,
        requestText: r.requestText,
      })),
    });

    autoSubmittedJobsRef.current.add('DefenseMemoDraft');
    dispatch(thunkSubmitAiJob({ caseId, stepType: 'DefenseMemoDraft', inputJson })).unwrap().catch(() => {
      autoSubmittedJobsRef.current.delete('DefenseMemoDraft');
      stopAutoRun();
    });
  }, [isAutoRunning, active, orchestratorState.outputs, memoJob, memoSubmission, caseId, dispatch, singleCase, exclusions, stopAutoRun, setActive]);



  useEffect(() => {
    if (!caseId) return;
    api.get(`/WorkflowSnapshots/case/${caseId}`)
      .then((res) => {
        const data = res?.data?.data;
        if (Array.isArray(data)) {
          const defenseSnapshots = data.filter((s: { workflowType: string }) => s.workflowType === 'defense-memo');
          setSnapshotCount(defenseSnapshots.length);
        }
      })
      .catch(() => {});
  }, [caseId]);

  const facts = state?.facts ? state.facts : (typeof state === 'string' && state !== '' ? state : (singleCase?.facts || ''));
  const factAnalysisSubmission = readAiJobSubmission(aiJobs, caseId, 'FactAnalysis');
  const defensesSubmission = readAiJobSubmission(aiJobs, caseId, 'GenerateDefenses');
  const requestsSubmission = readAiJobSubmission(aiJobs, caseId, 'FinalRequirements');
  const factAnalysisJob = aiJobs.jobs.FactAnalysis?.caseId === caseId ? aiJobs.jobs.FactAnalysis : undefined;
  const isFactJobActive = factAnalysisJob?.status === 'Queued' || factAnalysisJob?.status === 'Processing';
  const hasSavedAnalysis = Boolean(orchestratorState.outputs[1]) || factAnalysisJob?.status === 'Completed';
  const canOpenAnalysis = hasSavedAnalysis || isFactJobActive || factAnalysisJob?.status === 'Failed' || Boolean(factAnalysisSubmission);

  const normalizedFacts = useMemo(() => facts ? [facts] : [], [facts]);
  const buildFactsText = useCallback(() => (
    selectedFacts.join('\n\n') || finalFacts || caseFacts.join('\n\n') || facts || ''
  ), [caseFacts, facts, finalFacts, selectedFacts]);

  const defensesOutput = orchestratorState.outputs[2] as TDefenses;
  const allDefenseItems = useMemo(() => listMemoDefenses(defensesOutput), [defensesOutput]);
  const hasUnsavedDefenseTitles = !isReadOnly && allDefenseItems.some(defense => {
    const draft = defenseListView.titleDrafts[defense.id];
    return draft !== undefined && draft !== defense.defenseTitle;
  });
  useBeforeUnload(useCallback((event) => {
    if (!hasUnsavedDefenseTitles) return;
    event.preventDefault();
    event.returnValue = '';
  }, [hasUnsavedDefenseTitles]));
  const explanationsCache = useMemo(
    () => (orchestratorState.outputs[3] || {}) as Record<string, unknown>,
    [orchestratorState.outputs],
  );
  const analyzedDefenseCount = allDefenseItems.filter((defense) => explanationsCache[defense.id]).length;
  const selectedDefensesForRequests = useMemo(() => finalRequirementsDefenseSelection(
    selectMemoDefenses(allDefenseItems, explanationsCache, exclusions.defenses)
  ), [allDefenseItems, explanationsCache, exclusions.defenses]);

  useEffect(() => {
    if (normalizedFacts.length > 0 && !finalFacts) {
      setFinalFacts(normalizedFacts.join('\n\n'));
    }
  }, [normalizedFacts, finalFacts]);

  useEffect(() => {
    if (!isAutoRunning) {
      autoSubmittedJobsRef.current.clear();
    }
  }, [isAutoRunning]);

  useEffect(() => {
    if (!isAutoRunning || active !== 1 || !caseId) return;
    if (orchestratorState.outputs[1] || factAnalysisSubmission) return;
    if (isSettledDefenseJob(aiJobs.jobs.FactAnalysis as DefenseMemoJob | undefined)) return;
    if (autoSubmittedJobsRef.current.has('FactAnalysis')) return;

    const factsText = buildFactsText();
    if (!factsText.trim()) {
      stopAutoRun();
      sileo.error({ title: 'وقائع القضية مطلوبة لتشغيل المسار كاملاً' });
      return;
    }

    autoSubmittedJobsRef.current.add('FactAnalysis');
    setFinalFacts(factsText);
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'FactAnalysis',
      inputJson: JSON.stringify({ caseId, caseFacts: factsText }),
    })).unwrap()
      .catch(() => {
        autoSubmittedJobsRef.current.delete('FactAnalysis');
      });
  }, [active, aiJobs.jobs.FactAnalysis, buildFactsText, caseId, dispatch, factAnalysisSubmission, isAutoRunning, orchestratorState.outputs, stopAutoRun]);

  useEffect(() => {
    if (!isAutoRunning || !caseId) return;
    if (active !== 1 && active !== 2) return;
    const factAnalysis = orchestratorState.outputs[1] as TFactAnalysis;
    if (!factAnalysis || orchestratorState.outputs[2] || defensesSubmission) return;
    if (isSettledDefenseJob(aiJobs.jobs.GenerateDefenses as DefenseMemoJob | undefined)) return;
    if (autoSubmittedJobsRef.current.has('GenerateDefenses')) return;

    const factsText = buildFactsText();
    if (!factsText.trim()) {
      stopAutoRun();
      sileo.error({ title: 'وقائع القضية مطلوبة لتوليد الدفوع' });
      return;
    }

    autoSubmittedJobsRef.current.add('GenerateDefenses');
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'GenerateDefenses',
      inputJson: JSON.stringify({ caseId, caseFacts: factsText, legalAnalysis: factAnalysis }),
    })).unwrap()
      .then(() => { void handleAdvanceStage(1, 2); })
      .catch(() => {
        autoSubmittedJobsRef.current.delete('GenerateDefenses');
        if (active === 1) {
          stopAutoRun();
          openStageFromContent(1);
        }
      });
  }, [active, aiJobs.jobs.GenerateDefenses, buildFactsText, caseId, defensesSubmission, dispatch,
    handleAdvanceStage, isAutoRunning, openStageFromContent, orchestratorState.outputs, stopAutoRun]);

  useEffect(() => {
    if (!isAutoRunning || active !== 3 || !caseId) return;
    if (!defensesOutput || orchestratorState.outputs[4] || requestsSubmission) return;
    if (parallelTracking?.isRunning) return;
    if (allDefenseItems.length === 0) {
      stopAutoRun();
      sileo.error({ title: 'لا توجد دفوع لاستخراج الطلبات منها' });
      return;
    }
    if (analyzedDefenseCount < allDefenseItems.length) return;
    if (isSettledDefenseJob(aiJobs.jobs.FinalRequirements as DefenseMemoJob | undefined)) return;
    if (autoSubmittedJobsRef.current.has('FinalRequirements')) return;
    if (!selectedDefensesForRequests.length) {
      stopAutoRun();
      openStageFromContent(2);
      sileo.error({ title: 'اختر دفعًا جاهزًا على الأقل لتجهيز الطلبات.' });
      return;
    }

    autoSubmittedJobsRef.current.add('FinalRequirements');
    dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'FinalRequirements',
      inputJson: JSON.stringify({ caseId, selectedDefenses: selectedDefensesForRequests }),
    })).unwrap()
      .catch(() => {
        autoSubmittedJobsRef.current.delete('FinalRequirements');
      });
  }, [active, aiJobs.jobs.FinalRequirements, allDefenseItems.length, analyzedDefenseCount, caseId, defensesOutput,
    dispatch, isAutoRunning, openStageFromContent, orchestratorState.outputs, parallelTracking?.isRunning, requestsSubmission,
    selectedDefensesForRequests, stopAutoRun]);

  useEffect(() => {
    if (!isAutoRunning || active !== 3) return;
    if (!orchestratorState.outputs[4] || orchestratorState.outputs[5]) return;
    if (isRunningDefenseJob(aiJobs.jobs.FinalRequirements)) return;
    void handleAdvanceStage(3, 4);
  }, [active, aiJobs.jobs.FinalRequirements, handleAdvanceStage, isAutoRunning, orchestratorState.outputs]);

  const handleStartFactAnalysis = useCallback(() => {
    const factsText = selectedFacts.join('\n\n');
    if (!caseId || isReadOnly || !factsText.trim()) return;
    setFinalFacts(factsText);
    openStageFromContent(1);
    if (canOpenAnalysis) return;
    void dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'FactAnalysis',
      inputJson: JSON.stringify({ caseId, caseFacts: factsText, runId: orchestratorState.runId }),
    }));
  }, [canOpenAnalysis, caseId, dispatch, isReadOnly, openStageFromContent, orchestratorState.runId, selectedFacts]);

  const runningTarget = isReadOnly ? 0 : getRunningDefenseTargetStep({ ...aiJobs.jobs, DefenseMemoDraft: memoJob });
  const visibleStage = useRef(active);
  useLayoutEffect(() => {
    visibleStage.current = active;
  }, [active]);

  useEffect(() => {
    if (!runningTarget || active >= runningTarget || hasSelectedStage.current) return;

    if (runningTarget === 1 && !finalFacts) {
      const factsText = selectedFacts.length
        ? selectedFacts.join('\n\n')
        : caseFacts.length
          ? caseFacts.join('\n\n')
          : facts;
      setFinalFacts(factsText);
    }

    setActive(runningTarget);
  }, [active, caseFacts, facts, finalFacts, runningTarget, selectedFacts, setActive]);

  useEffect(() => {
    if (isReadOnly) return;
    const { FactAnalysis, GenerateDefenses, FinalRequirements } = aiJobs.jobs;

    if (isRunningDefenseJob(FactAnalysis) && orchestratorState.outputs[1])
      dispatch(hydrateStep({ stepNumber: 1, result: null }));
    if (isRunningDefenseJob(GenerateDefenses) && orchestratorState.outputs[2])
      dispatch(hydrateStep({ stepNumber: 2, result: null }));
    if (isRunningDefenseJob(FinalRequirements) && orchestratorState.outputs[4])
      dispatch(hydrateStep({ stepNumber: 4, result: null }));
  }, [aiJobs.jobs, orchestratorState.outputs, dispatch, isReadOnly]);

  const saveDefensesStep = useCallback(async () => {
    const saveCaseId = orchestratorState.caseId ?? caseId;
    const defensesOutput = orchestratorState.outputs[2];
    if (!saveCaseId || !defensesOutput) return;
    try {
      await dispatch(smartAnalysisThunks.saveDraftStep({
        routeId: saveCaseId,
        stepNumber: 2,
        payload: defensesOutput,
      })).unwrap();
    } catch { /* ignore */ }
  }, [dispatch, orchestratorState.caseId, orchestratorState.outputs, caseId]);

  const goToDefenses = useCallback(() => {
    dispatch(setCurrentAccessibleStep(Math.max(orchestratorState.currentAccessibleStep ?? 0, 2)));
    dispatch(setLastCompletedStep(Math.max(orchestratorState.lastCompletedStep ?? 0, 2)));
    if (visibleStage.current === 1) openStageFromContent(2);
  }, [dispatch, orchestratorState.currentAccessibleStep, orchestratorState.lastCompletedStep, openStageFromContent]);

  const handleRunAll = () => {
    if (orchestratorState.outputs[5]) {
      openStageFromContent(4);
      return;
    }
    if (parallelTracking && !parallelTracking.isRunning) dispatch(clearParallelDefenseTracking(undefined));
    if (parallelTracking?.isRunning || (savedDefenses && unfinishedDefenseIds.size)) startAutoRun(2);
    else if (orchestratorState.outputs[4]) startAutoRun(4);
    else if (savedDefenses) startAutoRun(3);
    else startAutoRun(0);
  };

  const renderedStep = [
    <AnalysisFactsSelectionStep
      key="facts"
      caseId={caseId}
      facts={caseFacts}
      setFacts={setCaseFacts}
      selectedFacts={selectedFacts}
      setSelectedFacts={setSelectedFacts}
      sidebarDescription="اختر الوقائع المستخرجة من المستندات ليتم استخدامها كمرجع ثابت أثناء التوليد."
      startLabel="بدء التحليل القانوني"
      continueLabel={canOpenAnalysis ? 'الانتقال إلى التحليل القانوني' : 'بدء التحليل القانوني'}
      onStart={handleStartFactAnalysis}
      isStarting={isFactJobActive || Boolean(factAnalysisSubmission && !factAnalysisSubmission.errorMessage)}
      onRunAll={handleRunAll}
      isAutoRunning={isAutoRunning}
      readOnly={isReadOnly}
    />,
    <LegalAnalysis key="analysis" finalFacts={finalFacts} caseFacts={facts} goToDefenses={goToDefenses}
      caseId={caseId} readOnly={isReadOnly} />,
    <DefensesList
      key="defenses"
      caseId={caseId}
      finalFacts={finalFacts}
      isCheckingDefenseBatch={isCheckingDefenseBatch}
      goToRequests={() => openStageFromContent(3)}
      onDefensesMutated={saveDefensesStep}
      excludedIds={exclusions.defenses}
      selectedDefensesForRequests={selectedDefensesForRequests}
      onToggleDefense={id => toggleExclusion('defenses', id)}
      view={defenseListView}
      setView={setDefenseListView}
      readOnly={isReadOnly}
    />,
    <FinalRequirements key="final-req" caseId={caseId} backToDefenses={() => openStageFromContent(2)} nextStep={() => {
      setShowMemoReview(true);
      openStageFromContent(4);
    }}
      excludedIds={exclusions.requests} selectedDefenses={selectedDefensesForRequests}
      onToggleRequest={id => toggleExclusion('requests', id)} readOnly={isReadOnly} />,
    <FinalNote key="final-note" caseId={caseId} aiJob={memoJob}
      onMemoSubmitted={jobId => { inProgressMemoJobId.current = jobId; }}
      excludedDefenseIds={exclusions.defenses} excludedRequestIds={exclusions.requests}
      showReview={showMemoReview} setShowReview={setShowMemoReview}
      onEditDefenses={() => openStageFromContent(2)} onEditRequests={() => openStageFromContent(3)} />,
  ];

  const selectMemoStage = (step: number) => {
    if (!isClickableTab(step)) return;
    hasSelectedStage.current = true;
    setShowMemoReview(false);
    handleTabChange(step);
  };

  const maxSteps = 4;
  const isReviewingFacts = active === 0;
  const showAutoRunOverlay = isAutoRunning || autoRunJustCompleted || autoRunFailedStep !== null;
  const backgroundStage = runningTarget > 0 && active !== runningTarget && !showAutoRunOverlay
    ? DEFENSE_MEMO_STEP_DEFS[runningTarget]
    : undefined;

  return (
    <section className="office-defense-workflow pb-8 min-h-screen" data-facts-review={isReviewingFacts} dir="rtl">
      <Container>
        <div className="flex flex-col gap-6">
          {isLoading || openingFailure ? (
            <WorkflowOpeningLoader failure={openingFailure} onRetry={retryOpening} />
          ) : (
            <>
              {singleCase && (
                <CaseHeaderBanner
                  caseId={singleCase.id.toString()}
                  caseNumber={singleCase.number}
                  title={singleCase.title}
                  status={singleCase.status}
                  facts={singleCase.facts}
                  hideDocsButton={true}
                  versionLabel={orchestratorState.outputs.approvedAt ? 'نسخة معتمدة' :
                    version !== 'current' ? (orchestratorState.snapshotLabel || 'نسخة مستعادة') :
                    isReadOnly ? 'نسخة سابقة — مذكرة دفاع' : null}
                />
              )}

              {isReviewingFacts && (
                <WorkflowStepBar steps={DEFENSE_MEMO_STEP_DEFS} active={active}
                  isAutoSaving={isAutoSaving} autoSaveError={autoSaveError} lastSavedAt={lastSavedAt}
                  isSavingStep={isSavingStep} currentAccessibleStep={orchestratorState.currentAccessibleStep}
                  lastCompletedStep={orchestratorState.lastCompletedStep} />
              )}
              {(!isReviewingFacts || snapshotCount > 0) && (
                <div className="office-workflow-actions">
                  {!isReviewingFacts && (
                    <button type="button" className="office-link" onClick={() => navigate(caseFile.to, { state: caseFile.state })}>العودة لملف القضية</button>
                  )}
                  {snapshotCount > 0 && (
                    <button type="button" className="office-link"
                      onClick={() => navigate(caseFilePath(caseId, 'history'), { state: caseFile.state })}>
                      <LuHistory aria-hidden /> النسخ السابقة
                    </button>
                  )}
                  {!isReadOnly && !isAutoRunning && !isReviewingFacts && (
                    <AutoSaveButton isAutoSaving={isAutoSaving} autoSaveError={autoSaveError} lastSavedAt={lastSavedAt}
                      onManualSave={() => { void handleManualSave(); }} isSavingStep={isSavingStep} />
                  )}
                </div>
              )}

              <div className="w-full">
                {showAutoRunOverlay && (
                  <AutoRunProgressOverlay
                    steps={DEFENSE_MEMO_STEP_DEFS}
                    activeStep={active}
                    completedSteps={autoRunCompletedSteps}
                    failedStep={autoRunFailedStep}
                    onStop={() => { stopAutoRun(); dismissAutoRunOverlay(); }}
                    isComplete={autoRunJustCompleted}
                    onViewResults={() => { dismissAutoRunOverlay(); openStageFromContent(maxSteps); }}
                    stepSubLabels={parallelTracking ? {
                      2: `تحليل الدفوع (${parallelTracking.completedCount + parallelTracking.failedCount}/${parallelTracking.totalDefenses})`,
                    } : undefined}
                  />
                )}
                <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
                  <WorkflowStagePicker steps={DEFENSE_MEMO_STEP_DEFS} active={active}
                    canSelect={isClickableTab} onSelect={selectMemoStage} />
                  {backgroundStage && (
                    <button type="button" className="office-link office-memo-background-stage"
                      aria-label={`عرض تقدم ${backgroundStage.label}`}
                      onClick={() => openStageFromContent(runningTarget)}>
                      جارٍ تجهيز {backgroundStage.label} <LuArrowLeft aria-hidden />
                    </button>
                  )}
                  <WorkflowStageTabs label="مراحل التحليل الذكي" steps={DEFENSE_MEMO_STEP_DEFS} active={active}
                    content={renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={selectMemoStage} />
                </div>
              </div>
            </>
          )}
        </div>
      </Container>
    </section>
  );
};

export default function DefenseMemoRoute() {
  const { pathname, search } = useLocation();
  return <DefenseMemoPage key={pathname + search} />;
}
