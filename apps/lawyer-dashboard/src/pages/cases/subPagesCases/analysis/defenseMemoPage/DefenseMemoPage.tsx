import { Container } from '@mohamy/shared-ui';
import { useLocation, useNavigate } from 'react-router-dom';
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
import { readAiJobSubmission, reconcileDefenseAnalysisJobs, upsertJob, type AiJob } from '../../../../../redux/aiJobs/aiJobsSlice';
import { parseJobResult, parseWorkflowJobResult } from '@mohamy/shared-utils';
import type { TDefenses } from '../../../../../redux/shared/workflowTypes';

import AnalysisFactsSelectionStep from '../../../../../components/analysisWorkflow/AnalysisFactsSelectionStep';
import LegalAnalysis from './steps/LegalAnalysis';
import DefensesList, { type DefenseListView } from './steps/DefensesList';
import FinalRequirements from './steps/FinalRequirements';
import FinalNote from './steps/FinalNote';
import CaseHeaderBanner from '../../../../../components/header/CaseHeaderBanner';
import { WorkflowOpeningLoader } from '../../../../../components/skeleton/SmartAnalysisLoader';
import WorkflowStagePicker from '../../../../../components/analysisWorkflow/WorkflowStagePicker';
import WorkflowStageTabs from '../../../../../components/analysisWorkflow/WorkflowStageTabs';
import { LuArrowLeft, LuHistory } from 'react-icons/lu';
import WorkflowStepBar from '../../../../../components/analysisWorkflow/WorkflowStepBar';
import { AutoRunProgressOverlay } from '../../../../../components/analysisWorkflow/AutoRunProgressOverlay';
import { KnowledgeReview } from '../../../../../components/analysisWorkflow/KnowledgeReview';
import api from '../../../../../APIs/api';
import { DEFENSE_MEMO_STEP_DEFS } from '../../../../../components/analysisWorkflow/workflowConstants';
import { useWorkflowOrchestrator } from '../../../../../hooks/useWorkflowOrchestrator';
import { useUnsavedWork } from '../../../../../hooks/useUnsavedWork';
import { isSameWorkflowType } from '../../../../../redux/shared/workflowSnapshotUtils';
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
  const { exclusions, toggleExclusion, restoreExclusions } = useMemoExclusions(caseId, version);

  const [snapshotCount, setSnapshotCount] = useState(0);
  const [showMemoReview, setShowMemoReview] = useState(false);
  const [checkedDefenseBatch, setCheckedDefenseBatch] = useState<string | null>(null);
  const [defenseListView, setDefenseListView] = useState<DefenseListView>({
    activeDefenseId: '', filter: 'all', titleDrafts: {},
  });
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
    server,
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
    exclusions, restoreExclusions,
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
  const memoJob = !isReadOnly && orchestratorState.caseId === caseId && latestMemoJob?.caseId === caseId &&
    (latestMemoJob.runId == null || String(latestMemoJob.runId) === String(orchestratorState.runId))
    ? latestMemoJob : undefined;

  useEffect(() => {
    if (memoJob && isRunningDefenseJob(memoJob)) inProgressMemoJobId.current = memoJob.id;
  }, [memoJob]);

  const savedDefenses = orchestratorState.outputs[2];
  const savedExplanations = orchestratorState.outputs[3];
  const stageProgress = {
    ...orchestratorState,
    pendingDefenses: listMemoDefenses(savedDefenses).filter(item => !savedExplanations?.[item.id]).length,
    approvedAt: orchestratorState.outputs.approvedAt,
    needsApproval: Boolean(orchestratorState.outputs[5] && !orchestratorState.outputs.approvedAt),
  };
  const unfinishedDefenseIds = useMemo(() => new Set(
    listMemoDefenses(savedDefenses).filter(defense => !savedExplanations?.[defense.id] && !exclusions.defenses.includes(defense.id)).map(defense => defense.id),
  ), [savedDefenses, savedExplanations, exclusions.defenses]);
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

  useEffect(() => {
    if (!caseId) return;
    api.get(`/WorkflowSnapshots/case/${caseId}`)
      .then((res) => {
        const data = res?.data?.data;
        if (Array.isArray(data)) {
          const defenseSnapshots = data.filter((s: { workflowType: string }) => isSameWorkflowType(s.workflowType, 'defense-memo'));
          setSnapshotCount(defenseSnapshots.length);
        }
      })
      .catch(() => {});
  }, [caseId]);

  // The same reviewed selection drives manual, resumed and automatic requests.
  const factsText = selectedFacts.join('\n\n');
  const factAnalysisSubmission = readAiJobSubmission(aiJobs, caseId, 'FactAnalysis');
  const factAnalysisJob = aiJobs.jobs.FactAnalysis?.caseId === caseId ? aiJobs.jobs.FactAnalysis : undefined;
  const isFactJobActive = factAnalysisJob?.status === 'Queued' || factAnalysisJob?.status === 'Processing';
  const hasSavedAnalysis = Boolean(orchestratorState.outputs[1]) || factAnalysisJob?.status === 'Completed';
  const canOpenAnalysis = hasSavedAnalysis || isFactJobActive || factAnalysisJob?.status === 'Failed' || Boolean(factAnalysisSubmission);

  const defensesOutput = orchestratorState.outputs[2] as TDefenses;
  const allDefenseItems = useMemo(() => listMemoDefenses(defensesOutput), [defensesOutput]);
  const hasUnsavedDefenseTitles = !isReadOnly && allDefenseItems.some(defense => {
    const draft = defenseListView.titleDrafts[defense.id];
    return draft !== undefined && draft !== defense.defenseTitle;
  });
  useUnsavedWork(hasUnsavedDefenseTitles, 'عدّلت عنوان دفع ولم تحفظه بعد. إذا غادرت الصفحة الآن سيُفقد التعديل.');
  const explanationsCache = useMemo(
    () => (orchestratorState.outputs[3] || {}) as Record<string, unknown>,
    [orchestratorState.outputs],
  );
  const selectedDefensesForRequests = useMemo(() => finalRequirementsDefenseSelection(
    selectMemoDefenses(allDefenseItems, explanationsCache, exclusions.defenses)
  ), [allDefenseItems, explanationsCache, exclusions.defenses]);

  const handleStartFactAnalysis = useCallback(() => {
    if (!caseId || isReadOnly || !factsText.trim()) return;
    openStageFromContent(1);
    if (canOpenAnalysis) return;
    void dispatch(thunkSubmitAiJob({
      caseId,
      stepType: 'FactAnalysis',
      inputJson: JSON.stringify({ caseId, caseFacts: factsText, runId: orchestratorState.runId }),
    }));
  }, [canOpenAnalysis, caseId, dispatch, isReadOnly, openStageFromContent, orchestratorState.runId, factsText]);

  const runningTarget = isReadOnly ? 0 : getRunningDefenseTargetStep({ ...aiJobs.jobs, DefenseMemoDraft: memoJob });
  const visibleStage = useRef(active);
  useLayoutEffect(() => {
    visibleStage.current = active;
  }, [active]);

  useEffect(() => {
    if (!runningTarget || active >= runningTarget || hasSelectedStage.current) return;

    setActive(runningTarget);
  }, [active, runningTarget, setActive]);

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
    startAutoRun();
  };

  const renderedStep = [
    <AnalysisFactsSelectionStep
      outputs={orchestratorState.outputs} pendingDefenses={savedDefenses ? unfinishedDefenseIds.size : undefined}
      reviewed={server.run?.state === 'Completed'}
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
      onRunAll={server.enabled && server.run?.state !== 'Completed' ? handleRunAll : undefined}
      isAutoRunning={isAutoRunning}
      readOnly={isReadOnly}
    />,
    <LegalAnalysis key="analysis" factsText={factsText} onReviewFacts={() => openStageFromContent(0)} goToDefenses={goToDefenses}
      caseId={caseId} readOnly={isReadOnly} />,
    <DefensesList
      key="defenses"
      caseId={caseId}
      finalFacts={factsText}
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
    <FinalRequirements caseFacts={factsText} key="final-req" caseId={caseId} backToDefenses={() => openStageFromContent(2)} nextStep={() => {
      setShowMemoReview(true);
      openStageFromContent(4);
    }}
      excludedIds={exclusions.requests} selectedDefenses={selectedDefensesForRequests}
      onToggleRequest={id => toggleExclusion('requests', id)} readOnly={isReadOnly} />,
    <FinalNote factsText={factsText} key="final-note" caseId={caseId} aiJob={memoJob}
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

  const isReviewingFacts = active === 0;
  const showAutoRunOverlay = isAutoRunning;
  const backgroundStage = runningTarget > 0 && active !== runningTarget && !showAutoRunOverlay
    ? DEFENSE_MEMO_STEP_DEFS[runningTarget]
    : undefined;

  return (
    <section className="office-defense-workflow pb-8 min-h-screen" data-facts-review={isReviewingFacts} dir="rtl">
      <Container>
        <div className="office-workflow-frame">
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

              <WorkflowStepBar
                steps={DEFENSE_MEMO_STEP_DEFS}
                active={active}
                isAutoSaving={isAutoSaving}
                autoSaveError={autoSaveError}
                lastSavedAt={lastSavedAt}
                isSavingStep={isSavingStep}
                onManualSave={isReadOnly || isAutoRunning || isReviewingFacts ? undefined : handleManualSave}
                historyAction={snapshotCount > 0 && (
                  <button type="button" className="office-link"
                    onClick={() => navigate(caseFilePath(caseId, 'history'), { state: caseFile.state })}>
                    <LuHistory aria-hidden /> النسخ السابقة
                  </button>
                )}
              />

              <div className="w-full">
                <KnowledgeReview run={server.run} />
                {showAutoRunOverlay && (
                  <AutoRunProgressOverlay steps={DEFENSE_MEMO_STEP_DEFS} server={server} />
                )}
                <div ref={stageFocus.regionRef} className="office-workflow-stage-region" hidden={showAutoRunOverlay}>
                  <WorkflowStagePicker flow={stageProgress} steps={DEFENSE_MEMO_STEP_DEFS} active={active}
                    canSelect={isClickableTab} onSelect={selectMemoStage} />
                  {backgroundStage && (
                    <button type="button" className="office-link office-memo-background-stage"
                      aria-label={`عرض تقدم ${backgroundStage.label}`}
                      onClick={() => openStageFromContent(runningTarget)}>
                      جارٍ تجهيز {backgroundStage.label} <LuArrowLeft aria-hidden />
                    </button>
                  )}
                  <WorkflowStageTabs server={server} flow={stageProgress} label="مراحل مذكرة الدفاع" steps={DEFENSE_MEMO_STEP_DEFS} active={active}
                    content={showAutoRunOverlay ? [] : renderedStep} contentRef={stageFocus.contentRef} canSelect={isClickableTab} onSelect={selectMemoStage} />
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
