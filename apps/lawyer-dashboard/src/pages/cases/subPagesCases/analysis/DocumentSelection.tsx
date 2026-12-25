import { isSameWorkflowType } from '../../../../redux/shared/workflowSnapshotUtils';
import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import usePageTitle from '../../../../hooks/usePageTitle';
import { readRecentWorkflow } from '../../../../hooks/recentWorkflow';
import { OfficeButton, OfficeHeader } from '../../../../components/office/OfficeUI';
import { ArrowLeft } from 'lucide-react';
import { Container } from '@mohamy/shared-ui';
import { isAxiosError } from 'axios';
import { IoTimeOutline } from 'react-icons/io5';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../../../../hooks/reduxHooks';
import { useEffect, useState, useCallback, useMemo } from 'react';
import thunkGetSingleCase from '../../../../redux/cases/thunk/thunkGetSingleCase';
import CaseHeaderBanner from '../../../../components/header/CaseHeaderBanner';
import FormModal from '../../../../components/ui/form/FormModal';
import type { AiJob } from '../../../../redux/aiJobs/aiJobsSlice';
import thunkGetAllAiJobs from '../../../../redux/aiJobs/thunk/thunkGetAllAiJobs';
import { getAiJobProgressLabel, getWorkflowIdForAiJob, isActiveAiJob } from '../../../../redux/aiJobs/workflowJobMetadata';
import { WORKFLOW_CATALOG, type WorkflowCatalogItem } from './workflowCatalog';
import { chooseCaseDraft, describeSavedDraft, isClosedCaseWorkflow, isCompletedCaseWorkflow, type SavedDraft } from './caseDrafts';
import { buildWorkflowHref, WORKFLOW_THUNKS_MAP } from '../../../../redux/shared/workflowUtils';
import api from '../../../../APIs/api';
import { caseFileDestination, caseFilePath, readCaseFileOrigin } from '../../caseFileNavigation';

type DbSnapshot = {
  id: number;
  workflowType: string;
  createdAt: string;
};

const DocumentSelection = () => {
  usePageTitle('اختيار المستند');
  const navigate = useNavigate();
  const { id } = useParams();
  const { pathname, state } = useLocation();
  const origin = readCaseFileOrigin(state);
  const { caseFileSearch, ...caseState } = origin;
  const [searchParams] = useSearchParams();

  const dispatch = useAppDispatch();
  const { singleCase, loading } = useAppSelector((rootState) => rootState.cases);
  const userId = useAppSelector(root => root.auth?.user?.userId);
  const recent = readRecentWorkflow(userId, id);
  const { jobs: aiJobs, loading: jobsLoading } = useAppSelector((rootState) => rootState.aiJobs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [newVersionChoice, setNewVersionChoice] = useState<{ caseId: string; option: WorkflowCatalogItem }>();
  const [snapshotList, setSnapshotList] = useState<{ caseId: string; items: DbSnapshot[] }>();
  const [draftSearch, setDraftSearch] = useState(0);
  const [savedDrafts, setSavedDrafts] = useState<{
    caseId: string;
    search: number;
    items: SavedDraft[];
    closedRoutes: string[];
    completedHrefs: Partial<Record<string, string>>;
    failedRoutes: string[];
  }>();
  const snapshotId = searchParams.get('snapshot');
  const snapshots = snapshotList && snapshotList.caseId === id ? snapshotList.items : [];
  const requestedSnapshot = snapshots.find(snapshot => String(snapshot.id) === snapshotId);
  const checkingSnapshot = Boolean(snapshotId && snapshotList?.caseId !== id);
  const theseDrafts = savedDrafts && savedDrafts.caseId === id ? savedDrafts : undefined;
  const checkingExistingWork = theseDrafts?.search !== draftSearch || jobsLoading === 'pending';
  const latestDraft = chooseCaseDraft(recent, theseDrafts?.items[0], theseDrafts?.closedRoutes);
  const otherDrafts = theseDrafts?.items.filter(draft => draft.route !== latestDraft?.route) ?? [];

  const loadedCaseId = singleCase?.id?.toString();
  useEffect(() => {
    if (id && loadedCaseId !== id) {
      dispatch(thunkGetSingleCase({ id }));
    }
  }, [dispatch, id, loadedCaseId]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    api.get(`/WorkflowSnapshots/case/${id}`, { signal: controller.signal })
      .then((res) => {
        const data = res?.data?.data;
        if (!controller.signal.aborted) setSnapshotList({ caseId: id, items: Array.isArray(data) ? data : [] });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshotList({ caseId: id, items: [] });
      });
    return () => controller.abort();
  }, [id]);

  useEffect(() => {
    if (!id) return;
    dispatch(thunkGetAllAiJobs({ caseId: id }));
  }, [dispatch, id]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const workflowReaders = Object.entries(WORKFLOW_THUNKS_MAP);
    const requests = workflowReaders.map(([, thunks]) => thunks.readCurrentWorkflow(id, controller.signal));
    void Promise.allSettled(requests).then(results => {
      if (controller.signal.aborted) return;
      const items: SavedDraft[] = [];
      const closedRoutes: string[] = [];
      const completedHrefs: Partial<Record<string, string>> = {};
      const failedRoutes: string[] = [];
      for (const [index, result] of results.entries()) {
        const [route] = workflowReaders[index];
        if (result.status === 'rejected') {
          if (!isAxiosError(result.reason) || result.reason.response?.status !== 404) failedRoutes.push(route);
          continue;
        }
        const workflow = result.value;
        if (!workflow || String(workflow.caseId) !== id) continue;
        if (isClosedCaseWorkflow(route, workflow)) {
          closedRoutes.push(route);
          if (isCompletedCaseWorkflow(route, workflow)) {
            completedHrefs[route] = buildWorkflowHref(route, workflow.id ?? null, id);
          }
          continue;
        }
        const draft = describeSavedDraft(route, workflow);
        if (draft) items.push(draft);
      }
      items.sort((first, second) => second.timestamp - first.timestamp);
      setSavedDrafts({ caseId: id, search: draftSearch, items, closedRoutes, completedHrefs, failedRoutes });
    });
    return () => controller.abort();
  }, [id, draftSearch]);

  const facts = loadedCaseId === id ? singleCase?.facts?.trim() || '' : '';
  const hasFacts = Boolean(facts);
  const workflowState = caseState.caseDirectorySearch !== undefined || caseFileSearch !== undefined || caseState.caseClientOrigin
    ? { ...origin, facts } : facts;

  const clearError = useCallback((link: string) => {
    setErrors((prev) => {
      const next = { ...prev };
      delete next[link];
      return next;
    });
  }, []);

  const openSnapshot = (route: string, snapshot: DbSnapshot) => {
    const query = new URLSearchParams({ snapshot: String(snapshot.id) });
    if (searchParams.get('editable') === '1') query.set('editable', '1');
    navigate(`${pathname}/${route}?${query}`, { state: workflowState });
  };

  const handleResumeWorkflow = (link: string) => {
    if (!id) return;
    try {
      clearError(link);
      const latestForRoute = theseDrafts?.items.find(draft => draft.route === link);
      const draft = chooseCaseDraft(recent?.route === link ? recent : null, latestForRoute, theseDrafts?.closedRoutes);
      navigate(draft?.href ?? `${pathname}/${link}`, { state: workflowState });
    } catch {
      setErrors((prev) => ({
        ...prev,
        [link]: 'حدث خطأ أثناء استكمال الإصدار الحالي. يرجى المحاولة مرة أخرى.',
      }));
    }
  };

  const handleStartNew = (link: string) => {
    if (!id || !hasFacts) return;
    try {
      setNewVersionChoice(undefined);
      clearError(link);
      navigate(`${pathname}/${link}?fresh=1`, { state: workflowState });
    } catch {
      setErrors((prev) => ({
        ...prev,
        [link]: 'حدث خطأ أثناء بدء إصدار جديد. يرجى المحاولة مرة أخرى.',
      }));
    }
  };

  const activeJobByWorkflow = useMemo(() => {
    const result: Record<string, AiJob> = {};
    for (const job of Object.values(aiJobs)) {
      if (!job || job.caseId !== id || !isActiveAiJob(job)) continue;
      const workflowId = getWorkflowIdForAiJob(job);
      if (!workflowId) continue;
      const existing = result[workflowId];
      if (!existing || new Date(job.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
        result[workflowId] = job;
      }
    }
    return result;
  }, [aiJobs, id]);

  const hasResumableWork = (route: string) =>
    latestDraft?.route === route || otherDrafts.some(draft => draft.route === route) || Boolean(activeJobByWorkflow[route]);

  function chooseNewVersion(option: WorkflowCatalogItem) {
    if (!id || !hasFacts || checkingExistingWork) return;
    if (theseDrafts?.completedHrefs[option.route] || hasResumableWork(option.route) || theseDrafts?.failedRoutes.includes(option.route) || jobsLoading === 'failed') {
      setNewVersionChoice({ caseId: id, option });
    } else {
      handleStartNew(option.route);
    }
  }

  const chosenVersion = newVersionChoice?.caseId === id ? newVersionChoice?.option : undefined;
  const canResumeChosen = chosenVersion && hasResumableWork(chosenVersion.route);
  const caseReady = singleCase && loadedCaseId === id && loading === 'succeeded';

  return (
    <section className="office-choose office-reference-frame min-h-screen">
      <Container>
        {!caseReady && (
          <div className="office-choice-page">
            <OfficeHeader title="ماذا تريد أن تجهّز؟" trail={id && <Link {...caseFileDestination(id, state)}>ملف القضية</Link>}/>
            {loading === 'failed' && id ? (
              <div className="office-panel office-choice-notice">
                <p role="alert">تعذّر تحميل ملف القضية.</p>
                <OfficeButton secondary onClick={() => dispatch(thunkGetSingleCase({ id }))}>إعادة المحاولة</OfficeButton>
              </div>
            ) : (
              <div className="office-panel">
                <p className="sr-only" role="status">جارٍ تحميل ملف القضية…</p>
                <div aria-hidden="true">
                  <h2>بدء مستند جديد</h2>
                  <div className="office-choices">
                    {WORKFLOW_CATALOG.map(option => (
                      <div key={option.id} className="office-choice-item">
                        <span className="office-secondary"><span className="office-loading-line"/></span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {caseReady && (
          <div className="office-choice-page">
            <CaseHeaderBanner
              caseId={singleCase.id.toString()}
              caseNumber={singleCase.number}
              title={singleCase.title}
              status={singleCase.status}
              facts={singleCase.facts}
              hideDocsButton={true}
            />

            {latestDraft && (
              <section className="office-panel office-recent-draft">
                <h2>مسودة بدأت فيها</h2>
                <div className="office-list-line">
                  <div><b>{WORKFLOW_CATALOG.find(item => item.route === latestDraft.route)?.screenTitle}</b><small>{latestDraft.stepName}</small></div>
                  <OfficeButton onClick={() => handleResumeWorkflow(latestDraft.route)}>استكمال</OfficeButton>
                </div>
                {otherDrafts.length > 0 && (
                  <section className="office-resume-other" aria-labelledby="other-case-drafts">
                    <h3 id="other-case-drafts">مسودات أخرى في القضية</h3>
                    {otherDrafts.map(draft => {
                      const title = WORKFLOW_CATALOG.find(option => option.route === draft.route)?.screenTitle;
                      return (
                        <div className="office-list-line" key={draft.route}>
                          <div><b>{title}</b><small>{draft.stepName}</small></div>
                          <OfficeButton secondary aria-label={`استكمال ${title}`} onClick={() => handleResumeWorkflow(draft.route)}>
                            استكمال
                          </OfficeButton>
                        </div>
                      );
                    })}
                  </section>
                )}
              </section>
            )}
            {theseDrafts && theseDrafts.failedRoutes.length > 0 && theseDrafts.search === draftSearch && (
              <div className="office-draft-search-error">
                <p role="alert">تعذّر تحميل بعض المسودات.</p>
                <button type="button" className="office-link" onClick={() => setDraftSearch(attempt => attempt + 1)}>
                  إعادة تحميل المسودات
                </button>
              </div>
            )}
            {!hasFacts && <section className="office-panel office-choice-notice">
              <div>
                <h2>أضف وقائع القضية لبدء مستند</h2>
                <p>من تبويب الوقائع تقدر تضيف المعلومات اللي هتراجعها قبل بدء المستند.</p>
              </div>
              <OfficeButton secondary icon={ArrowLeft} onClick={() => navigate(caseFilePath(singleCase.id.toString(), 'facts'), { state: caseState })}>
                فتح الوقائع
              </OfficeButton>
            </section>}
            {checkingSnapshot && <OfficePlaceholder variant="line" label="جارٍ تحميل النسخة المحفوظة…" />}
            {snapshotId && !checkingSnapshot && !requestedSnapshot && <p role="status">النسخة المطلوبة غير متاحة في ملف القضية.</p>}

            <section className="office-panel">
              <h2>بدء مستند جديد</h2>
              {hasFacts && checkingExistingWork && <OfficePlaceholder variant="line" label="جارٍ التحقق من المسودات…" />}
              {[
                { title: 'الدعاوى والدفاع والطعن', routes: ['defense-memo','preparing-statement-of-claims','appeal-brief'] },
                { title: 'الشكاوى والإنذارات والتنفيذ', routes: ['admin-complaint','legal-warning','exec-request'] },
                { title: 'دراسة الأحكام', routes: ['ruling-analysis'] },
              ].map(group => <section key={group.title} className="office-choice-group">
              <h3>{group.title}</h3>
              <div className="office-choices" aria-busy={checkingExistingWork}>
                {WORKFLOW_CATALOG.filter(option => group.routes.includes(option.route)).map(option => {
                  const activeJob = activeJobByWorkflow[option.id];
                  const snapshot = isSameWorkflowType(requestedSnapshot?.workflowType, option.id) ? requestedSnapshot : undefined;
                  const previous = snapshots.filter(snapshot => isSameWorkflowType(snapshot.workflowType, option.id));
                  const completedHref = theseDrafts?.completedHrefs[option.route];
                  return (
                    <div className="office-choice-item" key={option.id}>
                      <OfficeButton secondary aria-description={!snapshot && !activeJob ? option.totalSteps.toLocaleString('ar-EG') + ' مراحل' : undefined}
                        disabled={checkingSnapshot || (!activeJob && !snapshot && (!hasFacts || checkingExistingWork))}
                        onClick={() => {
                          if (snapshot) openSnapshot(option.route, snapshot);
                          else if (activeJob) handleResumeWorkflow(option.route);
                          else chooseNewVersion(option);
                        }}>
                        <ArrowLeft size={19} className="office-choice-arrow" aria-hidden/>
                        <span className="office-choice-label">
                          <span>{option.selectionTitle}</span>
                          {!snapshot && !activeJob && <small aria-hidden>{option.totalSteps.toLocaleString('ar-EG')} مراحل</small>}
                          {snapshot ? <span className="office-choice-progress">فتح النسخة المحفوظة</span>
                            : activeJob && <span className="office-choice-progress"><IoTimeOutline aria-hidden/> {getAiJobProgressLabel(activeJob)}</span>}
                        </span>
                      </OfficeButton>
                      {completedHref && <Link className="office-link" to={completedHref} state={workflowState}
                        aria-label={`فتح الإصدار المكتمل من ${option.screenTitle}`}>فتح الإصدار المكتمل</Link>}
                      {previous.length > 0 && <button type="button" className="office-link"
                        onClick={() => navigate(caseFilePath(singleCase.id.toString(), 'history'), { state: caseState })}>{previous.length} نسخة سابقة</button>}
                      {(activeJob || snapshot) && <button type="button" className="office-link"
                        disabled={checkingSnapshot || checkingExistingWork || !hasFacts} onClick={() => chooseNewVersion(option)}>بدء إصدار جديد</button>}
                      {errors[option.route] && <p role="alert">{errors[option.route]}</p>}
                    </div>
                  );
                })}
              </div>
              </section>)}
            </section>
            {chosenVersion && (
              <FormModal isOpen appearance="office" onClose={() => setNewVersionChoice(undefined)} title={chosenVersion.screenTitle}>
                <div dir="rtl" className="office-save-facts">
                  <p>{theseDrafts?.completedHrefs[chosenVersion.route]
                    ? 'سيُحفظ الإصدار المكتمل ضمن النسخ السابقة وستبدأ من مراجعة الوقائع.'
                    : canResumeChosen
                    ? 'فيه شغل بدأته في المسار ده. بدء إصدار جديد هيرجعك لمراجعة الوقائع.'
                    : 'تعذّر التحقق من المسودة الحالية. بدء إصدار جديد هيرجعك لمراجعة الوقائع.'}</p>
                  <div className="office-save-actions">
                    {theseDrafts?.completedHrefs[chosenVersion.route] && <Link className="office-link" to={theseDrafts.completedHrefs[chosenVersion.route]!} state={workflowState}>فتح الإصدار المكتمل</Link>}
                    {canResumeChosen && <OfficeButton autoFocus onClick={() => {
                      setNewVersionChoice(undefined);
                      handleResumeWorkflow(chosenVersion.route);
                    }}>استكمال المسودة</OfficeButton>}
                    <OfficeButton secondary onClick={() => handleStartNew(chosenVersion.route)}>بدء إصدار جديد</OfficeButton>
                    <OfficeButton secondary autoFocus={!canResumeChosen} onClick={() => setNewVersionChoice(undefined)}>إلغاء</OfficeButton>
                  </div>
                </div>
              </FormModal>
            )}
          </div>
        )}
      </Container>
    </section>
  );
};

export default DocumentSelection;
