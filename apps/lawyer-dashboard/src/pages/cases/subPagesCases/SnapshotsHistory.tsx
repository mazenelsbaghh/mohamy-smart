import { OfficePlaceholder } from '@mohamy/shared-ui/office';
import CompareSnapshot from './CompareSnapshot';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { sileo } from 'sileo';
import api from '../../../APIs/api';
import { WORKFLOW_CATALOG } from './analysis/workflowCatalog';
import { useAppSelector } from '../../../hooks/reduxHooks';
import { useDirectoryRowFocus } from '../../../hooks/useDirectoryRowFocus';
import { buildWorkflowHref } from '../../../redux/shared/workflowUtils';
import { compactWorkflowOutputs, isSameWorkflowType, snapshotDateFormat, type WorkflowSnapshotRecord } from '../../../redux/shared/workflowSnapshotUtils';
import { OfficeButton } from '../../../components/office/OfficeUI';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import type { readCaseFileOrigin } from '../caseFileNavigation';
import './SnapshotsHistory.css';

type DbSnapshot = Omit<WorkflowSnapshotRecord, 'outputsJson'>;

type PendingAction = 'rename' | 'restore' | 'delete';

const restoreControllers: Record<string, string> = {
  'appeal-brief': 'AppealBrief',
  'admin-complaint': 'AdminComplaint',
  'ruling-analysis': 'RulingAnalysis',
  'legal-warning': 'LegalWarning',
  'exec-request': 'ExecRequest',
};

export default function SnapshotsHistory({ caseId, workflowOrigin }: {
  caseId: string;
  workflowOrigin: ReturnType<typeof readCaseFileOrigin>;
}) {
  const navigate = useNavigate();
  const { key: locationKey, state } = useLocation();
  const [snapshots, setSnapshots] = useState<DbSnapshot[]>([]);
  const [listStatus, setListStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [editing, setEditing] = useState<{ id: number; name: string }>();
  const [renameFailed, setRenameFailed] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string }>();
  const [pending, setPending] = useState<PendingAction>();
  const mutation = useRef<AbortController | null>(null);
  const historyRef = useRef<HTMLElement>(null);
  const renameFocus = useRef<number | null>(null);
  const returnSnapshotId = state?.returnSnapshotId;
  useDirectoryRowFocus(historyRef, locationKey,
    listStatus === 'ready' && typeof returnSnapshotId === 'number' && Number.isSafeInteger(returnSnapshotId)
      ? `button[data-snapshot-open="${returnSnapshotId}"]` : undefined);

  const defense = useAppSelector(state => state.smartAnalysis);
  const claim = useAppSelector(state => state.preparingStatementOfClaimsSlice);
  const appeal = useAppSelector(state => state.appealBrief);
  const complaint = useAppSelector(state => state.adminComplaint);
  const ruling = useAppSelector(state => state.rulingAnalysis);
  const warning = useAppSelector(state => state.legalWarning);
  const execution = useAppSelector(state => state.execRequest);
  const drafts = {
    'defense-memo': defense,
    'preparing-statement-of-claims': claim,
    'appeal-brief': appeal,
    'admin-complaint': complaint,
    'ruling-analysis': ruling,
    'legal-warning': warning,
    'exec-request': execution,
  };

  useEffect(() => {
    const controller = new AbortController();
    api.get(`/WorkflowSnapshots/case/${caseId}`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.data)) {
          setListStatus('failed');
          return;
        }
        const items: DbSnapshot[] = data.data;
        setSnapshots(items.filter(item => item.caseId === caseId));
        setListStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) setListStatus('failed');
      });
    return () => controller.abort();
  }, [caseId, loadAttempt]);

  useEffect(() => () => mutation.current?.abort(), []);

  useEffect(() => {
    const id = renameFocus.current;
    if (editing || pending || id === null) return;
    renameFocus.current = null;
    historyRef.current?.querySelector<HTMLButtonElement>(`[data-snapshot-rename="${id}"]`)?.focus({ preventScroll: true });
  }, [editing, pending]);

  const groups = WORKFLOW_CATALOG.map(catalog => {
    const draft = drafts[catalog.id as keyof typeof drafts];
    const current = draft && draft.caseId === caseId && !draft.isReadOnly &&
      draft.status !== 'Abandoned' && Object.keys(compactWorkflowOutputs(draft.outputs)).some(step => Number(step) > 0) ? draft : null;
    const versions = snapshots.filter(item => isSameWorkflowType(item.workflowType, catalog.id))
      .sort((first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt));
    return { catalog, current, versions };
  }).filter(group => group.current || group.versions.length);
  const versionCount = groups.reduce((count, group) => count + group.versions.length + Number(Boolean(group.current)), 0);

  async function runAction(action: PendingAction, task: (signal: AbortSignal) => Promise<void>) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setPending(action);
    try {
      await task(controller.signal);
    } finally {
      mutation.current = null;
      if (!controller.signal.aborted) setPending(undefined);
    }
  }

  function closeNameEditor(id: number) {
    renameFocus.current = id;
    setRenameFailed(false);
    setEditing(undefined);
  }

  function saveName() {
    if (!editing) return;
    const { id, name } = editing;
    const label = name.trim();
    void runAction('rename', async signal => {
      setRenameFailed(false);
      try {
        await api.patch(`/WorkflowSnapshots/${id}/label`, { label }, { signal });
        if (signal.aborted) return;
        setSnapshots(items => items.map(item => item.id === id ? { ...item, label: label || null } : item));
        closeNameEditor(id);
        sileo.success({ title: 'تم تحديث اسم النسخة' });
      } catch {
        if (!signal.aborted) setRenameFailed(true);
      }
    });
  }

  function deleteVersion() {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    return runAction('delete', async signal => {
      try {
        await api.delete(`/WorkflowSnapshots/${id}`, { signal });
        if (signal.aborted) return;
        setSnapshots(items => items.filter(item => item.id !== id));
        setDeleteTarget(undefined);
        sileo.success({ title: 'تم حذف النسخة' });
      } catch {
        if (!signal.aborted) throw new Error('تعذّر حذف النسخة. أعد المحاولة.');
      }
    });
  }

  function workOnVersion(snapshot: DbSnapshot, route: string) {
    const controller = restoreControllers[snapshot.workflowType];
    if (!controller) {
      navigate(`/cases/${caseId}/document-selection/${route}?snapshot=${snapshot.id}&editable=1`, { state: workflowOrigin });
      return;
    }
    void runAction('restore', async signal => {
      try {
        const { data } = await api.post(`/${controller}/${caseId}/start-from-snapshot/${snapshot.id}`, undefined, { signal });
        if (signal.aborted) return;
        const workflowId = data?.data?.id;
        if (!workflowId) throw new Error('Missing workflow id');
        navigate(buildWorkflowHref(route, workflowId, caseId), { state: workflowOrigin });
      } catch {
        if (!signal.aborted) sileo.error({ title: 'تعذّر تجهيز النسخة للعمل عليها. أعد المحاولة.' });
      }
    });
  }

  return (
    <section ref={historyRef} tabIndex={-1} className="office-snapshot-history" aria-label="النسخ المحفوظة في القضية">
      {listStatus === 'loading' && <OfficePlaceholder label="جارٍ تحميل النسخ السابقة…" />}
      {listStatus === 'failed' && (
        <section className="office-panel office-history-notice">
          <p role="alert">تعذّر تحميل النسخ السابقة.</p>
          <OfficeButton secondary onClick={() => { setListStatus('loading'); setLoadAttempt(attempt => attempt + 1); }}>
            إعادة المحاولة
          </OfficeButton>
        </section>
      )}
      {listStatus === 'ready' && versionCount === 0 && (
        <section className="office-panel office-history-notice">
          <h2>لا توجد نسخ محفوظة</h2>
          <p>تظهر هنا نسخ المستندات اللي اتحفظت داخل القضية.</p>
        </section>
      )}
      {groups.map(({ catalog, current, versions }) => (
        <section key={catalog.id} className="office-panel office-history-group" aria-label={catalog.screenTitle}>
          <div className="office-panel-head">
            <h2>{catalog.screenTitle}</h2>
            <span>{(versions.length + Number(Boolean(current))).toLocaleString('ar-EG')} نسخة</span>
          </div>
          {current && (
            <article className="office-history-row" data-current="true">
              <div>
                <h3>النسخة الحالية</h3>
                <p>{current.lastSavedAt ? `آخر حفظ ${snapshotDateFormat.format(new Date(current.lastSavedAt))}` : 'لم يتم الحفظ بعد'}</p>
              </div>
              <OfficeButton icon={ArrowLeft} disabled={Boolean(pending)} onClick={() => navigate(buildWorkflowHref(
                catalog.route, restoreControllers[catalog.id] ? current.workflowId : null, caseId,
              ), { state: workflowOrigin })}>استكمال</OfficeButton>
            </article>
          )}
          {versions.map((snapshot, index) => {
            const defaultName = `نسخة ${(versions.length - index).toLocaleString('ar-EG')}`;
            const name = snapshot.label || defaultName;
            const isEditing = editing?.id === snapshot.id;
            const details = `محفوظة في ${snapshotDateFormat.format(new Date(snapshot.createdAt))} · الخطوة ${snapshot.currentStep.toLocaleString('ar-EG')}`;
            return (
              <article className="office-history-row" key={snapshot.id}>
                <div>
                  {isEditing ? (
                    <>
                      <form className="office-history-rename office-reference-fields" aria-busy={pending === 'rename'}
                        onSubmit={event => { event.preventDefault(); saveName(); }}
                        onKeyDown={event => {
                          if (event.key !== 'Escape' || pending) return;
                          event.stopPropagation();
                          closeNameEditor(snapshot.id);
                        }}>
                        <label className="office-field">
                          اسم النسخة
                          <input autoFocus maxLength={200} placeholder={defaultName} value={editing.name}
                            readOnly={pending === 'rename'} aria-describedby={renameFailed ? `snapshot-rename-error-${snapshot.id}` : undefined}
                            onChange={event => {
                              setRenameFailed(false);
                              setEditing({ id: snapshot.id, name: event.target.value });
                            }} />
                        </label>
                        <OfficeButton type="submit" secondary disabled={Boolean(pending)}>
                          {pending === 'rename' ? 'جارٍ الحفظ…' : 'حفظ الاسم'}
                        </OfficeButton>
                        <OfficeButton secondary disabled={Boolean(pending)} onClick={() => closeNameEditor(snapshot.id)}>إلغاء</OfficeButton>
                        {renameFailed && (
                          <p id={`snapshot-rename-error-${snapshot.id}`} role="alert">تعذّر حفظ اسم النسخة. أعد المحاولة.</p>
                        )}
                      </form>
                      <p>{details}</p>
                    </>
                  ) : (
                    <div className="office-history-name">
                      <div>
                        <h3>{name}</h3>
                        <p>{details}</p>
                      </div>
                      <button className="office-history-icon" type="button" disabled={Boolean(pending)}
                        title="تغيير اسم النسخة" aria-label={`تغيير اسم ${name}`}
                        data-snapshot-rename={snapshot.id} onClick={() => {
                          setRenameFailed(false);
                          setEditing({ id: snapshot.id, name: snapshot.label || '' });
                        }}>
                        <Pencil size={16} aria-hidden />
                      </button>
                    </div>
                  )}
                  {current && !isEditing && <CompareSnapshot caseId={caseId} snapshot={snapshot} current={current.outputs}/>}
                </div>
                {!isEditing && (
                  <div className="office-history-actions">
                    <OfficeButton secondary data-snapshot-open={snapshot.id} disabled={Boolean(pending)} onClick={() => navigate(
                      `/cases/${caseId}/document-selection/${catalog.route}?snapshot=${snapshot.id}`,
                      { state: workflowOrigin },
                    )}>عرض النسخة</OfficeButton>
                    <OfficeButton secondary disabled={Boolean(pending)} onClick={() => workOnVersion(snapshot, catalog.route)}>
                      العمل على نسخة
                    </OfficeButton>
                    <button className="office-history-icon office-history-delete" type="button" disabled={Boolean(pending)}
                      title="حذف النسخة" aria-label={`حذف ${name}`} onClick={() => setDeleteTarget({ id: snapshot.id, name })}>
                      <Trash2 size={17} aria-hidden />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      ))}
      {pending === 'restore' && <p role="status">جارٍ تجهيز النسخة للعمل عليها…</p>}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => { if (!pending) setDeleteTarget(undefined); }}
        onConfirm={deleteVersion}
        title="حذف النسخة"
        description={`سيتم حذف «${deleteTarget?.name ?? ''}» نهائيًا.`}
        confirmText="حذف"
        isLoading={pending === 'delete'}
        danger
      />
    </section>
  );
}
