import { useServerWorkflow } from './useServerWorkflow';
import { forgetCompletedWorkflow, rememberWorkflow } from './recentWorkflow';
import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ActionCreatorWithoutPayload, ActionCreatorWithPayload } from '@reduxjs/toolkit';
import { useAppDispatch, useAppSelector } from './reduxHooks';
import thunkGetSingleCase from '../redux/cases/thunk/thunkGetSingleCase';
import type { IWorkflowThunks } from '../redux/shared/createWorkflowThunks';
import type { DraftExitGuard, WorkflowDraftExit } from '../components/analysisWorkflow/workflowDraftExit';
import { useWorkflowSnapshotLoader } from './useWorkflowSnapshotLoader';
import { useAiJobSignalR } from './useAiJobSignalR';
import { useWorkflowFacts } from './useWorkflowFacts';
import { useWorkflowAutoSave } from './useWorkflowAutoSave';
import { useWorkflowStageFocus } from './useWorkflowStageFocus';
import { readAiJobSubmission, resetAiJobs, setActiveRunId, type AiStepType } from '../redux/aiJobs/aiJobsSlice';
import thunkGetAllAiJobs from '../redux/aiJobs/thunk/thunkGetAllAiJobs';
import type { TCase } from '../redux/cases/casesSlice';
import type { AppDispatch, RootState } from '../redux/store';
import { getWorkflowCatalogItem } from '../pages/cases/subPagesCases/analysis/workflowCatalog';

export type { IWorkflowThunks } from '../redux/shared/createWorkflowThunks';

export interface StepMeta {
  id: number;
  label: string;
  icon: ReactNode;
}

export interface UseWorkflowOrchestratorConfig<
  TOutputs extends Record<number, unknown>,
  TJobKeys extends string = string,
> {
  sliceSelector: (state: RootState) => {
    workflowId: number | null;
    caseId: string | null;
    outputs: TOutputs;
    loadingState: { isFetchingWorkflow?: boolean; isGetting?: boolean; isStarting?: boolean; isAutoSaving: boolean; isSavingStep: boolean; isAdvancingStage?: boolean };
    errorState: { autoSaveError: string | null };
    lastSavedAt: string | null;
    createdAt: string | null;
    isReadOnly: boolean;
    snapshotLabel: string | null;
    currentAccessibleStep: number;
    lastCompletedStep?: number;
    stageConflicts?: { stepNumber: number; message: string }[];
    activeRequests?: { stepNumber: number; status: string }[];
    runId: string | number | null;
  };
  thunks: IWorkflowThunks;
  restoreSnapshot: ActionCreatorWithoutPayload | ActionCreatorWithPayload<unknown, string> | ((payload: unknown) => { type: string });
  resetWorkflow: ActionCreatorWithoutPayload | (() => { type: string });
  workflowPrefix: string;
  maxSteps: number;
  steps: StepMeta[];
  editorSavesFinalDraft?: boolean;
  draftEditorStep?: number;
  getDraftCompletedAt?: (outputs: TOutputs) => string | null | undefined;
  isCaseIdBased?: boolean;
  abandonThunk?: unknown;
  stepNumberMapFn?: (activeStep: number) => number | null;
  computeMaxStepAllowed?: (outputs: TOutputs, jobs: Record<string, { status?: string } | undefined>) => number;
  jobStepMap?: Record<TJobKeys, number>;
  onJobCompleted?: (jobKey: string, job: { status?: string; resultJson?: string; id?: string; completedAt?: string; createdAt?: string }, outputs: TOutputs, dispatch: AppDispatch) => void;
  onStepSave?: (stepNumber: number, payload: unknown, dispatch: AppDispatch) => Promise<void>;
  onError?: (error: unknown, context: string) => void;
  computeAutoResumeTarget?: (outputs: TOutputs, jobs: Record<string, { status?: string } | undefined>) => number;
  /** Maps step number (1-based) → AiStepType for auto-run tracking */
  autoRunStepMap?: Record<number, AiStepType>;
  restoreExclusions?: (value: { defenses: string[]; requests: string[] }) => void;
  exclusions?: { defenses: string[]; requests: string[] };
}

export type WorkflowOpeningFailure = 'restore' | 'start' | 'snapshot-load' | 'snapshot-unavailable';

export interface UseWorkflowOrchestratorReturn<TOutputs extends Record<number, unknown>> {
  active: number;
  setActive: (step: number) => void;
  openStageFromContent: (step: number) => void;
  draftExit: WorkflowDraftExit;
  stageFocus: ReturnType<typeof useWorkflowStageFocus>;
  nextStep: () => void;
  prevStep: () => void;
  maxStepAllowed: number;
  handleTabChange: (key: string | number) => void;
  caseId: string | undefined;
  isFreshRun: boolean;
  isReadOnly: boolean;
  workflowState: ReturnType<UseWorkflowOrchestratorConfig<TOutputs>['sliceSelector']> extends infer S ? S : never;
  singleCase: TCase | null;
  factsReady: boolean;
  caseFacts: string[];
  setCaseFacts: React.Dispatch<React.SetStateAction<string[]>>;
  selectedFacts: string[];
  setSelectedFacts: React.Dispatch<React.SetStateAction<string[]>>;
  handleManualSave: () => Promise<void>;
  isLoading: boolean;
  openingFailure: WorkflowOpeningFailure | null;
  retryOpening: () => void;
  isSavingStep: boolean;
  isAutoSaving: boolean;
  autoSaveError: string | null;
  lastSavedAt: string | null;
  isClickableTab: (index: number) => boolean;
  handleAdvanceStage: (fromStep: number, toStep: number) => Promise<void>;
  isAdvancingStage: boolean;
  isAutoRunning: boolean;
  startAutoRun: () => void;
  server: ReturnType<typeof useServerWorkflow>;
}

const WORKFLOW_NOT_FOUND_ERROR = 'Workflow not found';

const workflowResultToOutputs = <TOutputs extends Record<number, unknown>>(
  result: { [key: string]: unknown },
): TOutputs => {
  const outputs: Record<number, unknown> = {};
  for (const [key, value] of Object.entries(result)) {
    const step = /^step([1-9]\d*)Output$/.exec(key);
    if (step) outputs[Number(step[1])] = value;
  }
  return outputs as TOutputs;
};

const jobsArrayToRecord = (
  jobs: Array<{ stepType?: string; stepNumber?: number | null; status?: string }>,
): Record<string, { stepNumber?: number | null; status?: string } | undefined> =>
  jobs.reduce<Record<string, { stepNumber?: number | null; status?: string } | undefined>>((acc, job) => {
    if (job.stepType) acc[job.stepType] = job;
    return acc;
  }, {});

export function useWorkflowOrchestrator<
  TOutputs extends Record<number, unknown>,
  TJobKeys extends string = string,
>(
  config: UseWorkflowOrchestratorConfig<TOutputs, TJobKeys>,
): UseWorkflowOrchestratorReturn<TOutputs> {
  const {
    sliceSelector,
    thunks,
    restoreSnapshot,
    resetWorkflow,
    workflowPrefix,
    maxSteps,
    editorSavesFinalDraft = false,
    draftEditorStep,
    isCaseIdBased = false,
    abandonThunk,
    stepNumberMapFn,
    computeMaxStepAllowed,
    jobStepMap,
    onJobCompleted,
    onError,
    computeAutoResumeTarget,
    autoRunStepMap,
  } = config;

  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { pathname, state: locationState } = useLocation();
  const { id: caseIdParam } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();

  const parts = pathname.split('/');
  const caseIdFromPath = parts[2] || parts[3];
  const caseId = caseIdParam || caseIdFromPath;

  const userId = useAppSelector(state => state.auth?.user?.userId);
  const resumeRun = searchParams.get('resumeRun');
  const resumeStep = Number(searchParams.get('resumeStep') ?? -1);
  const workflowIdParam = Number(searchParams.get('workflowId') || '');
  const selectedWorkflowId = Number.isFinite(workflowIdParam) && workflowIdParam > 0 ? workflowIdParam : null;
  const snapshotIdParam = searchParams.get('snapshot');
  const hasSnapshot = snapshotIdParam !== null;
  const isFreshRun = searchParams.get('fresh') === '1';
  const isEditableSnapshot = searchParams.get('editable') === '1';

  const workflowState = useAppSelector(sliceSelector) as ReturnType<typeof sliceSelector>;
  const { singleCase } = useAppSelector((rootState) => rootState.cases);
  const aiJobs = useAppSelector((state) => state.aiJobs);

  const snapshotWorkflow = hasSnapshot ? getWorkflowCatalogItem(pathname.split('/').filter(Boolean).at(-1) ?? '') : undefined;
  const { snapshotStatus, retrySnapshot } = useWorkflowSnapshotLoader<TOutputs>({
    snapshotId: snapshotIdParam,
    caseId,
    workflowType: snapshotWorkflow?.id,
    restoreSnapshot,
    resetWorkflow,
    onLoaded: (step, outputs) => setActive(Math.min(computeAutoResumeTarget?.(outputs, {}) ?? step, maxSteps)),
    readOnly: !isEditableSnapshot,
  });

  const snapshotPending = hasSnapshot && snapshotStatus !== 'ready';
  useAiJobSignalR(snapshotPending ? null : caseId, isFreshRun, workflowState.createdAt, workflowState.runId);

  const { factsReady, caseFacts, setCaseFacts, selectedFacts, setSelectedFacts, resetForNewRun } = useWorkflowFacts({
    workflowPrefix,
    caseId,
    runId: workflowState.runId,
  });

  const [active, setActive] = useState(0);
  const [initialAutoJumpDone, setInitialAutoJumpDone] = useState(false);
  const [freshRunInProgress, setFreshRunInProgress] = useState(false);
  const freshRunInProgressRef = useRef(false);
  const freshSessionRef = useRef(false);
  const initDoneRef = useRef<{ key: string } | null>(null);
  const [openingAttempt, setOpeningAttempt] = useState(0);
  const [failedOpening, setFailedOpening] = useState<{ key: string; action: WorkflowOpeningFailure } | null>(null);
  const openingKey = `${caseId}-${selectedWorkflowId ?? ''}-${openingAttempt}`;
  const workflowOpeningFailure = failedOpening?.key === openingKey ? failedOpening.action : null;
  const snapshotOpeningFailure = snapshotStatus === 'failed' ? 'snapshot-load'
    : snapshotStatus === 'unavailable' ? 'snapshot-unavailable' : null;
  const openingFailure = hasSnapshot ? snapshotOpeningFailure : workflowOpeningFailure;
  const retryOpening = useCallback(() => setOpeningAttempt(attempt => attempt + 1), []);

  const server = useServerWorkflow({
    owner: !hasSnapshot && initialAutoJumpDone && !isFreshRun && workflowState.caseId === caseId ? userId : undefined,
    caseId, route: pathname.split('/').filter(Boolean).at(-1) ?? '', runId: workflowState.runId,
    selectedFacts, factsReady, setSelectedFacts, exclusions: config.exclusions, restoreExclusions: config.restoreExclusions,
    refresh: () => {
      freshSessionRef.current = false;
      setInitialAutoJumpDone(false);
      retryOpening();
    },
  });
  const isAutoRunning = server.active || (server.busy && !server.run?.report);
  const startAutoRun = () => { void server.submit(); };
  const landed = useRef('');
  useEffect(() => {
    const row = server.run;
    if (!initialAutoJumpDone || !row || server.loading || hasSnapshot || resumeRun ||
        (row.state !== 'Completed' && (row.state !== 'Review' || row.report))) return;
    const destination = row.id + row.state;
    if (landed.current === destination) return;
    landed.current = destination;
    if (row.state === 'Completed' || row.step === 7) setActive(maxSteps);
  }, [initialAutoJumpDone, server.run, server.loading, hasSnapshot, resumeRun, maxSteps]);
  const stepName = config.steps[active]?.label;
  const draftCompletedAt = config.getDraftCompletedAt?.(workflowState.outputs);
  useEffect(() => {
    if (!userId || !caseId || !stepName || !workflowState.runId || !initialAutoJumpDone ||
        workflowState.isReadOnly || snapshotIdParam || workflowState.caseId !== caseId ||
        singleCase?.id?.toString() !== caseId) return;
    const route = pathname.split('/').filter(Boolean).pop();
    if (!route) return;
    const runId = String(workflowState.runId);
    if (draftCompletedAt) {
      forgetCompletedWorkflow(userId, { caseId, route, runId }, draftCompletedAt);
      return;
    }
    if (!workflowState.lastSavedAt || workflowState.loadingState.isAutoSaving || workflowState.errorState.autoSaveError ||
        singleCase.isActive === false) return;
    rememberWorkflow(userId, { caseId, caseName: singleCase.title, caseNumber: singleCase.number, route,
      runId, step: active, stepName, savedAt: workflowState.lastSavedAt });
  }, [userId, caseId, active, stepName, pathname, initialAutoJumpDone, draftCompletedAt, workflowState.caseId,
      workflowState.runId, workflowState.isReadOnly, workflowState.lastSavedAt, workflowState.loadingState.isAutoSaving,
      workflowState.errorState.autoSaveError, singleCase, snapshotIdParam]);

  const isActiveJob = useCallback(
    (job: { status?: string } | undefined | null) =>
      job?.status === 'Completed' || job?.status === 'Processing' || job?.status === 'Queued',
    [],
  );

  const maxStepAllowed = useMemo<number>(() => {
    if (workflowState.runId != null) {
      const cas = workflowState.currentAccessibleStep ?? 0;
      if (cas > 0) return cas;
    }

    if (computeMaxStepAllowed) {
      const computed = computeMaxStepAllowed(workflowState.outputs, aiJobs.jobs);
      return typeof computed === 'number' ? computed : 0;
    }

    const outputs = workflowState.outputs;
    const jobs = aiJobs.jobs;

    for (let i = maxSteps; i >= 1; i--) {
      if (outputs[i as keyof TOutputs]) return i;
    }

    if (jobStepMap) {
      for (const [jobKey, stepIdx] of Object.entries(jobStepMap)) {
        if (isActiveJob((jobs as Record<string, { status?: string } | undefined>)[jobKey])) {
          return Number(stepIdx);
        }
      }
    }

    return 0;
  }, [workflowState.outputs, aiJobs.jobs, maxSteps, computeMaxStepAllowed, jobStepMap, isActiveJob, workflowState.runId, workflowState.currentAccessibleStep]);

  const hasActiveAiJobs = Object.values(aiJobs.jobs).some(
    (j) => j && (j.status === 'Queued' || j.status === 'Processing')
  );
  const firstStepType = autoRunStepMap?.[1];
  const firstStepJob = firstStepType ? aiJobs.jobs[firstStepType] : undefined;
  const hasFirstStepJob = firstStepJob?.caseId === caseId &&
    String(firstStepJob?.runId) === String(workflowState.runId);

  useEffect(() => {
    // The resume request selects the stage after restoring its existing AI jobs.
    if (selectedWorkflowId || isFreshRun || workflowState.runId != null ||
        workflowState.loadingState.isGetting || workflowState.loadingState.isStarting) return;
    if (!initialAutoJumpDone && maxStepAllowed > 0) {
      if (computeAutoResumeTarget) {
        const target = computeAutoResumeTarget(workflowState.outputs, aiJobs.jobs);
        if (target > 0) setActive(target);
      } else {
        setActive(maxStepAllowed);
      }
      setInitialAutoJumpDone(true);
    }
  }, [maxStepAllowed, initialAutoJumpDone, isFreshRun, selectedWorkflowId, computeAutoResumeTarget, workflowState.runId, workflowState.loadingState.isGetting, workflowState.loadingState.isStarting, workflowState.outputs, aiJobs.jobs]);

  const getActiveJobStep = useCallback(
    (jobs: Array<{ stepType?: string; stepNumber?: number | null; status?: string }> | Record<string, { stepNumber?: number | null; status?: string } | undefined>) => {
      const entries = Array.isArray(jobs)
        ? jobs.map((job) => [job.stepType ?? '', job] as const)
        : Object.entries(jobs);

      for (const [jobKey, job] of entries) {
        if (!job || (job.status !== 'Queued' && job.status !== 'Processing')) continue;
        if (jobStepMap && jobKey in jobStepMap) return jobStepMap[jobKey as TJobKeys];
        if (typeof job.stepNumber === 'number' && job.stepNumber > 0) return job.stepNumber;
      }

      return null;
    },
    [jobStepMap],
  );

  const hasStageConflicts = (workflowState as Record<string, unknown>).stageConflicts != null &&
    Array.isArray((workflowState as Record<string, unknown>).stageConflicts) &&
    ((workflowState as Record<string, unknown>).stageConflicts as unknown[]).length > 0;

  type DraftEdit = { routeId: number | string; stepNumber: number; payload: unknown };
  const { debouncedSave, flush: flushAutoSave, cancel: cancelAutoSave } = useWorkflowAutoSave<DraftEdit>({
    mode: 'immediate',
    disabled: isAutoRunning || server.loading || hasActiveAiJobs || hasStageConflicts || snapshotPending || workflowState.isReadOnly,
    destination: edit => JSON.stringify([edit.routeId, edit.stepNumber]),
    onSave: async edit => {
      await dispatch(thunks.saveDraftStep(edit)).unwrap();
    },
  });

  const currentStepNumber = stepNumberMapFn ? stepNumberMapFn(active) : active;
  const currentStepOutput = currentStepNumber === null ? null : workflowState.outputs[currentStepNumber];
  const restoredOutputs = useRef<TOutputs | null>(null);

  const editorOwnsSave = active === draftEditorStep || (editorSavesFinalDraft && active === maxSteps);

  const routeId = isCaseIdBased ? (workflowState.caseId ?? caseId) : workflowState.workflowId;
  const currentEdit = useMemo(() => {
    if (isAutoRunning || server.loading || !routeId || !currentStepNumber || active <= 0 || currentStepOutput == null ||
        (typeof currentStepOutput === "string" && !currentStepOutput.trim()) ||
        editorOwnsSave || workflowState.isReadOnly || snapshotPending) return null;
    return { routeId, stepNumber: currentStepNumber, payload: currentStepOutput };
  }, [isAutoRunning, server.loading, active, currentStepNumber, currentStepOutput, editorOwnsSave, routeId, snapshotPending, workflowState.isReadOnly]);

  const handleManualSave = useCallback(async () => {
    if (currentEdit) await flushAutoSave(currentEdit);
  }, [flushAutoSave, currentEdit]);

  useEffect(() => {
    if (!hasSnapshot || snapshotPending) restoredOutputs.current = null;
    if (snapshotPending || workflowState.isReadOnly) {
      cancelAutoSave();
      return;
    }
    if (hasSnapshot) restoredOutputs.current ??= workflowState.outputs;
    if (!currentEdit || restoredOutputs.current?.[currentEdit.stepNumber] === currentEdit.payload) return;
    debouncedSave(currentEdit);
  }, [cancelAutoSave, currentEdit, debouncedSave, workflowState.outputs, workflowState.isReadOnly, hasSnapshot, snapshotPending]);

  useEffect(() => {
    if (caseId && (!singleCase || singleCase.id.toString() !== caseId)) {
      dispatch(thunkGetSingleCase({ id: caseId }));
    }
  }, [dispatch, caseId, singleCase]);

  useEffect(() => {
    return () => {
      dispatch(resetWorkflow());
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch]);

  useEffect(() => {
    if (!caseId) return;
    if (hasSnapshot) {
      initDoneRef.current = null;
      return;
    }

    if (freshSessionRef.current && !isFreshRun) return;

    if (initDoneRef.current?.key === openingKey) return;
    const opening = { key: openingKey };
    initDoneRef.current = opening;
    setFailedOpening(null);
    const reportOpeningFailure = (action: WorkflowOpeningFailure) => {
      if (initDoneRef.current === opening) setFailedOpening({ key: openingKey, action });
    };

    if (isFreshRun) {
      freshRunInProgressRef.current = true;
      setFreshRunInProgress(true);
      freshSessionRef.current = true;
      setInitialAutoJumpDone(false);
    }

    setActive(0);
    setInitialAutoJumpDone(false);
    dispatch(resetWorkflow());

    if (isFreshRun) {
      dispatch(resetAiJobs());

      dispatch(thunks.startNewRun({ caseId }))
        .unwrap()
        .then((result) => {
          freshRunInProgressRef.current = false;
          setFreshRunInProgress(false);
          setActive(0);
          setInitialAutoJumpDone(true);
          dispatch(setActiveRunId(result.runId));
          resetForNewRun(result.runId);
          const targetPath = isCaseIdBased ? pathname : `${pathname}?workflowId=${result.id ?? ''}`;
          navigate(targetPath, { replace: true, state: locationState });
        })
        .catch(() => {
          freshRunInProgressRef.current = false;
          setFreshRunInProgress(false);
          reportOpeningFailure('start');
        });
      return;
    }

    freshRunInProgressRef.current = false;
    setFreshRunInProgress(false);

    if (freshSessionRef.current) {
      dispatch(resetWorkflow());
      return;
    }

    if (selectedWorkflowId && thunks.getWorkflowById) {
      dispatch(resetAiJobs());
      dispatch(setActiveRunId(null));
      dispatch(thunks.getWorkflowById({ workflowId: selectedWorkflowId }))
        .unwrap()
        .then(async (result) => {
          dispatch(setActiveRunId(result.runId ?? null));
          const jobs = result.runId != null
            ? await dispatch(thunkGetAllAiJobs({
              caseId,
              runId: result.runId,
              workflowType: result.workflowType,
              includeLegacyActive: false,
            })).unwrap().catch(() => [])
            : [];
          const activeJobStep = getActiveJobStep(jobs);
          const accessibleStep = typeof result.currentAccessibleStep === 'number'
            ? result.currentAccessibleStep
            : result.currentStep ?? 0;
          const resumeTarget = computeAutoResumeTarget
            ? computeAutoResumeTarget(workflowResultToOutputs<TOutputs>(result as unknown as Record<string, unknown>), jobsArrayToRecord(jobs))
            : 0;
          const targetStep = activeJobStep ?? (resumeTarget > 0 ? resumeTarget : accessibleStep > 0 ? accessibleStep : 0);
          setActive(Math.min(Math.max(targetStep, 0), maxSteps));
          setInitialAutoJumpDone(true);
        })
        .catch(() => reportOpeningFailure('restore'));
      return;
    }

    dispatch(thunks.resumeCurrentRun({ caseId }))
      .unwrap()
      .then(async (result) => {
        dispatch(setActiveRunId(result.runId));
        const jobs = await dispatch(thunkGetAllAiJobs({
          caseId,
          runId: result.runId,
          workflowType: result.workflowType,
        })).unwrap().catch(() => []);
        const activeJobStep = getActiveJobStep(jobs);
        const resumeTarget = computeAutoResumeTarget
          ? computeAutoResumeTarget(workflowResultToOutputs<TOutputs>(result as unknown as Record<string, unknown>), jobsArrayToRecord(jobs))
          : 0;
        const targetStep = activeJobStep ?? (resumeTarget > 0 ? resumeTarget : result.currentAccessibleStep > 0 ? result.currentAccessibleStep : 0);
        const canReturn = activeJobStep == null && resumeRun === String(result.runId) &&
          Number.isInteger(resumeStep) && resumeStep >= 0 && resumeStep <= Math.min(maxSteps, Math.max(targetStep, result.currentAccessibleStep || 0));
        setActive(canReturn ? resumeStep : Math.min(maxSteps, targetStep));
        setInitialAutoJumpDone(true);
      })
      .catch(async (error: unknown) => {
        if (initDoneRef.current !== opening) return;
        const errorMessage =
          typeof error === 'string'
            ? error
            : error instanceof Error
              ? error.message
              : '';

        if (errorMessage === WORKFLOW_NOT_FOUND_ERROR) {
          const startup = await dispatch(thunks.startWorkflow({ caseId }));
          if (thunks.startWorkflow.fulfilled.match(startup)) {
            dispatch(setActiveRunId(startup.payload.runId ?? null));
            setInitialAutoJumpDone(true);
          } else {
            reportOpeningFailure('start');
          }
        } else {
          reportOpeningFailure('restore');
        }
      });
  }, [dispatch, caseId, selectedWorkflowId, hasSnapshot, resumeRun, resumeStep, isFreshRun, isCaseIdBased, abandonThunk, thunks, navigate, pathname, locationState, resetForNewRun, getActiveJobStep, maxSteps, resetWorkflow, computeAutoResumeTarget, openingKey]);

  useEffect(() => {
    if (!snapshotIdParam || !isEditableSnapshot) return;
    dispatch(resetAiJobs());
    dispatch(setActiveRunId(null));
  }, [dispatch, snapshotIdParam, isEditableSnapshot]);

  const ls = workflowState.loadingState as Record<string, unknown>;
  const isLoadingSelectedWorkflow = selectedWorkflowId != null && workflowState.workflowId !== selectedWorkflowId;
  const isRestoringAiJobs = !snapshotIdParam && workflowState.runId != null && !initialAutoJumpDone;
  const isLoading = hasSnapshot ? snapshotStatus === 'loading'
    : ls.isFetchingWorkflow === true || ls.isGetting === true || ls.isStarting === true ||
    server.loading || isLoadingSelectedWorkflow || isRestoringAiJobs ||
    (!workflowState.workflowId && !isCaseIdBased && workflowState.runId == null) ||
    freshRunInProgress;
  const isSavingDraftEditor = editorOwnsSave && workflowState.loadingState.isAutoSaving;
  const stageFocus = useWorkflowStageFocus(
    active, isLoading || isAutoRunning,
  );
  const { requestFocus, cancelFocus } = stageFocus;
  const stageNavigation = useRef(0);
  const draftExitGuard = useRef<DraftExitGuard | null>(null);
  const draftExit = useMemo<WorkflowDraftExit>(() => ({
    register(guard) {
      draftExitGuard.current = guard;
      return () => {
        if (draftExitGuard.current === guard) draftExitGuard.current = null;
      };
    },
    request(leave) {
      const guard = draftExitGuard.current;
      if (guard) guard(leave);
      else leave();
    },
  }), []);

  const requestStageChange = useCallback((step: number, focusContent: boolean) => {
    draftExit.request(() => {
      stageNavigation.current++;
      if (focusContent) requestFocus(step);
      else cancelFocus();
      setActive(step);
    });
  }, [draftExit, requestFocus, cancelFocus]);

  const openStageFromContent = useCallback((step: number) => {
    requestStageChange(step, true);
  }, [requestStageChange]);
  const nextStep = useCallback(() => {
    if (active < maxSteps) openStageFromContent(active + 1);
  }, [active, maxSteps, openStageFromContent]);
  const prevStep = useCallback(() => {
    if (active > 0) openStageFromContent(active - 1);
  }, [active, openStageFromContent]);

  const isClickableTab = useCallback(
    (index: number) => {
      if (isSavingDraftEditor && index !== active) return false;
      if (index === 0) return true;
      if (selectedWorkflowId != null && workflowState.workflowId !== selectedWorkflowId) return false;
      if (workflowState.runId != null) {
        const stepNumber = stepNumberMapFn ? stepNumberMapFn(index) : index;
        if (stepNumber === null) return false;
        const activeReqs = workflowState.activeRequests ?? [];
        const hasActiveRequest = activeReqs.some(
          (r) => r.stepNumber === stepNumber && (r.status === 'Queued' || r.status === 'Processing')
        );
        if (hasActiveRequest) return true;
        if (jobStepMap) {
          const hasActiveMappedJob = Object.entries(jobStepMap).some(([jobKey, mappedStep]) => {
            const job = (aiJobs.jobs as Record<string, { status?: string } | undefined>)[jobKey];
            return Number(mappedStep) === index && (job?.status === 'Queued' || job?.status === 'Processing');
          });
          if (hasActiveMappedJob) return true;
        }
        const stepType = autoRunStepMap?.[index];
        if (stepType && readAiJobSubmission(aiJobs, caseId, stepType)) return true;
        if (stepNumber === 1 && (workflowState.currentAccessibleStep ?? 0) === 0) {
          return active >= index || hasFirstStepJob;
        }
        if (stepNumber <= (workflowState.lastCompletedStep ?? 0)) return true;
        if (stepNumber <= (workflowState.currentAccessibleStep ?? 0)) return true;
        return false;
      }
      return index <= Math.max(active, maxStepAllowed);
    },
    [active, aiJobs, autoRunStepMap, caseId, hasFirstStepJob, isSavingDraftEditor, jobStepMap, maxStepAllowed, selectedWorkflowId,
      stepNumberMapFn, workflowState.workflowId, workflowState.runId, workflowState.lastCompletedStep, workflowState.currentAccessibleStep, workflowState.activeRequests],
  );

  const handleTabChange = useCallback(
    (key: string | number) => {
      const step = typeof key === 'number' ? key : Number(key);
      if (step !== active && isClickableTab(step)) {
        requestStageChange(step, false);
      }
    },
    [active, isClickableTab, requestStageChange],
  );

  const advancingRef = useRef(false);

  const handleAdvanceStage = useCallback(
    async (fromStep: number, toStep: number) => {
      if (advancingRef.current) return;
      if (isAutoRunning) return;
      const openStage = openStageFromContent;
      const wid = workflowState.workflowId;
      const accessibleStep = workflowState.runId == null ? fromStep : Math.max(
        fromStep, workflowState.currentAccessibleStep ?? 0, workflowState.lastCompletedStep ?? 0,
      );
      if (wid && toStep > accessibleStep) {
        const navigationAtRequest = stageNavigation.current;
        advancingRef.current = true;
        try {
          for (let step = accessibleStep + 1; step <= toStep; step++) {
            if (stageNavigation.current !== navigationAtRequest) return;
            await dispatch(thunks.advanceStage({ workflowId: wid, fromStep: step - 1, toStep: step })).unwrap();
          }
          if (stageNavigation.current === navigationAtRequest) openStage(toStep);
        } catch (e) {
          onError?.(e, 'advance');
        } finally {
          advancingRef.current = false;
        }
      } else {
        openStage(toStep);
      }
    },
    [dispatch, thunks, workflowState.workflowId, workflowState.runId, workflowState.currentAccessibleStep,
      workflowState.lastCompletedStep, onError, isAutoRunning, openStageFromContent],
  );

  const isAdvancingStage = (workflowState.loadingState as Record<string, unknown>).isAdvancingStage === true;

  const onJobCompletedRef = useRef(onJobCompleted);
  onJobCompletedRef.current = onJobCompleted;

  useEffect(() => {
    if (isAutoRunning || server.loading || !onJobCompletedRef.current) return;
    if (freshRunInProgressRef.current || snapshotPending) return;
    const jobs = aiJobs.jobs as Record<string, { status?: string; resultJson?: string; id?: string; completedAt?: string; createdAt?: string } | undefined>;
    for (const [jobKey, job] of Object.entries(jobs)) {
      if (job?.status === 'Completed' && job.resultJson) {
        onJobCompletedRef.current(jobKey, job, workflowState.outputs, dispatch);
      }
    }
  }, [isAutoRunning, server.loading, aiJobs.jobs, workflowState.outputs, dispatch, isFreshRun, snapshotPending]);

  return {
    active,
    setActive,
    openStageFromContent,
    draftExit,
    stageFocus,
    nextStep,
    prevStep,
    maxStepAllowed,
    handleTabChange,
    caseId,
    isFreshRun,
    isReadOnly: workflowState.isReadOnly,
    workflowState,
    singleCase,
    factsReady,
    caseFacts,
    setCaseFacts,
    selectedFacts,
    setSelectedFacts,
    handleManualSave,
    isLoading,
    openingFailure: server.error && server.loading ? 'restore' : openingFailure,
    retryOpening: hasSnapshot ? retrySnapshot : server.error && server.loading ? server.refresh : retryOpening,
    isSavingStep: workflowState.loadingState.isSavingStep,
    isAutoSaving: workflowState.loadingState.isAutoSaving,
    autoSaveError: workflowState.errorState.autoSaveError,
    lastSavedAt: workflowState.lastSavedAt,
    isClickableTab,
    handleAdvanceStage,
    isAdvancingStage,
    isAutoRunning,
    startAutoRun,
    server,
  };
}
